"""Dharma — assistente flutuante (chat por texto e voz).

Resumo do que este arquivo faz hoje:
- mantém o ícone na bandeja do Windows (mostrar/ocultar) e o atalho Shift+D;
- mostra a Dharma flutuando, com um pequeno ícone de chat ao lado;
- as habilidades ficam dentro do chat, cada ícone com uma dica ao passar o mouse;
- clicar na imagem oculta a assistente (o chat fica aberto enquanto visível);
- o chat conversa com modelos gratuitos da OpenRouter (só `:free`, sempre com
  `data_collection: deny`, ou seja, provedores que não treinam com o prompt),
  fala as respostas com as vozes do Windows e ouve pelo microfone (Vosk offline);
- executa habilidades fixas do `skills.py` (modo dev, foco, backup, card).

Execução: `python assistant/dharma.py` (mostra erros) ou duplo clique em
`assistant/Dharma.vbs` (sem console).
"""

from __future__ import annotations

import argparse
import json
import math
import queue
import sys
import threading
import time
import tkinter as tk
import traceback
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm  # noqa: E402
import skills  # noqa: E402
import voice  # noqa: E402

try:  # opcional
    from PIL import Image, ImageDraw, ImageFilter, ImageTk

    HAS_PIL = True
except Exception:  # pragma: no cover - ambiente sem Pillow
    HAS_PIL = False


# ---------------------------------------------------------------------------
# Log de erros em arquivo (o Dharma.vbs roda sem console: sem arquivo, nada sobra)
# ---------------------------------------------------------------------------

LOG_PATH = Path(__file__).resolve().parent / "dharma_error.log"
LOG_MAX_BYTES = 1_000_000
SETTINGS_PATH = Path(__file__).resolve().parent / "settings.json"


def report_error(context: str, exc_info=None) -> str:
    """Grava o erro (com traceback) no log, imprime se houver console e devolve o resumo."""
    exc_info = exc_info or sys.exc_info()
    exc_type, value, tb = exc_info
    summary = context if exc_type is None else f"{context}: {exc_type.__name__}: {value}"
    try:
        if LOG_PATH.exists() and LOG_PATH.stat().st_size > LOG_MAX_BYTES:
            LOG_PATH.unlink()
        with LOG_PATH.open("a", encoding="utf-8") as handle:
            handle.write(f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {summary}\n")
            if exc_type is not None:
                handle.write("".join(traceback.format_exception(*exc_info)) + "\n")
    except OSError:
        pass  # logar nunca pode derrubar o assistente
    if exc_type is not None and sys.stderr is not None:
        traceback.print_exception(*exc_info)
    return summary


def load_settings() -> dict:
    """Preferências do chat (voz e liga/desliga), guardadas em assistant/settings.json."""
    try:
        return json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_settings(data: dict) -> None:
    try:
        SETTINGS_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        report_error("não consegui salvar settings.json")


def install_error_logging() -> None:
    """Manda erros não tratados (thread principal e threads) para o arquivo."""
    sys.excepthook = lambda kind, value, tb: report_error("erro não tratado", (kind, value, tb))
    threading.excepthook = lambda args: report_error(
        f"erro na thread {getattr(args.thread, 'name', '?')}",
        (args.exc_type, args.exc_value, args.exc_traceback),
    )


try:  # opcional
    import pystray

    HAS_TRAY = True
except Exception:  # pragma: no cover - ambiente sem pystray
    HAS_TRAY = False

# ---------------------------------------------------------------------------
# Caminhos e identidade visual (ver skills/identidade-visual.md)
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
ASSET_IMAGE = BASE_DIR / "assets" / "dharma.png"

KEY_COLOR = "#010203"  # cor-chave usada para recortar a janela (Windows)
BG = "#060709"
SURFACE = "#0A0D11"
BORDER = "#1C2128"
TEXT = "#C9CDD8"
TEXT_DIM = "#6B7280"
WHITE = "#FFFFFF"
ACCENT = "#B75142"
GREEN = "#22C55E"
RED = "#EF4444"
SURFACE_RGB = (10, 13, 17)
ACCENT_RGB = (183, 81, 66)
TEXT_RGB = (201, 205, 216)

ORB_SIZE = 152  # 20% menor que os 190 px originais
FRAME_COUNT = 22
FRAME_MS = 70

CHAT_W = 430
CHAT_H = 610

SKILL_ICON = 30
TOOLTIP_DELAY_MS = 380

MOD_SHIFT = 0x0004
MOD_NOREPEAT = 0x4000
WM_HOTKEY = 0x0312
WM_QUIT = 0x0012
HOTKEY_ID = 0xD11
HOTKEY_LABEL = "Shift+D"
MUTEX_NAME = "DharmaAssistenteSingleInstance"
_mutex_handle = None  # mantém o mutex vivo enquanto o processo existir


def _rgb(hex_color: str) -> tuple[int, int, int]:
    hex_color = hex_color.lstrip("#")
    return tuple(int(hex_color[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def _flatten(img, size: int):
    """Achata RGBA sobre a cor-chave: o Windows remove essa cor, virando transparência."""
    flat = Image.new("RGB", (size, size), _rgb(KEY_COLOR))
    flat.paste(img, (0, 0), img)
    return flat


class HotkeyListener:
    """Atalho global (Windows) via `RegisterHotKey`, sem dependência externa.

    Roda em uma thread própria com o próprio laço de mensagens: o Windows
    entrega `WM_HOTKEY` mesmo com o Dharma sem foco e sem instalar gancho de
    teclado (nada de capturar as teclas do sistema).
    """

    def __init__(self, on_trigger, on_error) -> None:
        self._on_trigger = on_trigger
        self._on_error = on_error
        self._thread_id: int | None = None
        self._thread: threading.Thread | None = None
        self.ok = False

    def start(self) -> None:
        if sys.platform != "win32":
            self._on_error()
            return
        self._thread = threading.Thread(target=self._run, name="dharma-hotkey", daemon=True)
        self._thread.start()

    def _run(self) -> None:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        self._thread_id = ctypes.windll.kernel32.GetCurrentThreadId()

        if not user32.RegisterHotKey(None, HOTKEY_ID, MOD_SHIFT | MOD_NOREPEAT, ord("D")):
            self.ok = False
            self._on_error()
            return

        self.ok = True
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == WM_HOTKEY and msg.wParam == HOTKEY_ID:
                self._on_trigger()
        user32.UnregisterHotKey(None, HOTKEY_ID)

    def stop(self) -> None:
        if self._thread_id is None:
            return
        try:
            import ctypes

            ctypes.windll.user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Imagens: assistente, orb de fallback e ícones das habilidades
# ---------------------------------------------------------------------------


def _assistant_base(size: int):
    """Prepara a imagem do assistente no tamanho pedido, com sombra suave.

    A sombra dá a sensação de flutuar e disfarça a borda de 1px criada pelo
    recorte por cor-chave (a janela não suporta transparência por pixel).
    """
    try:
        source = Image.open(ASSET_IMAGE).convert("RGBA")
    except FileNotFoundError:
        return None
    except Exception as exc:
        print(f"[dharma] não consegui abrir {ASSET_IMAGE}: {exc}", file=sys.stderr)
        return None

    bbox = source.getbbox()
    if bbox:
        source = source.crop(bbox)

    side = int(size * 0.94)
    source.thumbnail((side, side), Image.LANCZOS)

    x = (size - source.width) // 2
    y = (size - source.height) // 2 - int(size * 0.01)

    sprite = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sprite.alpha_composite(source, (x, y))

    blur_r = max(2, int(size * 0.045))
    mask = source.getchannel("A").filter(ImageFilter.GaussianBlur(blur_r))
    shadow_mask = Image.new("L", (size, size), 0)
    shadow_mask.paste(mask, (x, y + max(2, int(size * 0.03))))
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shadow.putalpha(shadow_mask.point(lambda v: int(v * 0.45)))

    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.alpha_composite(shadow)
    out.alpha_composite(sprite)
    return out


def _ring(size: int, radius: float, color: tuple[int, int, int], alpha: int):
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    c = size / 2
    ImageDraw.Draw(layer).ellipse(
        [c - radius, c - radius, c + radius, c + radius],
        fill=(color[0], color[1], color[2], max(0, min(255, alpha))),
    )
    return layer


def _build_parts(size: int):
    """Devolve (halo, nucleo) do orb de fallback; o halo é o que pulsa."""
    c = size / 2
    core_r = size * 0.315

    halo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    outer = size * 0.485
    steps = 18
    for i in range(steps):
        t = i / (steps - 1)
        r = outer - t * (outer - core_r * 1.02)
        halo = Image.alpha_composite(halo, _ring(size, r, ACCENT_RGB, int(5 + 58 * t**2.2)))

    core = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    core = Image.alpha_composite(core, _ring(size, core_r, SURFACE_RGB, 255))
    for i in range(12):
        t = i / 11
        core = Image.alpha_composite(
            core, _ring(size, core_r * (0.95 - 0.62 * t), ACCENT_RGB, int(24 + 70 * t))
        )

    rim = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(rim).ellipse(
        [c - core_r, c - core_r, c + core_r, c + core_r],
        outline=(TEXT_RGB[0], TEXT_RGB[1], TEXT_RGB[2], 165),
        width=1,
    )
    core = Image.alpha_composite(core, rim)

    seed_r = core_r * 0.22
    core = Image.alpha_composite(core, _ring(size, seed_r * 2.7, TEXT_RGB, 16))
    core = Image.alpha_composite(core, _ring(size, seed_r, TEXT_RGB, 215))
    return halo, core


def _orb_frames(size: int = ORB_SIZE, count: int = FRAME_COUNT):
    halo, core = _build_parts(size)
    frames = []
    for i in range(count):
        t = i / count
        k = 0.55 + 0.45 * (0.5 - 0.5 * math.cos(2 * math.pi * t))
        glow = halo.copy()
        glow.putalpha(glow.getchannel("A").point(lambda v: int(v * k)))
        frames.append(_flatten(Image.alpha_composite(glow, core), size))
    return frames


def build_orb_frames(master, size: int = ORB_SIZE, count: int = FRAME_COUNT):
    """Lista de ImageTk.PhotoImage a exibir (imagem do assistente ou orb)."""
    if not HAS_PIL:
        return []

    ASSET_IMAGE.parent.mkdir(parents=True, exist_ok=True)

    base = _assistant_base(size)
    if base is not None:
        return [ImageTk.PhotoImage(_flatten(base, size), master=master)]

    return [ImageTk.PhotoImage(frame, master=master) for frame in _orb_frames(size, count)]


def build_tray_image(size: int = 64):
    """Imagem quadrada para o ícone da bandeja."""
    if not HAS_PIL:
        return None
    base = _assistant_base(size)
    if base is not None:
        return base
    halo, core = _build_parts(size)
    return Image.alpha_composite(halo, core)


def icon_image(kind: str, size: int = SKILL_ICON, hover: bool = False):
    """Desenha um ícone de habilidade (placa escura + glifo). Sem arquivos externos."""
    if not HAS_PIL:
        return None

    scale = 4
    side = size * scale
    img = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle(
        [0, 0, side - 1, side - 1],
        radius=int(9 * scale),
        fill=(*SURFACE_RGB, 238),
        outline=(*_rgb(ACCENT if hover else BORDER), 255),
        width=scale,
    )

    color = _rgb(WHITE if hover else TEXT)
    stroke = max(1, int(1.4 * scale))
    offset = side / 2 - 10 * scale  # glifos desenhados numa área 20x20

    def p(x: float, y: float):
        return (offset + x * scale, offset + y * scale)

    if kind == "chat":
        draw.rounded_rectangle(
            [*p(1.5, 3), *p(18.5, 13.5)], radius=int(3 * scale), outline=color, width=stroke
        )
        draw.polygon([p(5, 13.5), p(5, 17.5), p(10, 13.5)], fill=color)
    elif kind == "focus":
        draw.ellipse([*p(2.5, 2.5), *p(17.5, 17.5)], outline=color, width=stroke)
        draw.line([p(10, 10), p(10, 5.5)], fill=color, width=stroke)
        draw.line([p(10, 10), p(14, 12.5)], fill=color, width=stroke)
    elif kind == "backup":
        draw.polygon(
            [p(10, 1.5), p(17.5, 4.5), p(16, 12), p(10, 18.5), p(4, 12), p(2.5, 4.5)],
            outline=color,
            width=stroke,
        )
        draw.line([p(6.8, 9.6), p(9.4, 12.2), p(13.6, 7.2)], fill=color, width=stroke)
    elif kind == "card":
        draw.rounded_rectangle(
            [*p(1.5, 3.5), *p(18.5, 16.5)], radius=int(2.5 * scale), outline=color, width=stroke
        )
        draw.line([p(10, 7), p(10, 13)], fill=color, width=stroke)
        draw.line([p(7, 10), p(13, 10)], fill=color, width=stroke)
    elif kind == "dev":
        draw.rounded_rectangle(
            [*p(1.5, 2.5), *p(18.5, 14)], radius=int(2 * scale), outline=color, width=stroke
        )
        draw.line([p(10, 14), p(10, 17.5)], fill=color, width=stroke)
        draw.line([p(5.5, 17.5), p(14.5, 17.5)], fill=color, width=stroke)

    return _flatten(img.resize((size, size), Image.LANCZOS), size)


def mic_icon(size: int = 18):
    """Microfone pequeno desenhado sobre o fundo do botão (SURFACE)."""
    if not HAS_PIL:
        return None
    scale = 4
    side = size * scale
    img = Image.new("RGB", (side, side), SURFACE_RGB)
    draw = ImageDraw.Draw(img)
    center = side / 2
    width = side * 0.30
    stroke = max(1, int(scale * 1.3))

    draw.rounded_rectangle(
        [center - width / 2, side * 0.10, center + width / 2, side * 0.56],
        radius=width / 2,
        fill=TEXT_RGB,
    )
    draw.arc(
        [center - side * 0.31, side * 0.28, center + side * 0.31, side * 0.74],
        start=0,
        end=180,
        fill=TEXT_RGB,
        width=stroke,
    )
    draw.line([center, side * 0.74, center, side * 0.86], fill=TEXT_RGB, width=stroke)
    draw.line(
        [center - side * 0.15, side * 0.87, center + side * 0.15, side * 0.87],
        fill=TEXT_RGB,
        width=stroke,
    )
    return img.resize((size, size), Image.LANCZOS)


def already_running() -> bool:
    """True se outra instância do Dharma já está aberta (mutex nomeado)."""
    global _mutex_handle
    if sys.platform != "win32":
        return False
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        _mutex_handle = kernel32.CreateMutexW(None, False, MUTEX_NAME)
        if not _mutex_handle:
            return False
        return kernel32.GetLastError() == 183  # ERROR_ALREADY_EXISTS
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Habilidades e dicas (tooltips)
# ---------------------------------------------------------------------------

# (chave do ícone, título da dica, explicação da dica)
SKILLS: tuple[tuple[str, str, str], ...] = (
    (
        "focus",
        "Foco (25 min)",
        "Timer de foco com mini timer acima da Dharma: pausar, continuar, "
        "resetar e descanso.\n"
        "No chat: foco 25 · foco pausar · foco continuar · foco resetar · "
        "foco parar · descanso 5",
    ),
    (
        "backup",
        "Backup do banco",
        "Gera o dump do banco pela API local do Dharma e mostra o nome do arquivo "
        "criado.\n"
        "No chat: backup",
    ),
    (
        "card",
        "Criar card",
        "Cria um card no Kanban: a descrição vai inteira e o título é gerado por "
        "uma IA gratuita.\n"
        "No chat: anota: <texto>",
    ),
    (
        "dev",
        "Modo dev",
        "Abre Freebuff, Mem Reduct, WhatsApp Web, Kanban e Agenda de uma vez, sem "
        "repetir programa já aberto.\n"
        "No chat: modo dev",
    ),
)


class Tooltip:
    """Dica curta que só aparece quando o mouse para em cima de um ícone."""

    WIDTH = 250

    def __init__(self, widget: tk.Widget, title: str, text: str) -> None:
        self.widget = widget
        self.title = title
        self.text = text
        self.win: tk.Toplevel | None = None
        self._after: str | None = None

    def schedule(self) -> None:
        self.cancel()
        try:
            self._after = self.widget.after(TOOLTIP_DELAY_MS, self.show)
        except tk.TclError:
            self._after = None

    def cancel(self) -> None:
        if self._after is not None:
            try:
                self.widget.after_cancel(self._after)
            except tk.TclError:
                pass
            self._after = None
        if self.win is not None:
            try:
                self.win.destroy()
            except tk.TclError:
                pass
            self.win = None

    def show(self) -> None:
        self._after = None
        if self.win is not None or not self.widget.winfo_exists():
            return

        win = tk.Toplevel(self.widget)
        win.overrideredirect(True)
        win.configure(bg=BORDER)
        try:
            win.attributes("-topmost", True)
        except tk.TclError:
            pass

        box = tk.Frame(win, bg=SURFACE, padx=10, pady=8)
        box.pack(padx=1, pady=1)
        tk.Label(
            box, text=self.title, bg=SURFACE, fg=WHITE, font=("Segoe UI", 9, "bold"), anchor="w"
        ).pack(fill="x")
        tk.Label(
            box,
            text=self.text,
            bg=SURFACE,
            fg=TEXT_DIM,
            font=("Segoe UI", 8),
            justify="left",
            anchor="w",
            wraplength=self.WIDTH,
        ).pack(fill="x", pady=(3, 0))

        win.update_idletasks()
        width, height = win.winfo_reqwidth(), win.winfo_reqheight()
        x = self.widget.winfo_rootx() + (self.widget.winfo_width() - width) // 2
        y = self.widget.winfo_rooty() - height - 6
        if y < 8:  # sem espaço acima: aparece embaixo do ícone
            y = self.widget.winfo_rooty() + self.widget.winfo_height() + 6
        x = max(8, min(x, win.winfo_screenwidth() - width - 8))
        win.geometry(f"+{x}+{y}")
        self.win = win


# ---------------------------------------------------------------------------
# Ícone de chat ao lado da Dharma
# ---------------------------------------------------------------------------


class ChatButton:
    """Ícone flutuante colado à esquerda da Dharma; um clique abre o chat."""

    def __init__(self, app: "DharmaApp") -> None:
        self.app = app
        self.visible = app._visible
        self.win = tk.Toplevel(app.root)
        self.win.overrideredirect(True)
        self.win.configure(bg=KEY_COLOR)
        try:
            self.win.attributes("-topmost", True)
        except tk.TclError:
            pass
        try:
            self.win.wm_attributes("-transparentcolor", KEY_COLOR)
        except tk.TclError:
            pass

        frame = tk.Frame(self.win, bg=KEY_COLOR, padx=5, pady=5)
        frame.pack()

        normal = self._image(hover=False)
        hovered = self._image(hover=True)
        if normal is None:
            label = tk.Label(
                frame, text="C", bg=KEY_COLOR, fg=TEXT, font=("Segoe UI", 10, "bold"), cursor="hand2"
            )
        else:
            label = tk.Label(frame, image=normal, bg=KEY_COLOR, bd=0, cursor="hand2")
            label.image = normal  # type: ignore[attr-defined]
            label.hover_image = hovered  # type: ignore[attr-defined]
            label.normal_image = normal  # type: ignore[attr-defined]
        label.pack()
        label.bind("<Button-1>", lambda _e: self.app.open_chat())
        if normal is not None:
            label.bind("<Enter>", lambda _e: label.configure(image=label.hover_image))
            label.bind("<Leave>", lambda _e: label.configure(image=label.normal_image))

        if self.visible:
            self.place()
        else:
            self.win.withdraw()

    def _image(self, hover: bool):
        image = icon_image("chat", SKILL_ICON, hover)
        if image is None:
            return None
        try:
            return ImageTk.PhotoImage(image, master=self.win)
        except Exception:
            return None

    def place(self) -> None:
        self.win.update_idletasks()
        width, height = self.win.winfo_reqwidth(), self.win.winfo_reqheight()
        x = self.app.root.winfo_x() - width + 2
        y = self.app.root.winfo_y() + (ORB_SIZE - height) // 2
        self.win.geometry(f"+{max(0, x)}+{max(0, y)}")

    def set_visible(self, visible: bool) -> None:
        self.visible = visible
        if visible:
            self.win.deiconify()
            self.place()
            self.win.lift()
        else:
            self.win.withdraw()


# ---------------------------------------------------------------------------
# Mini timer do foco (acima da Dharma)
# ---------------------------------------------------------------------------


class FocusBadge:
    """Timer pequeno flutuando acima da Dharma; vive e some junto com ela."""

    def __init__(self, app: "DharmaApp") -> None:
        self.app = app
        self.visible = False
        self.win = tk.Toplevel(app.root)
        self.win.overrideredirect(True)
        self.win.configure(bg=KEY_COLOR)
        try:
            self.win.attributes("-topmost", True)
        except tk.TclError:
            pass
        try:
            self.win.wm_attributes("-transparentcolor", KEY_COLOR)
        except tk.TclError:
            pass

        plate = tk.Frame(self.win, bg=BORDER)
        plate.pack(padx=4, pady=4)
        body = tk.Frame(plate, bg=SURFACE, padx=12, pady=5)
        body.pack(padx=1, pady=1)

        head = tk.Frame(body, bg=SURFACE)
        head.pack(fill="x")
        self.caption = tk.Label(
            head, text="FOCO", bg=SURFACE, fg=ACCENT, font=("Segoe UI", 7, "bold")
        )
        self.caption.pack(side="left")
        # X de fechar: encerra o timer e some com o mini timer
        self.close_btn = self._small_button(head, "✕", self.app.focus_stop)
        self.close_btn.pack(side="right", padx=(8, 0))
        self.clock = tk.Label(
            body, text="25:00", bg=SURFACE, fg=WHITE, font=("Segoe UI", 13, "bold")
        )
        self.clock.pack()

        footer = tk.Frame(body, bg=SURFACE)
        footer.pack(pady=(2, 0))
        self.pause_btn = self._small_button(footer, "pausar", self.app.toggle_pause)
        self.pause_btn.pack(side="left")
        self._small_button(footer, "resetar", self.app.focus_reset).pack(side="left")
        self._small_button(footer, "descanso", self.app.start_break).pack(side="left")

        self.mode = "foco"
        self.paused = False
        self.win.withdraw()

    @staticmethod
    def _small_button(parent: tk.Frame, text: str, command) -> tk.Label:
        label = tk.Label(
            parent,
            text=text,
            bg=SURFACE,
            fg=TEXT_DIM,
            font=("Segoe UI", 7),
            cursor="hand2",
            padx=4,
            pady=1,
        )
        label.bind("<Button-1>", lambda _e: command())
        label.bind("<Enter>", lambda _e: label.configure(fg=WHITE))
        label.bind("<Leave>", lambda _e: label.configure(fg=TEXT_DIM))
        return label

    def start(self, minutes: int, mode: str = "foco") -> None:
        self.mode = mode
        self.paused = False
        rest = mode == "descanso"
        self.caption.configure(
            text=f"{'DESCANSO' if rest else 'FOCO'} · {minutes} MIN",
            fg=GREEN if rest else ACCENT,
        )
        self.clock.configure(text=f"{minutes:02d}:00", fg=WHITE)
        self.pause_btn.configure(text="pausar")
        self.set_visible(self.app._visible)

    def update(self, minutes: int, seconds: int) -> None:
        self.clock.configure(text=f"{minutes:02d}:{seconds:02d}")

    def set_paused(self, paused: bool) -> None:
        self.paused = paused
        self.pause_btn.configure(text="continuar" if paused else "pausar")
        self.clock.configure(fg=TEXT_DIM if paused else WHITE)
        self.place()

    def place(self) -> None:
        self.win.update_idletasks()
        width, height = self.win.winfo_reqwidth(), self.win.winfo_reqheight()
        x = self.app.root.winfo_x() + (ORB_SIZE - width) // 2
        y = max(4, self.app.root.winfo_y() - height + 8)
        self.win.geometry(f"+{max(0, x)}+{y}")

    def set_visible(self, visible: bool) -> None:
        self.visible = visible
        if visible:
            self.win.deiconify()
            self.place()
            self.win.lift()
        else:
            self.win.withdraw()


# ---------------------------------------------------------------------------
# Janela de chat
# ---------------------------------------------------------------------------


class ChatWindow:
    """Chat com IA gratuita, voz e comandos fixos do skills.py."""

    NOTE_PREFIX = {"ok": "• ", "skip": "• ", "error": "! ", "info": "• "}

    def __init__(self, app: "DharmaApp") -> None:
        self.app = app
        self._press: tuple[int, int, int, int] | None = None
        self._drag = False
        self.history: list[dict] = []
        self.voice_on = False
        self._card_pending = False
        self._listening = False
        self._voice_cancel: threading.Event | None = None
        settings = load_settings()
        self.voice_on = bool(settings.get("voice_on", True))  # voz ligada por padrão
        voice.set_voice(settings.get("voice"))
        self._voice_var = tk.StringVar(master=None, value=voice.current_voice() or voice.DEFAULT_VOICE)
        self._voice_menu_widget: tk.Menu | None = None

        self.win = tk.Toplevel(app.root)
        self.win.title("Dharma")
        self.win.overrideredirect(True)
        self.win.configure(bg=BORDER)
        try:
            self.win.attributes("-topmost", True)
        except tk.TclError:
            pass

        body = tk.Frame(self.win, bg=BG)
        body.pack(fill="both", expand=True, padx=1, pady=1)

        self._build_header(body)
        self._build_skills(body)
        # barra de digitação e status ancoradas no fundo; o histórico fica com o resto
        self._build_input(body)
        self._build_status(body)
        self._build_messages(body)

        self._place()
        self.win.bind("<Escape>", lambda _e: self.close())
        self.win.focus_force()
        self.input.focus_force()

        self._add_dharma(
            "Oi, eu sou a Dharma. Posso conversar (modelos gratuitos, sem treino) "
            "e executar os comandos fixos: modo dev, foco, backup e anota: <texto>. "
            "Peça 'ajuda' para ver a lista."
        )

    # -- construção -------------------------------------------------------

    def _build_header(self, parent: tk.Frame) -> None:
        header = tk.Frame(parent, bg=SURFACE, height=62)
        header.pack(fill="x")
        header.pack_propagate(False)

        # direita primeiro: esses três nunca podem ser espremidos pelo título
        close = tk.Label(
            header, text="✕", bg=SURFACE, fg=TEXT_DIM, font=("Segoe UI", 11), cursor="hand2"
        )
        close.pack(side="right", padx=(6, 14))
        close.bind("<Button-1>", lambda _e: self.close())
        close.bind("<Enter>", lambda _e: close.configure(fg=WHITE))
        close.bind("<Leave>", lambda _e: close.configure(fg=TEXT_DIM))

        self.voice_button = tk.Label(
            header,
            text="voz: on" if self.voice_on else "voz: off",
            bg=SURFACE,
            fg=ACCENT if self.voice_on else TEXT_DIM,
            font=("Segoe UI", 8, "bold"),
            cursor="hand2",
        )
        self.voice_button.pack(side="right", padx=6)
        self.voice_button.bind("<Button-1>", lambda _e: self.toggle_voice())

        self.voice_pick = tk.Label(
            header,
            text="▾",
            bg=SURFACE,
            fg=TEXT_DIM,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
            padx=5,
        )
        self.voice_pick.pack(side="right")
        self.voice_pick.bind("<Button-1>", self._voice_menu)
        self.voice_pick.bind("<Enter>", lambda _e: self.voice_pick.configure(fg=WHITE))
        self.voice_pick.bind("<Leave>", lambda _e: self.voice_pick.configure(fg=TEXT_DIM))

        titles = tk.Frame(header, bg=SURFACE)
        titles.pack(side="left", padx=16)
        tk.Label(
            titles, text="Dharma", bg=SURFACE, fg=WHITE, font=("Segoe UI", 12, "bold")
        ).pack(anchor="w")
        tk.Label(
            titles,
            text="texto e voz · modelos gratuitos",
            bg=SURFACE,
            fg=TEXT_DIM,
            font=("Segoe UI", 8),
        ).pack(anchor="w")

        for widget in (header, titles):
            widget.bind("<ButtonPress-1>", self._start_drag)
            widget.bind("<B1-Motion>", self._on_drag)

    def _build_skills(self, parent: tk.Frame) -> None:
        """Faixa de ícones das habilidades, cada um com a sua dica."""
        bar = tk.Frame(parent, bg=SURFACE)
        bar.pack(fill="x")
        tk.Frame(bar, bg=BORDER, height=1).pack(fill="x")

        row = tk.Frame(bar, bg=SURFACE)
        row.pack(fill="x", pady=6)
        tk.Label(
            row, text="HABILIDADES", bg=SURFACE, fg=TEXT_DIM, font=("Segoe UI", 7, "bold")
        ).pack(side="left", padx=(16, 10))

        self.tooltips: list[Tooltip] = []
        for key, title, hint in SKILLS:
            normal = self._icon(key, hover=False)
            hovered = self._icon(key, hover=True)
            if normal is None:
                label = tk.Label(
                    row, text=key[:1].upper(), bg=SURFACE, fg=TEXT,
                    font=("Segoe UI", 9, "bold"), padx=10, cursor="hand2",
                )
            else:
                label = tk.Label(row, image=normal, bg=SURFACE, bd=0, cursor="hand2")
                label.image = normal  # type: ignore[attr-defined]
                label.hover_image = hovered  # type: ignore[attr-defined]
                label.normal_image = normal  # type: ignore[attr-defined]
            label.pack(side="left", padx=3)

            tip = Tooltip(label, title, hint)
            self.tooltips.append(tip)
            label.bind("<Button-1>", lambda _e, k=key, t=tip: self._skill_press(k, t))
            label.bind("<Enter>", lambda _e, lb=label, t=tip: self._skill_hover(lb, t, True))
            label.bind("<Leave>", lambda _e, lb=label, t=tip: self._skill_hover(lb, t, False))

    def _icon(self, kind: str, hover: bool):
        image = icon_image(kind, SKILL_ICON, hover)
        if image is None:
            return None
        try:
            return ImageTk.PhotoImage(image, master=self.win)
        except Exception:
            return None

    def _skill_press(self, key: str, tip: Tooltip) -> None:
        tip.cancel()
        self._skill_click(key)

    @staticmethod
    def _skill_hover(label: tk.Label, tip: Tooltip, on: bool) -> None:
        if on:
            tip.schedule()
        else:
            tip.cancel()
        image = getattr(label, "hover_image" if on else "normal_image", None)
        if image is not None:
            label.configure(image=image)

    def _skill_click(self, key: str) -> None:
        if key == "focus":
            self.app.focus_start(25)
        elif key == "backup":
            self.run_backup()
        elif key == "card":
            self.prompt_card()
        elif key == "dev":
            self._add_user("modo dev")
            self.run_dev_mode()

    def _build_messages(self, parent: tk.Frame) -> None:
        wrap = tk.Frame(parent, bg=BG)
        wrap.pack(fill="both", expand=True)

        self.text = tk.Text(
            wrap,
            height=10,
            bg=BG,
            fg=TEXT,
            bd=0,
            highlightthickness=0,
            wrap="word",
            font=("Segoe UI", 10),
            padx=16,
            pady=14,
            spacing1=2,
            spacing3=12,
            cursor="arrow",
        )
        self.text.pack(fill="both", expand=True)
        self.text.tag_configure("name_dharma", foreground=ACCENT, font=("Segoe UI", 8, "bold"))
        self.text.tag_configure("name_user", foreground=TEXT_DIM, font=("Segoe UI", 8, "bold"))
        self.text.tag_configure("dharma", foreground=TEXT, justify="left", lmargin1=0, lmargin2=0)
        self.text.tag_configure("user", foreground=WHITE, justify="right", lmargin1=0, lmargin2=0)
        self.text.tag_configure("note_ok", foreground=GREEN, justify="left", spacing3=4)
        self.text.tag_configure("note_skip", foreground=TEXT_DIM, justify="left", spacing3=4)
        self.text.tag_configure("note_error", foreground=RED, justify="left", spacing3=4)
        self.text.tag_configure("note_info", foreground=TEXT_DIM, justify="left", spacing3=4)
        self.text.configure(state="disabled")

    def _build_status(self, parent: tk.Frame) -> None:
        self.status_var = tk.StringVar(value="")
        self.status = tk.Label(
            parent,
            textvariable=self.status_var,
            bg=BG,
            fg=TEXT_DIM,
            font=("Segoe UI", 8),
            anchor="w",
            padx=16,
        )
        self.status.pack(side="bottom", fill="x", pady=(0, 4))

    def _build_input(self, parent: tk.Frame) -> None:
        """Área de texto padrão (3 linhas) com botões de microfone e enviar."""
        bar = tk.Frame(parent, bg=SURFACE)
        bar.pack(side="bottom", fill="x")

        box = tk.Frame(bar, bg=BORDER)
        box.pack(fill="x", padx=12, pady=(10, 6))
        self.input = tk.Text(
            box,
            height=3,
            bg=SURFACE,
            fg=TEXT,
            insertbackground=WHITE,
            bd=0,
            highlightthickness=0,
            wrap="word",
            font=("Segoe UI", 10),
            padx=8,
            pady=6,
            undo=True,
        )
        self.input.pack(fill="x", padx=1, pady=1)
        self.input.bind("<Return>", self._on_return)

        row = tk.Frame(bar, bg=SURFACE)
        row.pack(fill="x", padx=12, pady=(0, 10))

        mic_photo = None
        mic_image = mic_icon(18)
        if mic_image is not None:
            try:
                mic_photo = ImageTk.PhotoImage(mic_image, master=self.win)
            except Exception:
                mic_photo = None
        self.mic_button = tk.Button(
            row,
            text=" Falar",
            image=mic_photo,
            compound="left" if mic_photo is not None else "none",
            bg=SURFACE,
            fg=TEXT,
            activebackground=BORDER,
            activeforeground=WHITE,
            bd=0,
            highlightthickness=0,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
            padx=8,
            pady=3,
            command=self.listen_once,
        )
        if mic_photo is not None:
            self.mic_button.image = mic_photo  # type: ignore[attr-defined]
        self.mic_button.pack(side="left")

        self.send_button = tk.Button(
            row,
            text="Enviar",
            bg=ACCENT,
            fg=WHITE,
            activebackground="#9E4436",
            activeforeground=WHITE,
            bd=0,
            highlightthickness=0,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
            padx=14,
            pady=4,
            command=self._send,
        )
        self.send_button.pack(side="right")

    def _on_return(self, event: tk.Event):
        if event.state & 0x0001:  # Shift+Enter: quebra de linha normal
            return None
        self._send()
        return "break"

    def _get_input(self) -> str:
        return self.input.get("1.0", "end-1c").strip()

    def _set_input(self, text: str) -> None:
        self.input.delete("1.0", "end")
        self.input.insert("1.0", text)
        self.input.mark_set("insert", "end-1c")
        self.input.focus_force()

    def _clear_input(self) -> None:
        self.input.delete("1.0", "end")

    # -- posicionamento ---------------------------------------------------

    def _place(self) -> None:
        self.win.update_idletasks()
        sw = self.win.winfo_screenwidth()
        sh = self.win.winfo_screenheight()
        y = self.app.root.winfo_y()
        button = self.app.chat_button
        left = button.win.winfo_x() if button and button.visible else self.app.root.winfo_x()
        x = left - CHAT_W - 12
        if x < 20:
            x = sw - CHAT_W - 40
        top = max(20, min(y + ORB_SIZE - CHAT_H, sh - CHAT_H - 60))
        self.win.geometry(f"{CHAT_W}x{CHAT_H}+{x}+{top}")

    def _start_drag(self, event: tk.Event) -> None:
        self._press = (event.x_root, event.y_root, self.win.winfo_x(), self.win.winfo_y())
        self._drag = False

    def _on_drag(self, event: tk.Event) -> None:
        if not self._press:
            return
        dx = event.x_root - self._press[0]
        dy = event.y_root - self._press[1]
        if not self._drag and abs(dx) < 4 and abs(dy) < 4:
            return
        self._drag = True
        self.win.geometry(f"+{self._press[2] + dx}+{self._press[3] + dy}")

    # -- mensagens --------------------------------------------------------

    def _set_status(self, text: str) -> None:
        self.status_var.set(text)

    def _reporter(self):
        """Função de relato chamável de threads (volta para a thread do Tk)."""
        return lambda text, kind="info": self.app.post(lambda t=text, k=kind: self._add_note(t, k))

    def _append(self, name: str, text: str, tag: str) -> None:
        self.text.configure(state="normal")
        self.text.insert("end", f"{name}\n", f"name_{tag}")
        self.text.insert("end", f"{text}\n", tag)
        self.text.configure(state="disabled")
        self.text.see("end")

    def _add_dharma(self, text: str) -> None:
        self._append("DHARMA", text, "dharma")

    def _add_user(self, text: str) -> None:
        self._append("VOCÊ", text, "user")

    def _add_note(self, text: str, kind: str = "info") -> None:
        kind = kind if kind in self.NOTE_PREFIX else "info"
        self.text.configure(state="normal")
        self.text.insert("end", f"{self.NOTE_PREFIX[kind]}{text}\n", f"note_{kind}")
        self.text.configure(state="disabled")
        self.text.see("end")

    # -- envio ------------------------------------------------------------

    def _send(self, _event=None):
        if self._listening:  # enviar durante a gravação para o microfone
            self.cancel_listen()
        message = self._get_input()
        self._card_pending = False
        if not message:
            return "break"

        self._clear_input()
        self._add_user(message)

        command = skills.match_command(message)
        if command == "help":
            self._add_dharma(skills.HELP_TEXT)
        elif command == "dev":
            self.run_dev_mode()
        elif command == "focus":
            action = skills.parse_focus(message)
            # o timer vive no app: fechar o chat não cancela o foco
            self.app.focus_command(action, skills.parse_break_minutes(message))
        elif command == "risk":
            self.run_risk(message)
        elif command == "open":
            self.run_open(message)
        elif command == "backup":
            self.run_backup()
        elif command == "card":
            self.run_card(message)
        else:
            self.ask_llm(message)
        return "break"

    # -- conversa com IA --------------------------------------------------

    def ask_llm(self, message: str) -> None:
        self._set_status("Dharma está pensando...")
        self.history.append({"role": "user", "content": message})

        messages = [{"role": "system", "content": llm.SYSTEM_PROMPT}] + self.history[-12:]

        def work() -> None:
            try:
                answer, model = llm.chat(messages)
            except Exception as exc:
                report_error("falha ao conversar com a IA")
                message = str(exc)  # o lambda roda depois: `exc` já não existe lá
                self.app.post(lambda: self._answer_failed(message))
                return
            self.app.post(lambda: self._answer(answer, model))

        threading.Thread(target=work, daemon=True).start()

    def _answer(self, answer: str, model: str) -> None:
        self._set_status("")
        self.history.append({"role": "assistant", "content": answer})
        self.history = self.history[-12:]
        self._add_dharma(answer)
        self._add_note(f"modelo: {model} (gratuito, sem treino)", "skip")
        self.speak(answer)

    def _answer_failed(self, message: str) -> None:
        self._set_status("")
        self._add_note(f"Não consegui responder: {message}", "error")

    # -- voz --------------------------------------------------------------

    def toggle_voice(self) -> None:
        self.voice_on = not self.voice_on
        self.voice_button.configure(
            text="voz: on" if self.voice_on else "voz: off",
            fg=ACCENT if self.voice_on else TEXT_DIM,
        )
        self._save_settings()
        if self.voice_on:
            voice.speak("Voz ativada.")
        else:
            voice.stop_speaking()

    def _save_settings(self) -> None:
        save_settings({"voice": voice.current_voice() or "", "voice_on": self.voice_on})

    def _voice_menu(self, event=None) -> None:
        """Menu do ▾: vozes neurais do Edge + vozes do Windows."""
        choices = voice.voice_choices()
        menu = tk.Menu(
            self.win,
            tearoff=0,
            bg=SURFACE,
            fg=TEXT,
            bd=0,
            activebackground=ACCENT,
            activeforeground=WHITE,
        )
        for label, value in choices:
            menu.add_radiobutton(
                label=label,
                value=value,
                variable=self._voice_var,
                command=lambda v=value, lbl=label: self.choose_voice(v, lbl),
            )
        if event is not None:
            try:
                menu.tk_popup(event.x_root, event.y_root)
            finally:
                menu.grab_release()
        self._voice_menu_widget = menu  # evita o menu sumir por ser coletado

    def choose_voice(self, name: str | None, label: str | None = None) -> None:
        voice.set_voice(name)
        self._save_settings()
        self._add_note(f"Voz: {label or name or 'padrão'}", "info")
        voice.stop_speaking()
        voice.speak("Oi, eu sou a Dharma.")

    def speak(self, text: str) -> None:
        if self.voice_on:
            voice.speak(text)

    def listen_once(self) -> None:
        if self._listening:  # segundo clique no botão "Parar" cancela a gravação
            self.cancel_listen()
            return
        ok, reason = voice.available()
        if not ok:
            self._add_note(f"Voz de entrada indisponível: {reason}", "error")
            return

        cancel = threading.Event()
        self._voice_cancel = cancel
        self._listening = True
        self.mic_button.configure(text=" Parar", fg=ACCENT)
        self._set_status("gravando... fale agora (para sozinha no silêncio)")

        def work() -> None:
            try:
                text = voice.listen(cancel=cancel)
            except Exception as exc:
                # VoiceError é falha esperada (microfone baixo, cancelamento): já vira aviso
                if not isinstance(exc, voice.VoiceError):
                    report_error("falha na captação de voz")
                message = str(exc)  # o lambda roda depois: `exc` já não existe lá
                self.app.post(lambda: self._voice_failed(message))
                return
            self.app.post(lambda: self._voice_done(text))

        threading.Thread(target=work, daemon=True).start()

    def cancel_listen(self) -> None:
        """Pede para a gravação parar agora (o botão vira "Parar" enquanto grava)."""
        if self._voice_cancel is not None:
            self._voice_cancel.set()
        try:
            self._set_status("parando a gravação...")
        except tk.TclError:
            pass

    def _voice_stopped(self) -> None:
        self._listening = False
        self._voice_cancel = None
        try:
            self.mic_button.configure(text=" Falar", fg=TEXT)
            self._set_status("")
        except tk.TclError:
            pass  # o chat foi fechado enquanto o áudio era processado

    def _voice_failed(self, message: str) -> None:
        if self.app.chat is not self:
            return
        self._voice_stopped()
        self._add_note(message, "error")

    def _voice_done(self, text: str) -> None:
        if self.app.chat is not self:
            return
        self._voice_stopped()
        if not text:
            self._add_note("Não entendi nada — tente falar mais perto do microfone.", "skip")
            return
        if self._card_pending and "anota" not in text.lower():
            text = f"anota: {text}"  # ditado durante a criação de card vira o comando
        self._set_input(text)
        self._send()

    # -- habilidades ------------------------------------------------------

    def run_dev_mode(self) -> None:
        self._add_note("Preparando o modo dev...", "info")
        self._set_status("modo dev em andamento...")

        def work() -> None:
            opened, skipped, failed = skills.run_dev_mode(self._reporter())
            parts = [f"{opened} aberto(s)"]
            if skipped:
                parts.append(f"{skipped} já estava(m) aberto(s)")
            if failed:
                parts.append(f"{failed} falha(s)")
            summary = "Modo dev: " + ", ".join(parts) + "."
            self.app.post(lambda: self._finish(summary))

        threading.Thread(target=work, daemon=True).start()

    def run_risk(self, message: str) -> None:
        """"risco: ..." analisa o pedido antes de aceitar prazo."""
        texto = skills.risk_text(message)
        if not texto:
            self._add_note(
                "Manda o texto junto: `risco: <pedido do sócio ou do lead>`.", "skip"
            )
            return
        self._set_status("analisando o pedido...")

        def work() -> None:
            try:
                answer, model = llm.analyze_risk(texto)
            except Exception as exc:
                report_error("falha ao analisar o pedido")
                detail = str(exc)
                self.app.post(lambda: self._answer_failed(detail))
                return
            self.app.post(lambda: self._answer(answer, model))

        threading.Thread(target=work, daemon=True).start()

    def run_open(self, message: str) -> None:
        """Abre um programa isolado ("abre opencode"), sem o modo dev inteiro."""
        key = skills.parse_open(message)
        if key is None:
            self._add_note("Não reconheci qual programa abrir.", "skip")
            return
        self._set_status("abrindo...")

        def work() -> None:
            skills.open_program(key, self._reporter())
            self.app.post(lambda: self._set_status(""))

        threading.Thread(target=work, daemon=True).start()

    def run_backup(self) -> None:
        self._set_status("backup em andamento...")

        def work() -> None:
            filename = skills.create_backup(self._reporter())
            summary = (
                f"Backup concluído ({filename})." if filename else "Backup não foi concluído."
            )
            self.app.post(lambda: self._finish(summary))

        threading.Thread(target=work, daemon=True).start()

    def run_card(self, message: str) -> None:
        description = skills.card_description(message)
        if not description:
            self._add_note("Escreva a descrição: 'anota: <texto>'.", "info")
            return

        self._set_status("criando o card...")

        def work() -> None:
            card = skills.create_card(description, self._reporter())
            summary = "Card criado." if card else "O card não foi criado."
            self.app.post(lambda: self._finish(summary))

        threading.Thread(target=work, daemon=True).start()

    def _finish(self, summary: str) -> None:
        self._set_status("")
        self._add_dharma(summary)

    def prompt_card(self) -> None:
        """Prepara o chat para criar um card: campo aberto, focado e com 'anota: '."""
        self._card_pending = True
        self.win.deiconify()
        self.win.lift()
        self.win.focus_force()
        self._add_note(
            "Escreva a descrição do card e envie (Enter), ou clique em Falar para ditar "
            "— o título vem da IA.",
            "info",
        )
        self._set_input("anota: ")
        self.win.after(30, self.input.focus_force)  # reforço quando o Windows demora a ativar

    # -- ciclo de vida ----------------------------------------------------

    def close(self) -> None:
        if self._listening:
            self.cancel_listen()
        for tip in getattr(self, "tooltips", []):
            tip.cancel()
        self.app.chat = None
        self.win.destroy()


# ---------------------------------------------------------------------------
# Aplicativo (assistente flutuante + chat + bandeja)
# ---------------------------------------------------------------------------


class DharmaApp:
    def __init__(self) -> None:
        self._enable_dpi_awareness()
        self.chat: ChatWindow | None = None
        self.chat_button: ChatButton | None = None
        self.badge: FocusBadge | None = None
        self.frames: list = []
        self._frame = 0
        self._press: tuple[int, int, int, int] | None = None
        self._drag = False
        self._hide_after: str | None = None
        self._double = False
        self._visible = True
        self._alive = True
        self._timer_mode: str | None = None  # "foco" ou "descanso"
        self._timer_minutes = 0
        self._timer_total = 0.0
        self._timer_left = 0.0
        self._timer_paused = False
        self._timer_deadline: float | None = None
        self._timer_job: str | None = None
        self._tray = None
        self._actions: "queue.Queue[object]" = queue.Queue()

        self.root = tk.Tk()
        self.root.title("Dharma")
        self.root.overrideredirect(True)
        # sem console (pythonw) um erro em callback não pode fechar o app
        self.root.report_callback_exception = self._report_callback_exception
        try:
            self.root.attributes("-topmost", True)
        except tk.TclError:
            pass

        self.canvas_bg = KEY_COLOR
        self.root.configure(bg=self.canvas_bg)
        try:
            self.root.wm_attributes("-transparentcolor", KEY_COLOR)
        except tk.TclError:
            # fora do Windows (ou Tk sem suporte): janela escura sólida
            self.canvas_bg = BG
            self.root.configure(bg=BG)
            try:
                self.root.attributes("-alpha", 0.97)
            except tk.TclError:
                pass

        self.canvas = tk.Canvas(
            self.root,
            width=ORB_SIZE,
            height=ORB_SIZE,
            bg=self.canvas_bg,
            highlightthickness=0,
            cursor="hand2",
        )
        self.canvas.pack()

        self.frames = build_orb_frames(self.root)
        if self.frames:
            self._image_id = self.canvas.create_image(
                ORB_SIZE // 2, ORB_SIZE // 2, image=self.frames[0]
            )
        else:
            self._image_id = self.canvas.create_oval(
                30, 30, ORB_SIZE - 30, ORB_SIZE - 30, fill=SURFACE, outline=ACCENT, width=2
            )

        self._place_orb()

        self.canvas.bind("<ButtonPress-1>", self._on_press)
        self.canvas.bind("<B1-Motion>", self._on_motion)
        self.canvas.bind("<ButtonRelease-1>", self._on_release)
        self.canvas.bind("<Double-Button-1>", self._on_double)
        self.canvas.bind("<Button-3>", self._show_menu)

        self.menu = tk.Menu(self.root, tearoff=0, bg=SURFACE, fg=TEXT, bd=0, activebackground=ACCENT)
        self.menu.add_command(label="Abrir chat", command=self.open_chat)
        self.menu.add_command(label="Modo dev", command=self.start_dev_mode)
        self.menu.add_command(label="Foco (25 min)", command=self.start_focus)
        self.menu.add_command(label="Backup", command=self.start_backup)
        self.menu.add_command(label="Ocultar (fica na bandeja)", command=lambda: self.set_visible(False))
        self.menu.add_separator()
        self.menu.add_command(label="Sair", command=self.quit)

        self.hotkey = HotkeyListener(
            on_trigger=lambda: self._actions.put(self.toggle_visible),
            on_error=lambda: self._actions.put(self._warn_hotkey),
        )

        if len(self.frames) > 1:
            self.root.after(FRAME_MS, self._tick)

        self.root.after(80, self._drain_actions)
        self.root.after(120, self._build_chat_button)
        self.root.after(140, self._build_badge)

    # -- utilidades -------------------------------------------------------

    def _report_callback_exception(self, exc_type, value, tb) -> None:
        """Callback com erro vira log + aviso no chat, em vez de derrubar a Dharma."""
        self._error_note(report_error("erro em callback do Tk", (exc_type, value, tb)))

    def _error_note(self, summary: str) -> None:
        if not self.chat:
            return
        try:
            self.chat._add_note(f"erro interno: {summary}", "error")
        except tk.TclError:
            pass

    @staticmethod
    def _enable_dpi_awareness() -> None:
        try:
            import ctypes

            ctypes.windll.shcore.SetProcessDpiAwareness(1)  # type: ignore[attr-defined]
        except Exception:
            pass

    def _place_orb(self) -> None:
        self.root.update_idletasks()
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        x = sw - ORB_SIZE - 40
        y = sh - ORB_SIZE - 90
        self.root.geometry(f"{ORB_SIZE}x{ORB_SIZE}+{max(0, x)}+{max(0, y)}")

    def _build_chat_button(self) -> None:
        try:
            self.chat_button = ChatButton(self)
        except tk.TclError:
            self.chat_button = None

    def _build_badge(self) -> None:
        try:
            self.badge = FocusBadge(self)
        except tk.TclError:
            self.badge = None

    def _tick(self) -> None:
        self._frame = (self._frame + 1) % len(self.frames)
        self.canvas.itemconfigure(self._image_id, image=self.frames[self._frame])
        self.root.after(FRAME_MS, self._tick)

    # -- interação com o assistente ---------------------------------------

    def _on_press(self, event: tk.Event) -> None:
        self._press = (event.x_root, event.y_root, self.root.winfo_x(), self.root.winfo_y())
        self._drag = False

    def _on_motion(self, event: tk.Event) -> None:
        if not self._press:
            return
        dx = event.x_root - self._press[0]
        dy = event.y_root - self._press[1]
        if not self._drag and abs(dx) < 4 and abs(dy) < 4:
            return
        self._drag = True
        self.root.geometry(f"+{self._press[2] + dx}+{self._press[3] + dy}")
        if self.chat_button:
            self.chat_button.place()
        if self.badge:
            self.badge.place()
        if self.chat:
            self.chat._place()

    def _on_release(self, _event: tk.Event) -> None:
        if self._double:  # segundo clique do duplo: o chat já abriu
            self._double = False
            self._press = None
            self._drag = False
            return
        if not self._drag:
            # clique simples esconde; espera um pouco para não atropelar o duplo
            self._hide_after = self.root.after(260, self._hide_now)
        self._press = None
        self._drag = False

    def _on_double(self, _event: tk.Event) -> None:
        """Duplo clique na imagem abre o chat (e cancela o esconder do 1º clique)."""
        self._double = True
        if self._hide_after is not None:
            try:
                self.root.after_cancel(self._hide_after)
            except tk.TclError:
                pass
            self._hide_after = None
        self.open_chat()

    def _hide_now(self) -> None:
        self._hide_after = None
        self.set_visible(False)

    def _show_menu(self, event: tk.Event) -> None:
        try:
            self.menu.tk_popup(event.x_root, event.y_root)
        finally:
            self.menu.grab_release()

    def open_chat(self) -> None:
        if not self._visible:
            self.set_visible(True)
        if self.chat:
            self.chat.win.lift()
            self.chat.win.focus_force()
            return
        self.chat = ChatWindow(self)

    def start_dev_mode(self) -> None:
        self.open_chat()
        if self.chat:
            self.chat._add_user("modo dev")
            self.chat.run_dev_mode()

    def start_focus(self) -> None:
        """Ação do menu/bandeja: abre o chat e começa 25 minutos de foco."""
        self.open_chat()
        if self.chat:
            self.chat._add_user("foco 25")
        self.focus_start(25)

    # -- timer de foco (vive no app, sobrevive ao fechamento do chat) -------

    BREAK_MINUTES = 5

    def _timer_active(self) -> bool:
        return self._timer_mode is not None

    def _timer_name(self) -> str:
        return "Descanso" if self._timer_mode == "descanso" else "Foco"

    def _cancel_timer_job(self) -> None:
        if self._timer_job is not None:
            try:
                self.root.after_cancel(self._timer_job)
            except tk.TclError:
                pass
            self._timer_job = None

    def start_break(self) -> None:
        """Ação do badge: começa um descanso curto."""
        self.focus_start(self.BREAK_MINUTES, mode="descanso")

    def focus_command(self, action, break_minutes: int = 5) -> None:
        """Executa o que o chat pediu (minutos, stop, pause, resume, reset, break)."""
        if action == "stop":
            self.focus_stop()
        elif action == "pause":
            self.focus_pause()
        elif action == "resume":
            self.focus_resume()
        elif action == "reset":
            self.focus_reset()
        elif action == "break":
            self.focus_start(break_minutes, mode="descanso")
        elif isinstance(action, int):
            self.focus_start(action, mode="foco")

    def focus_start(self, minutes: int = 25, mode: str = "foco") -> None:
        self._cancel_timer_job()
        self._timer_mode = mode
        self._timer_minutes = minutes
        self._timer_total = float(minutes * 60)
        self._timer_left = self._timer_total
        self._timer_paused = False
        self._timer_deadline = time.monotonic() + self._timer_left
        if self.chat:
            self.chat._add_note(
                f"{self._timer_name()} de {minutes} min começou. Aviso quando acabar.", "ok"
            )
        if self.badge:
            self.badge.start(minutes, mode)
        self._timer_tick()

    def focus_pause(self) -> None:
        if not self._timer_active():
            if self.chat:
                self.chat._add_note("Nenhum timer em andamento.", "skip")
            return
        if self._timer_paused:
            return
        assert self._timer_deadline is not None
        self._timer_left = max(0.0, self._timer_deadline - time.monotonic())
        self._timer_deadline = None
        self._timer_paused = True
        self._cancel_timer_job()
        if self.badge:
            self.badge.set_paused(True)
        if self.chat:
            self.chat._set_status(f"{self._timer_mode} · pausado")
            self.chat._add_note(f"{self._timer_name()} pausado. Diga 'foco continuar' para retomar.", "info")

    def focus_resume(self) -> None:
        if not self._timer_active():
            if self.chat:
                self.chat._add_note("Nenhum timer em andamento.", "skip")
            return
        if not self._timer_paused:
            return
        self._timer_paused = False
        self._timer_deadline = time.monotonic() + self._timer_left
        if self.badge:
            self.badge.set_paused(False)
        if self.chat:
            self.chat._add_note(f"{self._timer_name()} retomado.", "info")
        self._timer_tick()

    def toggle_pause(self) -> None:
        """Botão do badge: pausa se está rodando, retoma se está pausado."""
        if self._timer_paused:
            self.focus_resume()
        else:
            self.focus_pause()

    def focus_reset(self) -> None:
        if not self._timer_active():
            if self.chat:
                self.chat._add_note("Nenhum timer em andamento.", "skip")
            return
        minutes, mode = self._timer_minutes, self._timer_mode or "foco"
        self.focus_start(minutes, mode=mode)
        if self.chat:
            self.chat._add_note(f"{self._timer_name()} reiniciado em {minutes} min.", "info")

    def focus_stop(self, silent: bool = False) -> None:
        if not self._timer_active():
            if not silent and self.chat:
                self.chat._add_note("Nenhum timer em andamento.", "skip")
            return
        self._cancel_timer_job()
        self._timer_mode = None
        self._timer_deadline = None
        self._timer_paused = False
        self._timer_left = 0.0
        self._timer_minutes = 0
        if self.badge:
            self.badge.set_visible(False)
        if self.chat:
            self.chat._set_status("")
            if not silent:
                self.chat._add_note("Timer cancelado.", "skip")

    def _timer_tick(self) -> None:
        if not self._timer_active() or self._timer_paused or not self._alive:
            return
        assert self._timer_deadline is not None
        remaining = self._timer_deadline - time.monotonic()
        if remaining <= 0:
            self._timer_finish()
            return
        # arredonda para cima: 24:59,9 ainda aparece como 25:00
        mins, secs = divmod(int(remaining + 0.999), 60)
        if self.badge:
            self.badge.update(minutes=mins, seconds=secs)
        if self.chat:
            self.chat._set_status(f"{self._timer_mode} · {mins:02d}:{secs:02d}")
        self._cancel_timer_job()
        self._timer_job = self.root.after(1000, self._timer_tick)

    def _timer_finish(self) -> None:
        minutes, mode = self._timer_minutes, self._timer_mode or "foco"
        self._cancel_timer_job()
        self._timer_mode = None
        self._timer_deadline = None
        self._timer_paused = False
        self._timer_left = 0.0
        if self.badge:
            self.badge.set_visible(False)
        if self.chat:
            self.chat._set_status("")
            if self.chat.voice_on:
                voice.speak(
                    f"Foco de {minutes} minutos concluído. Começando o descanso."
                    if mode == "foco"
                    else "Descanso concluído. Hora de voltar ao foco."
                )

        if mode == "foco":
            # emenda o descanso sozinho, para o ciclo não parar no fim do foco
            if self.chat:
                self.chat._add_dharma(
                    f"Foco de {minutes} min concluído. Levanta e estica — "
                    f"já comecei {self.BREAK_MINUTES} min de descanso."
                )
            self.notify("Foco concluído", f"Começando {self.BREAK_MINUTES} min de descanso.")
            self.focus_start(self.BREAK_MINUTES, mode="descanso")
            return

        if self.chat:
            self.chat._add_dharma(
                "Descanso concluído. Diga 'foco 25' (ou 'foco 50') para o próximo ciclo."
            )
        self.notify("Descanso concluído", "Hora de voltar ao foco.")

    def start_backup(self) -> None:
        self.open_chat()
        if self.chat:
            self.chat.run_backup()

    def post(self, action) -> None:
        """Agenda uma função para rodar na thread do Tk (chamável de threads)."""
        self._actions.put(action)

    # -- mostrar / ocultar ------------------------------------------------

    def set_visible(self, visible: bool) -> None:
        """Mostra ou oculta o assistente. O ícone da bandeja permanece sempre."""
        self._visible = visible
        if visible:
            self.root.deiconify()
            self.root.lift()
        else:
            if self.chat:
                self.chat.close()
            self.root.withdraw()
        if self.chat_button:
            self.chat_button.set_visible(visible)
        if self.badge:
            self.badge.set_visible(visible and self._timer_active())

    def toggle_visible(self) -> None:
        self.set_visible(not self._visible)

    def notify(self, title: str, message: str) -> None:
        if self._tray is not None:
            try:
                self._tray.notify(message, title)
            except Exception:
                pass

    def _warn_hotkey(self) -> None:
        message = f"Atalho {HOTKEY_LABEL} indisponível (outro programa deve estar usando)."
        print(f"[dharma] {message}", file=sys.stderr)
        if self.chat:
            self.chat._add_note(message, "error")

    # -- bandeja do Windows -----------------------------------------------

    def start_tray(self) -> bool:
        if not HAS_TRAY or not HAS_PIL:
            print(
                "[dharma] ícone da bandeja indisponível "
                "(instale pystray e Pillow: pip install -r assistant/requirements.txt).\n"
                "         Use o clique direito no assistente para ocultar ou sair.",
                file=sys.stderr,
            )
            return False

        image = build_tray_image(64)
        if image is None:
            return False

        menu = pystray.Menu(
            pystray.MenuItem("Abrir chat", lambda: self._actions.put(self.open_chat), default=True),
            pystray.MenuItem(
                "Mostrar / ocultar Dharma", lambda: self._actions.put(self.toggle_visible)
            ),
            pystray.MenuItem("Modo dev", lambda: self._actions.put(self.start_dev_mode)),
            pystray.MenuItem("Foco (25 min)", lambda: self._actions.put(self.start_focus)),
            pystray.MenuItem("Backup", lambda: self._actions.put(self.start_backup)),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Sair", lambda: self._actions.put(self.quit)),
        )
        self._tray = pystray.Icon("dharma", image, "Dharma", menu)
        self._tray.run_detached()  # roda o loop do pystray em outra thread
        return True

    def _drain_actions(self) -> None:
        """Executa na thread do Tk o que chega dos cliques da bandeja/atalho."""
        if not self._alive:
            return
        while True:
            try:
                action = self._actions.get_nowait()
            except queue.Empty:
                break
            try:
                action()
            except tk.TclError:
                return
            except Exception:  # um callback com erro não pode matar o app
                self._error_note(report_error("erro ao executar ação da fila"))
        self.root.after(80, self._drain_actions)

    # -- ciclo de vida ----------------------------------------------------

    def quit(self) -> None:
        self._alive = False
        self.hotkey.stop()
        if self._tray is not None:
            try:
                self._tray.stop()
            except Exception:
                pass
            self._tray = None
        try:
            self.root.destroy()
        except tk.TclError:
            pass

    def run(self) -> None:
        self.start_tray()
        self.hotkey.start()
        # carrega o Whisper (ou o Vosk) em segundo plano: o primeiro "Falar" não espera
        threading.Thread(target=voice.warm_up, daemon=True).start()
        try:
            self.root.mainloop()
        finally:
            self._alive = False
            self.hotkey.stop()
            if self._tray is not None:
                try:
                    self._tray.stop()
                except Exception:
                    pass
                self._tray = None


def main() -> int:
    parser = argparse.ArgumentParser(description="Assistente flutuante Dharma.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="abre as janelas, alterna a visibilidade e fecha sozinho (teste rápido)",
    )
    parser.add_argument(
        "--dev-check",
        action="store_true",
        help="mostra o que o modo dev abriria, sem abrir nada",
    )
    parser.add_argument("--ask", metavar="TEXTO", help="manda uma pergunta para a IA e imprime")
    args = parser.parse_args()

    if args.dev_check:
        simbolos = {"ok": "+", "skip": "=", "error": "!", "info": "-"}
        skills.run_dev_mode(
            lambda text, kind="info": print(f"  [{simbolos[kind]}] {text}"), dry_run=True
        )
        ok, reason = voice.available()
        print(f"  [{'voz: ok' if ok else 'voz: ' + reason}]")
        print(f"  [chave OpenRouter: {'ok' if llm.has_key() else 'ausente'}]")
        print(f"  [API Dharma: {skills.API_BASE}]")
        return 0

    if args.ask:
        try:
            answer, model = llm.chat(
                [
                    {"role": "system", "content": llm.SYSTEM_PROMPT},
                    {"role": "user", "content": args.ask},
                ]
            )
        except Exception as exc:
            print(f"[dharma] erro: {exc}", file=sys.stderr)
            return 1
        print(f"{answer}\n\n[modelo: {model}]")
        return 0

    if already_running():
        print(
            "[dharma] já existe uma instância rodando — use o ícone da bandeja ou Shift+D.",
            file=sys.stderr,
        )
        return 0

    install_error_logging()
    app = DharmaApp()
    if args.check:
        app.root.after(
            300,
            lambda: print(
                f"[check] atalho {HOTKEY_LABEL}: {'registrado' if app.hotkey.ok else 'FALHOU'}",
                file=sys.stderr,
            ),
        )
        app.root.after(400, app.open_chat)
        app.root.after(900, lambda: app.set_visible(False))
        app.root.after(1200, lambda: app.set_visible(True))
        app.root.after(1600, app.quit)
    app.run()
    print("Dharma: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
