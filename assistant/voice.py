"""Voz do Dharma — fala pelas vozes do Windows e ouve com Vosk (offline).

Falar: `System.Speech` do Windows via PowerShell, sem instalar nada e sem rede.
Ouvir: Vosk (reconhecimento offline, modelo pequeno de português) + sounddevice
para o microfone. O áudio não sai da máquina em nenhum momento.

O modelo do Vosk (~31 MB) é baixado uma única vez para `assistant/models/`.
Se algo faltar, as funções levantam `VoiceError` com uma mensagem pronta para o
chat — o resto do assistente continua funcionando.
"""

from __future__ import annotations

import array
import json
import os
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
MODEL_NAME = "vosk-model-small-pt-0.3"
MODEL_URL = f"https://alphacephei.com/vosk/models/{MODEL_NAME}.zip"
SAMPLE_RATE = 16000

_speaking: subprocess.Popen | None = None
_speak_lock = threading.Lock()
_voice_name: str | None = None
_cancel = threading.Event()

# Vozes neurais do Edge (grátis, sem chave; o texto vai para a Microsoft).
# (rótulo, voz do Edge, velocidade) — a Thalita fala devagar na velocidade normal
EDGE_VOICES: tuple[tuple[str, str, str], ...] = (
    ("Edge · Francisca (pt-BR)", "pt-BR-FranciscaNeural", "+0%"),
    ("Edge · Antonio (pt-BR)", "pt-BR-AntonioNeural", "+0%"),
    ("Edge · Thalita (multilíngue)", "pt-BR-ThalitaMultilingualNeural", "+20%"),
)
DEFAULT_VOICE = f"edge:{EDGE_VOICES[0][1]}"
_model = None
_model_lock = threading.Lock()
_whisper = None
_whisper_lock = threading.Lock()

# Whisper é o motor principal (acerta muito mais em pt-BR que o Vosk pequeno).
WHISPER_MODEL = os.environ.get("DHARMA_WHISPER_MODEL", "small")
WHISPER_PROMPT = (
    "Dharma, Kanban, deploy, Freebuff, OpenRouter, backup, pomodoro, card, API, "
    "commit, Docker, PostgreSQL, sofá."
)


class VoiceError(RuntimeError):
    """Voz indisponível — mensagem já amigável para o chat."""


# ---------------------------------------------------------------------------
# Falar (text-to-speech)
# ---------------------------------------------------------------------------


def _sapi_voices() -> list[str]:
    """Nomes das vozes instaladas no Windows."""
    script = (
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
        "Add-Type -AssemblyName System.Speech;"
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }"
    )
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-WindowStyle", "Hidden", "-Command", script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except Exception:
        return []
    return [line.strip() for line in result.stdout.splitlines() if line.strip()]


def set_voice(name: str | None) -> None:
    """Escolhe a voz: "edge:<voz>" ou "sapi:<nome>" (None = padrão, Edge)."""
    global _voice_name
    name = (name or "").strip()
    if name and ":" not in name:  # preferência antiga: nome das vozes do Windows
        name = f"sapi:{name}"
    _voice_name = name or None


def current_voice() -> str | None:
    return _voice_name


def voice_choices() -> list[tuple[str, str]]:
    """Lista para o menu do chat: (rótulo, valor guardado em settings.json)."""
    choices = [(label, f"edge:{short}") for label, short, _rate in EDGE_VOICES]
    choices += [(name, f"sapi:{name}") for name in _sapi_voices()]
    choices.append(("Windows · voz padrão", "sapi:"))
    return choices


def speak(text: str, blocking: bool = False) -> None:
    """Fala o texto com a voz escolhida (Edge por padrão, Windows como reserva)."""
    text = (text or "").strip()
    if not text:
        return
    if blocking:
        _render_speech(text)
    else:
        threading.Thread(target=_render_speech, args=(text,), daemon=True).start()


def _render_speech(text: str) -> None:
    """Escolhe o motor: Edge (natural) e, se falhar, as vozes do Windows."""
    global _cancel
    stop_speaking()  # nunca duas falas ao mesmo tempo (era o que parecia "trocar de voz")
    cancel = threading.Event()
    with _speak_lock:
        _cancel = cancel
    target = _voice_name or DEFAULT_VOICE
    engine, _, ref = target.partition(":")
    if engine == "edge":
        try:
            import edge_tts  # noqa: F401
            import miniaudio  # noqa: F401
            import sounddevice  # noqa: F401
        except ImportError:
            _sapi_speak(text, None)  # pacotes faltando: melhor uma voz diferente que silêncio
            return
        # com a voz escolhida, NUNCA troca para outra no meio: tenta 3 vezes e desiste
        for attempt in range(3):
            try:
                _edge_speak(text, ref, _edge_rate(ref), cancel)
                return
            except Exception:
                if cancel.is_set():
                    return
                if attempt < 2:
                    time.sleep(0.5)
        return  # Edge indisponível agora: fica calada em vez de mudar de voz
    _sapi_speak(text, ref if engine == "sapi" else None)


def _edge_rate(voice: str) -> str:
    for _label, short, rate in EDGE_VOICES:
        if short == voice:
            return rate
    return "+0%"


def _edge_speak(text: str, voice: str, rate: str, cancel: threading.Event) -> None:
    """Voz neural do Edge: MP3 na memória, decodificado e tocado em blocos."""
    import asyncio
    import tempfile as _tempfile

    import edge_tts
    import miniaudio
    import numpy as np
    import sounddevice as sd

    async def synth(path: str) -> None:
        await edge_tts.Communicate(text[:1200], voice, rate=rate).save(path)

    handle = _tempfile.NamedTemporaryFile(suffix=".mp3", delete=False)
    path = handle.name
    handle.close()
    try:
        asyncio.run(synth(path))
        with open(path, "rb") as file:
            mp3 = file.read()
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass

    decoded = miniaudio.decode(
        mp3, output_format=miniaudio.SampleFormat.FLOAT32, nchannels=1, sample_rate=24000
    )
    samples = np.frombuffer(bytes(decoded.samples), dtype=np.float32)
    step = max(1, decoded.sample_rate // 10)  # blocos de 100 ms: corta rápido
    with sd.OutputStream(
        samplerate=decoded.sample_rate, channels=1, dtype="float32"
    ) as stream:
        for start in range(0, len(samples), step):
            if cancel.is_set():
                return
            stream.write(samples[start : start + step])


def _sapi_speak(text: str, voice: str | None = None) -> None:
    global _speaking
    script = (
        "Add-Type -AssemblyName System.Speech;"
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$s.Rate = 1;"
        "if ($env:DHARMA_TTS_VOICE) { try { $s.SelectVoice($env:DHARMA_TTS_VOICE) } catch {} };"
        "$s.Speak($env:DHARMA_TTS_TEXT)"
    )
    env = {**os.environ, "DHARMA_TTS_TEXT": text[:1200]}
    if voice:
        env["DHARMA_TTS_VOICE"] = voice

    def run() -> None:
        global _speaking
        try:
            process = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-WindowStyle", "Hidden", "-Command", script],
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except Exception:
            return
        with _speak_lock:
            _speaking = process
        try:
            process.wait(timeout=180)
        except Exception:
            pass
        finally:
            # só limpa se ninguém já parou (e substituiu) esta fala
            with _speak_lock:
                if _speaking is process:
                    _speaking = None

    run()


def stop_speaking() -> None:
    """Interrompe a fala atual, se houver (não espera a fala terminar)."""
    global _speaking
    _cancel.set()  # corta o áudio do Edge no próximo bloco de 100 ms
    with _speak_lock:
        process, _speaking = _speaking, None
    if process is None:
        return
    try:
        process.terminate()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Ouvir (speech-to-text)
# ---------------------------------------------------------------------------


def model_path() -> Path:
    return MODELS_DIR / MODEL_NAME


def ensure_model(report=None) -> Path:
    """Garante o modelo do Vosk em disco, baixando se necessário."""
    path = model_path()
    if path.is_dir() and any(path.iterdir()):
        return path

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    if report:
        report("Baixando o modelo de voz do português (~31 MB, uma vez só)...", "info")

    target_zip = MODELS_DIR / f"{MODEL_NAME}.zip"
    try:
        urllib.request.urlretrieve(MODEL_URL, target_zip)
        with zipfile.ZipFile(target_zip) as archive:
            archive.extractall(MODELS_DIR)
    except Exception as exc:
        raise VoiceError(f"não consegui baixar o modelo de voz ({exc})") from exc
    finally:
        try:
            target_zip.unlink(missing_ok=True)
        except OSError:
            pass

    if not path.is_dir():
        raise VoiceError("o modelo de voz foi baixado mas a pasta não apareceu")
    if report:
        report("Modelo de voz pronto.", "ok")
    return path


def _has_whisper() -> bool:
    try:
        import faster_whisper  # noqa: F401
        return True
    except Exception:
        return False


def _has_vosk() -> bool:
    try:
        import vosk  # noqa: F401
        return True
    except Exception:
        return False


def _load_whisper():
    """Whisper na CPU em int8: ~250 MB baixados uma vez em assistant/models."""
    global _whisper
    with _whisper_lock:
        if _whisper is None:
            from faster_whisper import WhisperModel

            _whisper = WhisperModel(
                WHISPER_MODEL,
                device="cpu",
                compute_type="int8",
                download_root=str(MODELS_DIR / "whisper"),
            )
        return _whisper


def _whisper_text(audio: bytes) -> str:
    import numpy as np  # vem junto com o faster-whisper

    samples = np.frombuffer(audio, dtype=np.int16).astype("float32") / 32768.0
    segments, _info = _load_whisper().transcribe(
        samples,
        language="pt",
        beam_size=5,
        condition_on_previous_text=False,
        initial_prompt=WHISPER_PROMPT,  # ajuda com os termos do dia a dia
    )
    return " ".join(segment.text.strip() for segment in segments).strip()


def _vosk_text(audio: bytes, peak: int) -> str:
    """Reserva offline: Vosk pequeno (não precisa de download grande)."""
    import vosk

    if peak < 6000:  # microfone baixo: sobe o sinal antes de reconhecer
        audio = _amplify(audio, min(12.0, 12000 / peak))
    recognizer = vosk.KaldiRecognizer(_load_model(), SAMPLE_RATE)
    parts: list[str] = []
    chunk = 8000  # 0,25 s em bytes
    for start in range(0, len(audio), chunk):
        if recognizer.AcceptWaveform(audio[start : start + chunk]):
            parts.append(json.loads(recognizer.Result()).get("text") or "")
    parts.append(json.loads(recognizer.FinalResult() or "{}").get("text") or "")
    return " ".join(part for part in parts if part).strip()


def _load_model():
    global _model
    with _model_lock:
        if _model is not None:
            return _model
        try:
            import vosk
        except Exception as exc:  # pragma: no cover
            raise VoiceError(
                "voz de entrada precisa do pacote vosk "
                "(pip install -r assistant/requirements-voice.txt)"
            ) from exc

        vosk.SetLogLevel(-1)
        _model = vosk.Model(str(ensure_model()))
        return _model


def _peak(raw: bytes) -> int:
    """Maior amplitude (0–32767) de um bloco int16."""
    if not raw:
        return 0
    samples = array.array("h")
    samples.frombytes(raw)
    return max(max(samples), -min(samples), 0)


def _amplify(raw: bytes, gain: float) -> bytes:
    """Multiplica o volume do bloco sem estourar o limite do int16."""
    samples = array.array("h")
    samples.frombytes(raw)
    for index, value in enumerate(samples):
        samples[index] = max(-32768, min(32767, int(value * gain)))
    return samples.tobytes()


def listen(
    max_seconds: float = 10.0,
    silence_seconds: float = 0.9,
    cancel: threading.Event | None = None,
) -> str:
    """Grava do microfone até o silêncio e devolve o texto reconhecido.

    Para sozinha quando a fala termina (`silence_seconds` de silêncio), quando
    `cancel` é acionado (levanta `VoiceError`) ou no limite de `max_seconds`.
    Bloqueia: chame em uma thread. Transcreve com Whisper (faster-whisper, pt-BR)
    e, se ele não estiver instalado, com o Vosk. Nada sai da máquina.
    """
    try:
        import sounddevice as sd
    except Exception as exc:
        raise VoiceError(
            "voz de entrada precisa do sounddevice "
            "(pip install -r assistant/requirements-voice.txt)"
        ) from exc
    if not _has_whisper() and not _has_vosk():
        raise VoiceError(
            "voz de entrada precisa do faster-whisper "
            "(pip install -r assistant/requirements-voice.txt)"
        )

    try:
        if sd.query_devices(kind="input") is None:
            raise VoiceError("nenhum microfone encontrado")
    except VoiceError:
        raise
    except Exception as exc:
        raise VoiceError(f"microfone indisponível ({exc})") from exc

    block = 4000  # 0,25 s
    step = block / SAMPLE_RATE
    frames: list[bytes] = []
    peak = noise = 0
    heard_voice = False
    silence = 0.0
    elapsed = 0.0
    try:
        with sd.RawInputStream(
            samplerate=SAMPLE_RATE, blocksize=block, dtype="int16", channels=1
        ) as stream:
            while elapsed < max_seconds:
                if cancel is not None and cancel.is_set():
                    raise VoiceError("gravação cancelada.")
                data, _overflow = stream.read(block)
                raw = bytes(data)
                frames.append(raw)
                block_peak = _peak(raw)
                peak = max(peak, block_peak)
                if elapsed < 0.5:  # ruído de fundo medido no começo da gravação
                    noise = max(noise, block_peak)
                if block_peak > max(900, noise * 2.5):
                    heard_voice = True
                    silence = 0.0
                elif heard_voice:
                    silence += step
                    if silence >= silence_seconds:
                        break
                elapsed += step
    except VoiceError:
        raise
    except Exception as exc:
        raise VoiceError(f"falha ao gravar do microfone ({exc})") from exc

    if peak < 150:
        raise VoiceError(
            "o microfone não captou som nenhum — confira o nível de entrada no Windows"
        )
    if not heard_voice:
        raise VoiceError("não ouvi nenhuma fala — fale perto do microfone")

    audio = b"".join(frames)
    if _has_whisper():
        try:
            return _whisper_text(audio)
        except Exception:
            pass  # modelo indisponível/corrompido: cai para o Vosk
    return _vosk_text(audio, peak)


def warm_up() -> None:
    """Carrega o motor de transcrição em segundo plano (baixa o modelo na 1ª vez)."""
    try:
        if _has_whisper():
            _load_whisper()
        elif _has_vosk():
            _load_model()
    except Exception:
        pass  # sem modelo agora: o próximo "Falar" tenta de novo e avisa


def available() -> tuple[bool, str]:
    """(pode ouvir?, motivo quando não pode)."""
    try:
        import sounddevice  # noqa: F401
    except Exception:
        return False, "instale sounddevice (requirements-voice.txt)"
    if _has_whisper() or _has_vosk():
        return True, ""
    return False, "instale faster-whisper (requirements-voice.txt)"
