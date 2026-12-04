"""Pipeline de proposta comercial (pipelineLeads).

Três chamadas independentes ao OpenRouter (uma sessão por prompt) seguidas da
montagem do PPTX a partir do template local.

Rotas: GET /pipeline/config, GET /pipeline/models,
       POST /pipeline/step, POST /pipeline/pptx, POST /pipeline/extract
"""
import json
import os
import re
import time
from io import BytesIO
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from pipeline_leads.build import build_pptx_bytes

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

PIPELINE_DIR = BASE_DIR / "pipeline_leads"
CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"
MODELS_URL = "https://openrouter.ai/api/v1/models"

# Modelos gratuitos trocam de catálogo sem aviso; o slug pode ser sobrescrito
# por OPENROUTER_MODEL. O padrão é só o ponto de partida: se não existir mais
# no catálogo, _disponivel() troca por um que exista (ver _disponivel).
DEFAULT_MODEL = os.getenv("OPENROUTER_MODEL", "particle-ai/particle-1:free")
MAX_OUTPUT_TOKENS = 16000
TIMEOUT = httpx.Timeout(180.0, connect=10.0)
MODELS_CACHE_TTL = 900

# Upload de materiais na etapa 1: extração local (não passa pela OpenRouter)
MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB por arquivo
MAX_UPLOAD_FILES = 10
UPLOAD_EXT = {".txt", ".md", ".pdf", ".docx"}

STEPS = {
    1: "01-extrair-fatos.md",
    2: "02-gerar-escopo.md",
    3: "03-gerar-conteudo-slides.md",
}

PPTX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"

_models_cache = {"at": 0.0, "items": []}

router = APIRouter(prefix="/pipeline", tags=["pipeline"])


class StepRequest(BaseModel):
    step: int
    contexto: str
    model: str | None = None


class PptxRequest(BaseModel):
    conteudo: dict
    nome: str | None = None


def _api_key() -> str:
    key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not key:
        raise HTTPException(
            status_code=400,
            detail="OPENROUTER_API_KEY não configurada. Adicione em backend/.env (ou no painel do Render).",
        )
    return key


def _render_prompt(step: int, contexto: str) -> str:
    """Troca o conteúdo do <contexto> da pipeline pela entrada desta etapa.

    Os prompts citam `<contexto>` no meio do texto ("...em <contexto>"), então a
    substituição aponta o bloco que ainda contém o marcador [Cole aqui ...], sem
    tocar nas outras menções.
    """
    if step not in STEPS:
        raise HTTPException(status_code=400, detail=f"Etapa inválida: {step}. Use 1, 2 ou 3.")
    path = PIPELINE_DIR / "prompts" / STEPS[step]
    template = path.read_text(encoding="utf-8")

    # o marcador do bloco real é uma linha só, no fim do prompt; as outras menções
    # aparecem no meio de uma frase ("...em <contexto>.") e ficam de fora
    blocks = list(re.finditer(r"(?m)^[ \t]*<contexto>(.*?)</contexto>", template, flags=re.DOTALL))
    if not blocks:
        raise HTTPException(status_code=500, detail=f"Prompt {path.name} sem bloco <contexto>.")
    block = next((m for m in blocks if "[Cole aqui" in m.group(1)), blocks[-1])

    return (
        template[: block.start()]
        + f"<contexto>\n{contexto.strip()}\n</contexto>"
        + template[block.end() :]
    )


def _headers() -> dict:
    return {
        "Authorization": f"Bearer {_api_key()}",
        "Content-Type": "application/json",
        "HTTP-Referer": os.getenv("OPENROUTER_REFERER", "http://localhost:3003"),
        "X-Title": "Dharma Pipeline Leads",
    }


def _raise_provider_error(resp: httpx.Response) -> None:
    try:
        detail = resp.json().get("error", {}).get("message") or resp.text
    except Exception:
        detail = resp.text
    detail = (detail or "").strip()[:400]

    if resp.status_code in (401, 403):
        raise HTTPException(status_code=400, detail="Chave da OpenRouter inválida ou sem permissão.")
    if resp.status_code == 429:
        raise HTTPException(
            status_code=429,
            detail="Limite dos modelos gratuitos atingido (20/min e 50/dia). "
            f"Aguarde e tente de novo. Detalhe: {detail}",
        )
    if resp.status_code == 402:
        raise HTTPException(status_code=402, detail="Créditos insuficientes na conta da OpenRouter.")
    raise HTTPException(status_code=502, detail=f"OpenRouter respondeu {resp.status_code}: {detail}")


def _attempt(model: str, prompt: str, json_mode: bool) -> httpx.Response:
    """Uma chamada ao OpenRouter.

    Dois campos são opcionais e dependem do provedor:
    - `reasoning: {enabled: false}` — sem isso, modelos de raciocínio gastam
      todo o max_tokens pensando e devolvem content vazio (finish_reason=length);
    - `response_format` — JSON estrito no passo 3.
    Quando o provedor recusa um deles com 400, o campo sai e a chamada repete;
    400 é barato e não consome tokens.
    """
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": MAX_OUTPUT_TOKENS,
        "reasoning": {"enabled": False},
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}

    def enviar() -> httpx.Response:
        return httpx.post(CHAT_URL, headers=_headers(), json=body, timeout=TIMEOUT)

    resp = enviar()
    if resp.status_code == 400:
        if "response_format" in body and "response_format" in resp.text:
            body.pop("response_format")
            resp = enviar()
        # alguns modelos têm raciocínio obrigatório e rejeitam o desligamento
        if resp.status_code == 400 and "reasoning" in body and "reasoning" in resp.text.lower():
            body.pop("reasoning")
            resp = enviar()
    return resp


def _alternatives(model: str, limit: int = 4) -> list:
    """Outros modelos gratuitos elegíveis, para quando o escolhido está no limite."""
    try:
        items = models()["models"]
    except HTTPException:
        return []
    return [item["id"] for item in items if item["id"] != model][:limit]


# Modelos que responderam sem conteúdo (ou sumiram do catálogo): ficam fora da
# cadeia de fallback por 15 min para uma etapa não esperar 8 minutos por nada.
_ruins: dict[str, float] = {}
RUIM_TTL = 900.0


def _marca_ruim(slug: str) -> None:
    _ruins[slug] = time.time()


def _ruim(slug: str) -> bool:
    fim = _ruins.get(slug)
    if not fim:
        return False
    if time.time() - fim > RUIM_TTL:
        _ruins.pop(slug, None)
        return False
    return True


def _disponivel(modelo: str) -> str:
    """Escolhe um modelo que exista e que não esteja com má nota.

    Modelos gratuitos são removidos sem aviso; sem essa checagem a tela
    continuaria propondo um slug morto (404) e cada etapa perderia uma tentativa.
    """
    if not modelo:
        modelo = DEFAULT_MODEL
    try:
        itens = models()["models"]
    except HTTPException:  # catálogo indisponível: confia no pedido
        return modelo
    if not itens:
        return DEFAULT_MODEL
    candidatos = [i["id"] for i in itens]
    if modelo in candidatos and not _ruim(modelo):
        return modelo
    return next((c for c in candidatos if not _ruim(c)), candidatos[0])


def _leitura(resp: httpx.Response) -> tuple[str, str]:
    """Texto gerado e, quando não há texto, o motivo em uma linha.

    Um modelo pode responder 200 e ainda assim não servir: os de raciocínio às
    vezes gastam toda a saída pensando e devolvem `content` vazio.
    """
    if resp.status_code >= 400:
        return "", f"HTTP {resp.status_code}"
    try:
        choice = (resp.json().get("choices") or [{}])[0]
    except ValueError:
        return "", "resposta ilegível"

    content = (choice.get("message") or {}).get("content")
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    texto = str(content or "").strip()
    if texto:
        return texto, ""

    finish = choice.get("finish_reason") or "desconhecido"
    return "", "saída cortada no limite de tokens" if finish == "length" else f"vazio (finish_reason={finish})"


def _chat(prompt: str, model: str, json_mode: bool = False):
    """Geração com fallback: modelo escolhido e, se preciso, até 4 outros gratuitos.

    Troca de modelo tanto em 429 (cota do provedor) quanto quando a resposta vem
    sem texto — o fallback só aceita conteúdo utilizável. O que devolve vazio ou
    404 fica de fora do resto da sessão (15 min): modelos de raciocínio obrigatório
    chegam a gastar 8 minutos para não dizer nada.
    """
    falhas: list[str] = []
    so_cota = True
    cadeia = [model] + [slug for slug in _alternatives(model) if not _ruim(slug)]

    for slug in cadeia:
        try:
            resp = _attempt(slug, prompt, json_mode)
        except httpx.HTTPError as exc:
            so_cota = False
            falhas.append(f"{slug.split('/')[-1]}: {exc.__class__.__name__}")
            print(f"[pipeline] {slug} sem resposta: {exc.__class__.__name__}")
            continue

        if resp.status_code in (401, 402, 403):
            _raise_provider_error(resp)  # chave/créditos: trocar de modelo não resolve

        texto, motivo = _leitura(resp)
        if texto:
            _ruins.pop(slug, None)  # respondeu: apaga eventual má nota
            return texto, slug

        so_cota = so_cota and resp.status_code == 429
        if resp.status_code == 429:
            _ruins.pop(slug, None)  # cota é passageira: não reprova o modelo
        elif resp.status_code < 400 or resp.status_code == 404:
            _marca_ruim(slug)
        falhas.append(f"{slug.split('/')[-1]}: {motivo}")
        print(f"[pipeline] {slug} sem resposta: {motivo}")

    if so_cota:
        raise HTTPException(
            status_code=429,
            detail="Limite dos modelos gratuitos atingido (20/min e 50/dia). Aguarde e tente de novo.",
        )
    resumo = "; ".join(falhas[:4]) or "nenhum modelo disponível"
    raise HTTPException(
        status_code=502,
        detail=f"Nenhum modelo devolveu conteúdo utilizável ({resumo}). Tente de novo ou escolha outro modelo na lista.",
    )


def _strip_fences(text: str) -> str:
    """Remove eventual cerca ```json que o modelo coloca em volta do JSON."""
    match = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.DOTALL)
    if match:
        return match.group(1).strip()
    if text.lstrip().startswith("{"):
        return text
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        return text[start : end + 1]
    return text


@router.get("/config")
def config():
    """Configuração da tela: modelo padrão e se a chave já está no lugar.

    O modelo padrão é resolvido contra o catálogo ao vivo para a tela não
    abrir com um slug que já saiu de circulação.
    """
    return {
        "model": _disponivel(DEFAULT_MODEL),
        "has_key": bool(os.getenv("OPENROUTER_API_KEY", "").strip()),
        "prompt_dir": PIPELINE_DIR.name,
    }


@router.get("/models")
def models():
    """Modelos gratuitos que suportam response_format (necessário no passo 3)."""
    now = time.time()
    if _models_cache["items"] and now - _models_cache["at"] < MODELS_CACHE_TTL:
        return {"models": _models_cache["items"]}

    try:
        resp = httpx.get(MODELS_URL, timeout=15.0)
        resp.raise_for_status()
        catalog = resp.json().get("data", [])
    except Exception as exc:  # catálogo indisponível: a tela fica com o padrão
        if _models_cache["items"]:
            return {"models": _models_cache["items"]}
        raise HTTPException(status_code=502, detail=f"Falha ao listar modelos gratuitos: {exc}")

    items = []
    for m in catalog:
        slug = m.get("id", "")
        params = m.get("supported_parameters") or []
        max_out = (m.get("top_provider") or {}).get("max_completion_tokens") or 0
        if not slug.endswith(":free"):
            continue
        if "response_format" not in params:
            continue
        if max_out < MAX_OUTPUT_TOKENS:
            continue
        items.append({"id": slug, "name": m.get("name", slug), "max_tokens": max_out})
    # maior saída primeiro: costuma ser o modelo mais capaz de saída longa
    items.sort(key=lambda i: i["max_tokens"], reverse=True)

    vivos = {m.get("id", "") for m in catalog}
    # o padrão entra mesmo filtrado, mas só se existir no catálogo: um slug morto
    # na lista vem pré-selecionado na tela e a etapa falha em 404
    if DEFAULT_MODEL in vivos and not any(i["id"] == DEFAULT_MODEL for i in items):
        items.insert(0, {"id": DEFAULT_MODEL, "name": DEFAULT_MODEL, "max_tokens": MAX_OUTPUT_TOKENS})

    _models_cache["at"] = now
    _models_cache["items"] = items
    return {"models": items}


@router.post("/step")
def step(req: StepRequest):
    """Roda uma etapa da pipeline. Cada etapa é uma sessão isolada: só recebe
    o prompt dela e a saída da etapa anterior."""
    prompt = _render_prompt(req.step, req.contexto)
    model = _disponivel((req.model or "").strip())
    texto, usado = _chat(prompt, model, json_mode=req.step == 3)

    if req.step == 3:
        texto = _strip_fences(texto)
        try:
            json.loads(texto)
        except json.JSONDecodeError as exc:
            raise HTTPException(
                status_code=422,
                detail=f"O modelo não devolveu JSON válido (linha {exc.lineno}). Corrija o conteúdo ou rode a etapa 3 de novo.",
            )

    return {"texto": texto, "model": usado}


def _extract_txt(data: bytes) -> str:
    """Texto puro: tenta utf-8 e cai para cp1252 (material colado do Windows)."""
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _extract_pdf(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(BytesIO(data))
    pages = [(page.extract_text() or "") for page in reader.pages]
    text = "\n\n".join(pages).strip()
    if not text:
        raise ValueError("PDF sem texto selecionável (provavelmente só imagem/scan).")
    return text


def _extract_docx(data: bytes) -> str:
    import docx

    document = docx.Document(BytesIO(data))
    parts = [p.text for p in document.paragraphs]
    for table in document.tables:  # tabelas do Word costumam carregar os números
        for row in table.rows:
            parts.append(" | ".join(cell.text.strip() for cell in row.cells))
    text = "\n".join(part for part in parts if part.strip()).strip()
    if not text:
        raise ValueError("Documento sem texto.")
    return text


_EXTRACTORS = {
    ".txt": _extract_txt,
    ".md": _extract_txt,
    ".pdf": _extract_pdf,
    ".docx": _extract_docx,
}


@router.post("/extract")
async def extract(files: list[UploadFile] = File(...)):
    """Extrai o texto dos materiais do lead localmente (etapa 1).

    Nada disso vai para a OpenRouter: o texto aparece na caixa de materiais para
    o usuário revisar antes de rodar a etapa.
    """
    if not files:
        raise HTTPException(status_code=400, detail="Nenhum arquivo enviado.")
    if len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(status_code=413, detail=f"Máximo de {MAX_UPLOAD_FILES} arquivos por vez.")

    itens, falhas = [], []
    for file in files:
        nome = Path(file.filename or "arquivo").name
        suffix = Path(nome).suffix.lower()
        if suffix not in UPLOAD_EXT:
            falhas.append({"nome": nome, "erro": f"Formato não suportado ({suffix or 'sem extensão'}). Use .txt, .md, .pdf ou .docx."})
            continue

        data = await file.read()
        if len(data) > MAX_UPLOAD_BYTES:
            falhas.append({"nome": nome, "erro": "Arquivo muito grande (máximo 15 MB)."})
            continue
        if not data:
            falhas.append({"nome": nome, "erro": "Arquivo vazio."})
            continue

        try:
            texto = _EXTRACTORS[suffix](data).strip()
        except HTTPException:
            raise
        except Exception as exc:  # PDF corrompido, docx inválido, etc.
            falhas.append({"nome": nome, "erro": f"Falha ao ler: {str(exc)[:160]}"})
            continue

        if not texto:
            falhas.append({"nome": nome, "erro": "Nenhum texto encontrado no arquivo."})
            continue
        itens.append({"nome": nome, "texto": texto})

    if not itens and not falhas:
        raise HTTPException(status_code=400, detail="Nenhum arquivo enviado.")
    return {"itens": itens, "falhas": falhas}


@router.post("/pptx")
def pptx(req: PptxRequest):
    """Monta o PPTX a partir do JSON do passo 3 e devolve o arquivo."""
    try:
        data = build_pptx_bytes(req.conteudo)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"JSON dos slides inválido: {exc}")

    nome = re.sub(r"[^\w\s-]", "", (req.nome or "Proposta")).strip() or "Proposta"
    return Response(
        content=data,
        media_type=PPTX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{nome}.pptx"'},
    )
