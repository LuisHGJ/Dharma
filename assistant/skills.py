"""Habilidades fixas do Dharma — tudo hardcoded, nada gerado por IA.

Este arquivo é a única porta pela qual o assistente toca no computador. Cada
habilidade é uma função explícita, com caminhos, URLs e comandos fixos no
código; não existe shell livre, execução de texto arbitrário nem leitura de
arquivos do usuário.

Habilidades:
- `run_dev_mode()`  — abre Freebuff, Mem Reduct, WhatsApp Web, Kanban e Agenda;
- `parse_focus()`   — interpreta "foco 25", "foco pausar", "foco continuar", "foco resetar", "descanso 10" (o timer roda na UI);
- `create_backup()` — POST /backup/ na API local do Dharma;
- `create_card()`   — cria um card no Kanban com o texto na descrição e o
  título gerado por um modelo gratuito (`llm.title_for`).

Teste sem abrir nada: `python assistant/dharma.py --dev-check`.
"""

from __future__ import annotations

import glob
import json
import os
import re
import subprocess
import time
import unicodedata
import urllib.error
import urllib.request
import webbrowser
from dataclasses import dataclass

try:
    import llm
except Exception:  # pragma: no cover - sem o módulo, o título cai no fallback
    llm = None


API_BASE = os.environ.get("DHARMA_API", "http://localhost:8008").rstrip("/")


@dataclass(frozen=True)
class Program:
    """Programa que o Dharma sabe abrir."""

    key: str
    label: str
    candidates: tuple[str, ...]  # caminhos (aceita %VAR% e curinga *)
    process: str  # nome do executável no gerenciador de tarefas


PROGRAMS: tuple[Program, ...] = (
    Program(
        key="freebuff",
        label="Freebuff",
        candidates=(
            r"%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\Freebuff.exe",
            r"%LOCALAPPDATA%\Programs\*\Freebuff.exe",
        ),
        process="freebuff.exe",
    ),
    Program(
        key="opencode",
        label="OpenCode",
        candidates=(
            r"%LOCALAPPDATA%\Programs\ai.opencode.desktop\OpenCode.exe",
            r"%LOCALAPPDATA%\Programs\*\OpenCode.exe",
        ),
        process="opencode.exe",
    ),
    Program(
        key="memreduct",
        label="Mem Reduct",
        candidates=(
            r"%ProgramFiles%\Mem Reduct\memreduct.exe",
            r"%ProgramFiles(x86)%\Mem Reduct\memreduct.exe",
            r"%LOCALAPPDATA%\Mem Reduct\memreduct.exe",
        ),
        process="memreduct.exe",
    ),
)

# Abas abertas no navegador padrão.
LINKS: tuple[tuple[str, str], ...] = (
    ("WhatsApp Web", "https://web.whatsapp.com/"),
    ("Kanban", "https://ssi.mentto.com.br/#/kanban"),
    ("Agenda", "https://calendar.google.com/calendar/u/5/r"),
)

PAUSA = 0.6  # segundos entre aberturas, para o Windows não engasgar

HELP_TEXT = (
    "Comandos que eu já executo (tudo fixo no código):\n"
    "• modo dev — abre Freebuff, Mem Reduct, OpenCode, WhatsApp Web, Kanban e Agenda\n"
    "• abre opencode — abre um programa específico (opencode, freebuff, mem reduct)\n"
    "• foco 25 / foco 50 — timer de foco (foco pausar, foco continuar, foco resetar, foco parar)\n"
    "• descanso 5 — pausa de descanso entre focos (descanso padrão: 5 min)\n"
    "• backup — gera o dump do banco pela API do Dharma\n"
    "• anota: <texto> — cria um card no Kanban (o título vem da IA)\n"
    "• risco: <texto> — analisa um pedido: ambiguidades, perguntas e esforço antes de aceitar\n"
    "• ajuda — esta lista\n\n"
    "Atalho: Shift+D mostra/oculta a Dharma de qualquer lugar do Windows.\n\n"
    "Qualquer outra frase vai para o modelo gratuito (sem treino) e volta como "
    "conversa normal."
)


# ---------------------------------------------------------------------------
# Reconhecimento de comandos (sem IA: expressões regulares)
# ---------------------------------------------------------------------------


def _normalize(text: str) -> str:
    without_accents = unicodedata.normalize("NFKD", text)
    without_accents = "".join(c for c in without_accents if not unicodedata.combining(c))
    return without_accents.lower().strip()


CARD_PREFIX = re.compile(
    r"^\s*(?:me\s+)?(?:cria(?:r)?\s+(?:um\s+)?card|anota(?:r)?|card)\s*[:\-]?\s*", re.IGNORECASE
)


def card_description(text: str) -> str:
    """Remove o comando do começo: "anota: cliente pediu X" → "cliente pediu X"."""
    return CARD_PREFIX.sub("", text or "").strip()


RISK_PREFIX = re.compile(
    r"^\s*(?:risco\s*[:\-]"
    r"|analis[ae]r?\s+(?:(?:esse|este|o)\s+)?(?:pedido|briefing|escopo)\s*[:\-]?)\s*",
    re.IGNORECASE,
)


def risk_text(text: str) -> str:
    """Tira o comando do começo: "risco: prazo amanhã" → "prazo amanhã"."""
    return RISK_PREFIX.sub("", text or "").strip()


def parse_focus(text: str):
    """Devolve minutos (int), "stop", "pause", "resume", "reset", "break" ou None."""
    normalized = _normalize(text)
    if not re.search(r"\b(foco|pomodoro|timer|descanso|descansar|break)\b", normalized):
        return None
    if re.search(
        r"\b(parar|para|paro|cancelar|cancela|encerrar|encerra|fechar|fecha|"
        r"desligar|desliga|tirar|tira|sair)\b",
        normalized,
    ):
        return "stop"
    if re.search(r"\b(pausar|pausa|segurar|segura)\b", normalized):
        return "pause"
    if re.search(r"\b(continuar|continua|retomar|retoma|despausar|despausa)\b", normalized):
        return "resume"
    if re.search(r"\b(resetar|reseta|reset|zerar|zera|reiniciar|reinicia)\b", normalized):
        return "reset"
    if re.search(r"\b(descanso|descansar|break)\b", normalized):
        return "break"
    match = re.search(r"\b(\d{1,3})\b", normalized)
    if match:
        minutes = int(match.group(1))
        if 1 <= minutes <= 180:
            return minutes
    return 25


def parse_break_minutes(text: str, default: int = 5) -> int:
    """Minutos de descanso pedidos ("descanso 10" → 10; sem número → 5)."""
    match = re.search(r"\b(\d{1,3})\b", _normalize(text))
    if match:
        minutes = int(match.group(1))
        if 1 <= minutes <= 60:
            return minutes
    return default


def parse_open(text: str) -> str | None:
    """Chave do programa em frases como "abre o opencode" (None se não for pedido)."""
    normalized = _normalize(text)
    if not re.search(r"\b(abre|abrir|abri|inicia|iniciar|liga|ligar|roda|rodar)\b", normalized):
        return None
    for program in PROGRAMS:
        if program.key in normalized or _normalize(program.label) in normalized:
            return program.key
    return None


def match_command(text: str) -> str | None:
    """Reconhece comandos por palavra-chave."""
    if not text:
        return None
    normalized = _normalize(text)
    # comandos só valem em frases curtas e sem pergunta, para não sequestrar
    # uma conversa normal ("fiz backup ontem, deu certo?" vira conversa).
    short = len(normalized.split()) <= 8 and "?" not in text

    if re.search(r"\b(ajuda|help|comandos|o que voce faz)\b", normalized):
        return "help"
    if CARD_PREFIX.match(text) or re.search(r"\b(criar card|cria card|anota)\b", normalized):
        return "card"
    if RISK_PREFIX.match(text):
        return "risk"
    if short and parse_focus(text) is not None:
        return "focus"
    if short and parse_open(text) is not None:
        return "open"
    if short and re.search(r"\b(backup|salvar banco)\b", normalized):
        return "backup"
    if short and (
        re.search(r"\b(dev|dev mode|modo desenvolvimento)\b", normalized)
        or "modo dev" in normalized
    ):
        return "dev"
    return None


# ---------------------------------------------------------------------------
# Modo dev
# ---------------------------------------------------------------------------


def _expand(path: str) -> str:
    return os.path.expandvars(path)


def find_program(program: Program) -> str | None:
    """Devolve o primeiro caminho existente entre os candidatos."""
    for candidate in program.candidates:
        path = _expand(candidate)
        if "*" in path:
            matches = sorted(glob.glob(path))
            if matches:
                return matches[0]
        elif os.path.isfile(path):
            return path
    return None


def running_processes() -> set[str]:
    """Nomes de imagem em execução (minúsculos). Vazio se o tasklist falhar."""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        result = subprocess.run(
            ["tasklist", "/FO", "CSV", "/NH"],
            capture_output=True,
            text=True,
            timeout=15,
            creationflags=flags,
        )
    except Exception:
        return set()

    names: set[str] = set()
    for line in result.stdout.splitlines():
        first = line.split('","')[0].strip('" ').strip().lower()
        if first:
            names.add(first)
    return names


def open_program(key: str, report, dry_run: bool = False) -> str | None:
    """Abre um programa específico das PROGRAMS. Devolve o caminho usado."""
    program = next((item for item in PROGRAMS if item.key == key), None)
    if program is None:
        report(f"programa desconhecido: {key}", "error")
        return None
    path = find_program(program)
    if path is None:
        report(f"{program.label}: não encontrei o executável", "error")
        return None
    if program.process in running_processes():
        report(f"{program.label}: já estava aberto", "skip")
        return path
    if dry_run:
        report(f"{program.label}: abriria {path}", "ok")
        return path
    try:
        os.startfile(path)  # type: ignore[attr-defined]
    except Exception as exc:
        report(f"{program.label}: falhou ({exc})", "error")
        return None
    report(f"{program.label}: aberto", "ok")
    return path


def run_dev_mode(report, dry_run: bool = False) -> tuple[int, int, int]:
    """Abre o ambiente de trabalho. Devolve (abertos, já abertos, falhas)."""
    running = running_processes() if not dry_run else set()
    opened = skipped = failed = 0

    for program in PROGRAMS:
        path = find_program(program)
        if path is None:
            report(f"{program.label}: não encontrei o executável", "error")
            failed += 1
            continue
        if program.process in running:
            report(f"{program.label}: já estava aberto", "skip")
            skipped += 1
            continue
        if dry_run:
            report(f"{program.label}: abriria {path}", "ok")
            opened += 1
            continue
        try:
            os.startfile(path)  # type: ignore[attr-defined]
        except Exception as exc:
            report(f"{program.label}: falhou ({exc})", "error")
            failed += 1
            continue

        report(f"{program.label}: aberto", "ok")
        opened += 1
        running.add(program.process)
        time.sleep(PAUSA)

    for label, url in LINKS:
        if dry_run:
            report(f"{label}: abriria {url}", "ok")
            opened += 1
            continue
        try:
            webbrowser.open(url, new=2)
        except Exception as exc:
            report(f"{label}: falhou ({exc})", "error")
            failed += 1
            continue

        report(f"{label}: aberto no navegador", "ok")
        opened += 1
        time.sleep(PAUSA)

    return opened, skipped, failed


# ---------------------------------------------------------------------------
# API local do Dharma (Kanban e backup)
# ---------------------------------------------------------------------------


def _http(method: str, path: str, payload: dict | None = None, timeout: int = 30):
    url = f"{API_BASE}{path}"
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"

    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:200]
        raise RuntimeError(f"API respondeu {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(
            f"API do Dharma fora do ar em {API_BASE} ({exc.reason}) — rode o docker compose"
        ) from exc
    return json.loads(body) if body else None


def create_backup(report) -> str | None:
    """Gera o dump do banco pela API. Devolve o nome do arquivo criado."""
    report("Gerando backup do banco...", "info")
    try:
        result = _http("POST", "/backup/", timeout=180) or {}
    except Exception as exc:
        report(f"Backup falhou: {exc}", "error")
        return None

    filename = result.get("filename", "?")
    report(f"Backup criado: {filename}", "ok")
    try:
        saved = _http("GET", "/backup/") or []
        report(f"{len(saved)} backup(s) guardados no banco (limite de 10).", "info")
    except Exception:
        pass
    return filename


def _fallback_title(text: str) -> str:
    line = (text or "").strip().splitlines()[0] if (text or "").strip() else "Nova tarefa"
    words = line.split()
    title = " ".join(words[:6])
    if len(title) > 60:
        title = title[:57].rstrip() + "..."
    return title.rstrip(".,;:")


def create_card(description: str, report, column_name: str | None = None) -> dict | None:
    """Cria um card com a descrição e o título gerado por IA gratuita."""
    description = (description or "").strip()
    if not description:
        report("Escreva a descrição do card: 'anota: <texto>'.", "info")
        return None

    try:
        columns = _http("GET", "/columns/") or []
    except Exception as exc:
        report(f"Kanban indisponível: {exc}", "error")
        return None
    if not columns:
        report("Não há nenhuma coluna no Kanban.", "error")
        return None

    wanted = (column_name or "A Fazer").lower()
    column = next((c for c in columns if c["name"].lower() == wanted), columns[0])

    title = ""
    if llm is not None:
        report("Gerando o título do card com IA gratuita...", "info")
        try:
            title = llm.title_for(description)
            report(f"Título gerado: {title}", "ok")
        except Exception as exc:
            report(f"IA indisponível ({exc}).", "skip")
    if not title:
        title = _fallback_title(description)
        report(f"Usei o começo do texto como título: {title}", "skip")

    try:
        card = _http(
            "POST",
            "/cards/",
            {"column_id": column["id"], "title": title, "description": description},
        )
    except Exception as exc:
        report(f"Não consegui criar o card: {exc}", "error")
        return None

    report(f"Card criado em \"{column['name']}\": {title}", "ok")
    return card or {}
