"""Busca de vagas abertas no repositório backend-br/vagas.

As vagas são issues abertas no GitHub, etiquetadas pelo próprio repositório
(PJ, Júnior, Remoto, CLT...). A busca usa a API REST pública (sem token) com o
filtro de etiquetas; em seguida um modelo gratuito do OpenRouter lê a lista e
diz quais vagas valem a pena, com um resumo de cada uma.

Sem OPENROUTER_API_KEY (ou se a IA falhar), a resposta traz a lista filtrada
pelo GitHub, com `fonte: "filtro"` — a busca nunca fica inutilizável.

Rotas: POST /job-search/
"""
import json
import os
import re
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from routers.pipeline import DEFAULT_MODEL, _chat, _disponivel, _strip_fences

REPO = "backend-br/vagas"
GITHUB_API = f"https://api.github.com/repos/{REPO}/issues"
GITHUB_ISSUE_URL = f"https://github.com/{REPO}/issues"
TIMEOUT = httpx.Timeout(25.0, connect=10.0)

# Etiquetas do repositório que a tela oferece como filtro. A busca do GitHub
# combina as etiquetas com E lógico: marcar as três devolve só vaga com as três.
DEFAULT_LABELS = ["PJ", "Júnior", "Remoto"]
MAX_JOBS = 30

router = APIRouter(prefix="/job-search", tags=["job-search"])


class SearchRequest(BaseModel):
    labels: list[str] = Field(default_factory=lambda: list(DEFAULT_LABELS))


def _github_headers() -> dict:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "Dharma-API",
    }
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if token:  # opcional: sem token o GitHub limita a 60 buscas por hora
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _fetch_issues(labels: list[str]) -> list[dict]:
    params = {
        "state": "open",
        "sort": "created",
        "direction": "desc",
        "per_page": str(MAX_JOBS),
        "labels": ",".join(labels),
    }
    try:
        resp = httpx.get(GITHUB_API, params=params, headers=_github_headers(), timeout=TIMEOUT)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"GitHub não respondeu ({exc.__class__.__name__}).")

    if resp.status_code == 403 or resp.status_code == 429:
        raise HTTPException(
            status_code=429,
            detail="Limite de buscas do GitHub atingido. Aguarde alguns minutos"
            " ou defina GITHUB_TOKEN em backend/.env.",
        )
    if resp.status_code == 422:
        raise HTTPException(
            status_code=400,
            detail=f"Etiqueta inválida para {REPO}: {', '.join(labels)}.",
        )
    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"GitHub respondeu {resp.status_code}.")

    try:
        items = resp.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Resposta ilegível do GitHub.")

    jobs = []
    for item in items:
        if "pull_request" in item:  # PRs aparecem na listagem de issues
            continue
        jobs.append(_job(item))
    return jobs


def _company_and_role(title: str) -> tuple[str, str]:
    """Separa empresa e cargo do título da issue.

    Os títulos seguem quase sempre `[Remoto] Cargo - Empresa`; quando não seguem,
    o título inteiro vira o cargo e a empresa fica vazia (nunca inventada).
    """
    texto = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", title).strip()
    partes = [p.strip() for p in texto.split(" - ") if p.strip()]
    if len(partes) >= 2:
        return partes[-1], " - ".join(partes[:-1])
    return "", texto


def _job(item: dict) -> dict:
    company, role = _company_and_role(item.get("title") or "")
    return {
        "number": item.get("number"),
        "title": item.get("title") or "",
        "company": company,
        "role": role,
        "url": item.get("html_url") or f"{GITHUB_ISSUE_URL}/{item.get('number')}",
        "labels": [label.get("name", "") for label in item.get("labels") or []],
        "created_at": (item.get("created_at") or "")[:10],
    }


def _dias(iso: str) -> str:
    try:
        quando = datetime.fromisoformat(iso).replace(tzinfo=timezone.utc)
    except ValueError:
        return "?"
    return str(max(0, (datetime.now(timezone.utc) - quando).days))


def _prompt(jobs: list[dict], labels: list[str]) -> str:
    linhas = "\n".join(
        f"{job['number']} | {job['title']} | {', '.join(job['labels'][:8])} | {_dias(job['created_at'])} dias"
        for job in jobs
    )
    return f"""Você ajuda uma pessoa desenvolvedora júnior a achar vagas.

Abaixo estão vagas reais publicadas no GitHub ({REPO}), já filtradas pelas
etiquetas: {", ".join(labels)}. Cada linha é:
numero | titulo | etiquetas | idade

{linhas}

Escolha as até 8 vagas mais aderentes a um perfil júnior, contratação PJ e
trabalho remoto, da mais para a menos aderente. Use apenas números da lista —
nunca invente vagas.

Responda somente JSON, sem texto fora dele:
{{
  "resumo": "uma frase sobre o que essas vagas têm em comum",
  "selecionadas": [
    {{
      "numero": 123,
      "empresa": "nome da empresa (vazio se não der para saber)",
      "cargo": "cargo em português, sem as etiquetas do título",
      "resumo": "o que a vaga pede, em uma frase",
      "motivo": "por que combina com júnior/PJ/remoto, em uma frase curta"
    }}
  ]
}}"""


def _ai_selection(jobs: list[dict], labels: list[str]) -> dict | None:
    """Curadoria por modelo gratuito. Qualquer falha vira None (cai no filtro)."""
    if not os.getenv("OPENROUTER_API_KEY", "").strip() or not jobs:
        return None
    try:
        texto, _modelo = _chat(_prompt(jobs, labels), _disponivel(DEFAULT_MODEL), json_mode=True)
        dados = json.loads(_strip_fences(texto))
    except (HTTPException, ValueError) as exc:
        print(f"[job-search] IA indisponível: {exc.__class__.__name__}")
        return None

    selecionadas = dados.get("selecionadas")
    if not isinstance(selecionadas, list):
        return None
    return {"resumo": str(dados.get("resumo") or "").strip(), "selecionadas": selecionadas}


@router.post("/")
def search_jobs(data: SearchRequest):
    labels = [label.strip() for label in data.labels if label.strip()] or list(DEFAULT_LABELS)
    jobs = _fetch_issues(labels)
    resposta = {
        "vagas": jobs,
        "resumo": "",
        "fonte": "filtro",
        "aviso": "",
        "labels": labels,
        "total": len(jobs),
    }
    if not jobs:
        resposta["aviso"] = "Nenhuma vaga aberta com todas essas etiquetas. Desmarque uma delas para ampliar."
        return resposta

    curadoria = _ai_selection(jobs, labels)
    if not curadoria:
        resposta["aviso"] = "IA indisponível agora: mostrando todas as vagas do filtro (sem curadoria)."
        return resposta

    por_numero = {job["number"]: job for job in jobs}
    escolhidas = []
    for item in curadoria["selecionadas"]:
        try:
            numero = int(item.get("numero"))
        except (TypeError, ValueError):
            continue
        base = por_numero.get(numero)
        if not base or any(v["number"] == numero for v in escolhidas):
            continue
        escolhidas.append(
            {
                **base,
                "company": str(item.get("empresa") or "").strip() or base["company"],
                "role": str(item.get("cargo") or "").strip() or base["role"],
                "summary": str(item.get("resumo") or "").strip(),
                "reason": str(item.get("motivo") or "").strip(),
            }
        )
    if not escolhidas:  # a IA não apontou nenhuma vaga da lista
        resposta["aviso"] = "A IA não destacou nenhuma vaga desta busca: mostrando todas as do filtro."
        return resposta

    resposta.update({"vagas": escolhidas, "resumo": curadoria["resumo"], "fonte": "ia"})
    return resposta
