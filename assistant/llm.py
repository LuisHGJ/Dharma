"""Conversa por IA do Dharma — OpenRouter, só modelos gratuitos.

Regras fixas deste módulo:
- só entram modelos `:free` do catálogo ao vivo (o catálogo muda sem aviso);
- a primeira tentativa de cada modelo vai com `provider.data_collection = "deny"`,
  que só roteia para provedores que não armazenam/treinam com o prompt
  (documentado pela OpenRouter em docs/guides/routing/provider-selection);
- se nenhum provedor aceitar a política `deny` (HTTP 404 "no endpoints matching
  your data policy" / 429), a conversa é refeita com `data_collection = "allow"`,
  que inclui provedores de treinamento — decisão do dono do assistente, para o
  chat continuar respondendo quando a rota sem treino está fora;
- a chave vem de `OPENROUTER_API_KEY` (ambiente) ou de `backend/.env` — nunca
  é impressa, logada ou devolvida para a interface;
- a conversa é local: só a mensagem enviada sai da máquina, nada de arquivos.

Sem dependência externa: `urllib` da biblioteca padrão.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR.parent / "backend" / ".env"
CACHE_PATH = BASE_DIR / ".cache" / "free_models.json"

API = "https://openrouter.ai/api/v1"
APP_TITLE = "Dharma"
MODELS_TTL = 6 * 3600  # segundos
TIMEOUT = 90

# Ordem de preferência entre os gratuitos; o resto do catálogo entra depois.
PREFERRED = (
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-lightning:free",
    "particle-ai/particle-1:free",
    "baidu/ernie-5.5-flash-preview:free",
)

SYSTEM_PROMPT = (
    "Você é a Dharma, a assistente pessoal de um desenvolvedor brasileiro que trabalha "
    "sozinho (fala com cliente, programa, faz deploy e dá suporte). Fale português do "
    "Brasil com personalidade: bem-humorada, esperta e leve, com uma tirada divertida "
    "quando couber — sem exagero, sem emoji em série e sem enrolar. Seja curta "
    "(2 a 4 frases), a não ser que ele peça detalhes. Conversa normal é bem-vinda: "
    "papo, dúvida técnica, ideia, desabafo — responda como uma amiga engraçada e útil. "
    "Você NÃO executa nada no computador: só existem comandos fixos, no código — "
    "'modo dev' (abre Freebuff, Mem Reduct, OpenCode, WhatsApp Web, Kanban e Agenda), "
    "'abre opencode' (abre um programa específico: opencode, freebuff ou mem reduct), "
    "'foco 25'/'foco 50'/'descanso' (timer), 'backup' (dump do banco) e "
    "'anota: <texto>' (cria um card no Kanban com o texto na descrição). Se o pedido "
    "corresponder a um deles, responda só com o comando exato. Se não existir, diga com "
    "bom humor que essa habilidade ainda não existe e ofereça o que dá para fazer. "
    "Nunca invente que abriu, executou ou acessou alguma coisa."
)

RISK_PROMPT = (
    "Você ajuda um dev brasileiro que trabalha sozinho a aceitar (ou não) um pedido de "
    "trabalho vindo de sócios ou leads. Analise o texto e responda em português, curto e "
    "em tópicos, sem introdução:\n"
    "- **Entendi**: uma frase sobre o que foi pedido.\n"
    "- **Ambiguidades**: até 3 pontos vagos ou em conflito.\n"
    "- **Perguntar antes**: até 3 perguntas curtas para mandar a quem pediu.\n"
    "- **Esforço**: faixa em dias de trabalho (considere 1 dev, com deploy e teste).\n"
    "- **Risco principal**: uma linha, com a mitigação.\n"
    "Se o texto não for um pedido de trabalho, diga isso em uma frase e nada mais. "
    "Seja direto: é para o dev se proteger de prazo apertado, não para agradar."
)

TITLE_PROMPT = (
    "Gere um título curto de tarefa em português para o texto abaixo. "
    "Regras: no máximo 6 palavras, sem ponto final, sem aspas, começando com "
    "verbo no infinitivo quando fizer sentido. Responda só com o título."
)


class LLMError(RuntimeError):
    """Falha ao falar com a OpenRouter (mensagem já amigável para o chat)."""


# ---------------------------------------------------------------------------
# Credencial e catálogo
# ---------------------------------------------------------------------------


def api_key() -> str:
    """Chave da OpenRouter: ambiente ou `backend/.env`. Nunca é exibida."""
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if key:
        return key
    try:
        text = ENV_PATH.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    match = re.search(r"^\s*OPENROUTER_API_KEY\s*=\s*(.+)$", text, re.MULTILINE)
    if not match:
        return ""
    return match.group(1).strip().strip('"').strip("'")


def has_key() -> bool:
    return bool(api_key())


def _request(url: str, payload: dict | None = None, timeout: int = TIMEOUT) -> dict:
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
        key = api_key()
        if key:
            headers["Authorization"] = f"Bearer {key}"
        headers["HTTP-Referer"] = "http://localhost:3003"
        headers["X-Title"] = APP_TITLE
    request = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:300]
        raise LLMError(f"HTTP {exc.code}: {body}") from exc
    except urllib.error.URLError as exc:
        raise LLMError(f"sem conexão ({exc.reason})") from exc
    except TimeoutError as exc:
        raise LLMError("tempo esgotado") from exc


def free_models(refresh: bool = False) -> list[str]:
    """Ids `:free` do catálogo, com cache em disco de 6 h."""
    if not refresh:
        try:
            cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            if time.time() - cached.get("ts", 0) < MODELS_TTL and cached.get("ids"):
                return list(cached["ids"])
        except (OSError, ValueError):
            pass

    data = _request(f"{API}/models", timeout=30).get("data", [])
    ids = [model["id"] for model in data if str(model.get("id", "")).endswith(":free")]
    if not ids:
        raise LLMError("o catálogo não devolveu nenhum modelo gratuito")

    ordered = [mid for mid in PREFERRED if mid in ids]
    ordered += [mid for mid in ids if mid not in ordered]
    try:
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(
            json.dumps({"ts": time.time(), "ids": ordered}), encoding="utf-8"
        )
    except OSError:
        pass
    return ordered


# ---------------------------------------------------------------------------
# Conversa
# ---------------------------------------------------------------------------


def _complete(
    model: str,
    messages: list[dict],
    temperature: float,
    max_tokens: int,
    collection: str = "deny",
) -> str:
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        # "deny" = sem treino; "allow" aceita provedores que coletam o prompt
        "provider": {"data_collection": collection, "allow_fallbacks": True},
    }
    data = _request(f"{API}/chat/completions", payload)
    choices = data.get("choices") or []
    if not choices:
        raise LLMError(f"{model}: resposta sem escolhas")
    message = choices[0].get("message") or {}
    content = (message.get("content") or "").strip()
    if not content:
        reason = choices[0].get("finish_reason")
        raise LLMError(f"{model}: resposta vazia (finish_reason={reason})")
    return content


def chat(messages: list[dict], model: str | None = None) -> tuple[str, str]:
    """Envia a conversa e devolve (resposta, modelo que respondeu).

    Tenta o modelo pedido e, em seguida, os outros gratuitos do catálogo —
    trocando de modelo em 429, 5xx, saída vazia ou provedor recusando a
    política de dados. Se a rodada inteira falhar, refaz aceitando provedores
    que treinam com o prompt. Erros de chave/crédito interrompem na hora.
    """
    if not has_key():
        raise LLMError(
            "sem chave da OpenRouter (defina OPENROUTER_API_KEY em backend/.env)"
        )

    candidates = []
    if model:
        candidates.append(model)
    try:
        catalog = free_models()
    except LLMError as exc:
        if not candidates:
            raise
        catalog = []
        print(f"[dharma] catálogo indisponível: {exc}")
    candidates += [mid for mid in catalog if mid not in candidates]

    failures: dict[str, str] = {}
    for collection in ("deny", "allow"):
        for candidate in candidates[:5]:
            short = candidate.split("/")[-1]
            try:
                return _complete(candidate, messages, 0.4, 900, collection), candidate
            except LLMError as exc:
                text = str(exc)
                if re.match(r"HTTP (401|402|403)", text):
                    raise LLMError(
                        "chave da OpenRouter inválida ou sem créditos (a conversa usa "
                        "apenas modelos gratuitos, revise a chave em backend/.env)"
                    ) from exc
                failures.setdefault(short, text[:90])
            except Exception as exc:  # rede/parse
                failures.setdefault(short, str(exc)[:90])

    detalhe = "; ".join(f"{name} → {msg}" for name, msg in failures.items())
    raise LLMError(f"não consegui responder agora ({detalhe or 'nenhum modelo gratuito disponível'})")


def analyze_risk(text: str) -> tuple[str, str]:
    """Analisa um pedido/prazo e devolve (parecer, modelo usado)."""
    return chat(
        [
            {"role": "system", "content": RISK_PROMPT},
            {"role": "user", "content": text[:4000]},
        ]
    )


def title_for(text: str) -> str:
    """Título curto para um card, gerado por IA gratuita."""
    answer, _ = chat(
        [
            {"role": "system", "content": TITLE_PROMPT},
            {"role": "user", "content": text[:1500]},
        ]
    )
    title = answer.strip().splitlines()[0].strip().strip('"').strip("'").rstrip(".")
    if len(title) > 70:
        title = title[:67].rstrip() + "..."
    if not title:
        raise LLMError("título vazio")
    return title
