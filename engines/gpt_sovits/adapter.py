"""GPT-SoVITS adapter: wraps the official api_v2.py as an internal subprocess.

The official server already does streaming REST + text splitting; this
worker just supervises it and translates the hub contract. v2ProPlus on
CPU (official RTF table: M4 CPU 0.526). The child lives in this worker's
process group, so a hub kill takes both down.
"""
from __future__ import annotations

import contextlib
import hashlib
import logging
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

log = logging.getLogger("engine.gpt_sovits")

HERE = Path(__file__).resolve().parent
REPO = HERE / "vendor/GPT-SoVITS"
INTERNAL_PORT = int(os.environ.get("GPT_SOVITS_INTERNAL_PORT", "15053"))

LANGS = ["auto", "zh", "en", "ja", "ko", "yue"]
REF_MIN_SEC = 3.0
REF_PAD_SEC = 3.2
REF_MAX_SEC = 10.0
REF_TRIM_SEC = 8.0
REF_FADE_SEC = 0.015
REF_MIN_RMS = 0.003
REF_ADAPT_VERSION = "v1-8s-silence-window"


class GPTSoVITSEngine:
    capabilities = {
        "engine": "gpt_sovits",
        "voice_modes": ["reference_audio"],
        "voices": [],
        "languages": ["zh", "en", "ja", "ko", "yue"],
        "params": [
            {"name": "text_lang", "type": "enum", "choices": LANGS,
             "default": "auto",
             "label": {"en": "Text language", "fr": "Langue du texte",
                       "zh": "文本语言"}},
            {"name": "prompt_lang", "type": "enum", "choices": LANGS[1:],
             "default": "zh",
             "label": {"en": "Reference language", "fr": "Langue de la référence",
                       "zh": "参考音语言"}},
            {"name": "top_k", "type": "int", "min": 1, "max": 40,
             "default": 5, "label": "Top-K"},
            {"name": "temperature", "type": "float", "min": 0.1, "max": 2.0,
             "default": 1.0, "step": 0.05,
             "label": {"en": "Temperature", "fr": "Température", "zh": "温度"}},
            {"name": "speed_factor", "type": "float", "min": 0.5, "max": 2.0,
             "default": 1.0, "step": 0.05,
             "label": {"en": "Speed", "fr": "Vitesse", "zh": "语速"}},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 32000,
        "max_chunk_chars": 0,   # api_v2 does its own text splitting
        "ref_audio": {"min_sec": REF_MIN_SEC, "max_sec": REF_MAX_SEC,
                      "auto_adapt": True},
    }

    def __init__(self):
        self._proc: subprocess.Popen | None = None
        self._base = f"http://127.0.0.1:{INTERNAL_PORT}"
        self._ref_cache = Path(tempfile.gettempdir()) / "aviary-gpt-sovits-ref-adapt"
        self._ref_cache.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _fade_edges(audio, sr: int):
        """Avoid a click when a silence-aware boundary still cuts voiced audio."""
        import numpy as np

        n = min(int(sr * REF_FADE_SEC), len(audio) // 2)
        if n:
            ramp = np.linspace(0.0, 1.0, n, dtype=np.float32)
            audio[:n] *= ramp
            audio[-n:] *= ramp[::-1]
        return audio

    @staticmethod
    def _best_trim_window(audio, sr: int):
        """Return an approximately 8s high-voice-density window.

        Analysis uses 20ms RMS frames.  The highest voiced-density window is
        selected first, then each boundary is snapped within 250ms to the
        quietest nearby frame.  This keeps the hard duration limit independent
        of whether a recording happens to contain convenient pauses.
        """
        import numpy as np

        frame_n = max(1, int(sr * 0.02))
        n_frames = int(np.ceil(len(audio) / frame_n))
        padded = np.pad(audio, (0, n_frames * frame_n - len(audio)))
        frames = padded.reshape(n_frames, frame_n)
        energy = np.sqrt(np.mean(np.square(frames), axis=1))
        target_frames = max(1, int(round(REF_TRIM_SEC * sr / frame_n)))
        voiced_threshold = max(float(np.max(energy)) * 0.04, REF_MIN_RMS)
        voiced = (energy >= voiced_threshold).astype(np.int32)
        density = np.convolve(voiced, np.ones(target_frames, dtype=np.int32), "valid")
        start_frame = int(np.argmax(density))
        end_frame = start_frame + target_frames

        def snap(frame: int) -> int:
            radius = max(1, int(round(0.25 * sr / frame_n)))
            lo, hi = max(0, frame - radius), min(n_frames, frame + radius + 1)
            return lo + int(np.argmin(energy[lo:hi]))

        start_frame = snap(start_frame)
        end_frame = snap(end_frame)
        start = start_frame * frame_n
        end = min(len(audio), end_frame * frame_n)
        min_samples = int(REF_MIN_SEC * sr)
        max_samples = int(9.5 * sr)
        # Independent snapping can make a short window only for pathological
        # input; clamp it back to the contract before writing it.
        if end - start < min_samples:
            end = min(len(audio), start + int(REF_TRIM_SEC * sr))
            start = max(0, end - int(REF_TRIM_SEC * sr))
        if end - start > max_samples:
            end = start + int(REF_TRIM_SEC * sr)
        return GPTSoVITSEngine._fade_edges(audio[start:end].copy(), sr)

    def _adapt_reference_audio(self, ref_audio: str,
                               ref_text: str | None) -> tuple[str, str | None]:
        """Return an api_v2-safe reference path and matching prompt text.

        Only a true trim invalidates the transcript.  Tail padding preserves
        spoken content, so it intentionally keeps ``ref_text`` intact.
        """
        import numpy as np
        import soundfile as sf

        source = Path(ref_audio)
        try:
            raw = source.read_bytes()
            audio, sr = sf.read(source, dtype="float32", always_2d=False)
        except (OSError, RuntimeError) as exc:
            raise ValueError(f"cannot decode reference audio: {exc}") from exc
        if getattr(audio, "ndim", 1) > 1:
            audio = audio.mean(axis=1)
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if sr <= 0 or not len(audio):
            raise ValueError("reference audio is empty")
        rms = float(np.sqrt(np.mean(np.square(audio))))
        if rms < REF_MIN_RMS:
            raise ValueError("reference audio is near silent — choose a voiced recording")

        duration = len(audio) / sr
        mode = "unchanged"
        adapted = audio
        prompt_text = ref_text
        if duration > REF_MAX_SEC:
            mode = "trimmed"
            adapted = self._best_trim_window(audio, sr)
            prompt_text = None
        elif duration < REF_MIN_SEC:
            mode = "padded"
            target = int(round(REF_PAD_SEC * sr))
            adapted = np.pad(audio, (0, max(0, target - len(audio))))

        if mode == "unchanged":
            log.debug("[ref-adapt] unchanged %.2fs", duration)
            return str(source.resolve()), prompt_text

        digest = hashlib.sha256(raw).hexdigest()[:24]
        target_s = len(adapted) / sr
        dest = self._ref_cache / f"{digest}-{REF_ADAPT_VERSION}-{mode}.wav"
        if dest.exists():
            log.info("[ref-adapt] cache-hit %s %.2fs -> %.2fs", mode, duration, target_s)
            return str(dest), prompt_text
        tmp = dest.with_suffix(".tmp")
        try:
            sf.write(tmp, adapted, sr, format="WAV", subtype="PCM_16")
            os.replace(tmp, dest)
        except OSError as exc:
            with contextlib.suppress(OSError):
                tmp.unlink()
            raise RuntimeError(f"could not cache adapted reference audio: {exc}") from exc

        if mode == "trimmed":
            log.info("[ref-adapt] trimmed %.2fs -> %.2fs (silence-aware); prompt_text dropped",
                     duration, target_s)
        else:
            log.info("[ref-adapt] padded %.2fs -> %.2fs; prompt_text preserved",
                     duration, target_s)
        return str(dest), prompt_text

    def load(self) -> None:
        if not REPO.exists():
            raise RuntimeError(
                "GPT-SoVITS repo missing — run the engine's install.post steps")
        log.info("spawning official api_v2.py on :%d (cpu, v2ProPlus)", INTERNAL_PORT)
        self._proc = subprocess.Popen(
            [sys.executable, "api_v2.py",
             "-a", "127.0.0.1", "-p", str(INTERNAL_PORT),
             "-c", str(HERE / "tts_infer.yaml")],
            cwd=REPO,
            stdout=None, stderr=None,  # inherit -> lands in the worker log
        )
        deadline = time.time() + 600
        while time.time() < deadline:
            if self._proc.poll() is not None:
                raise RuntimeError(
                    f"api_v2.py exited early (code {self._proc.returncode})")
            try:
                r = httpx.get(self._base + "/docs", timeout=2.0)
                if r.status_code == 200:
                    log.info("api_v2 healthy")
                    return
            except httpx.HTTPError:
                pass
            time.sleep(1.0)
        raise RuntimeError("api_v2.py did not become healthy in time")

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import io
        import numpy as np
        import soundfile as sf
        if ref_audio is None:
            raise ValueError("GPT-SoVITS requires a reference audio "
                             "(clone mode) — pick a reference voice")
        ref_audio, ref_text = self._adapt_reference_audio(ref_audio, ref_text)
        body = {
            "text": text,
            "text_lang": str(params.get("text_lang") or "auto"),
            "ref_audio_path": str(Path(ref_audio).resolve()),
            "prompt_text": ref_text or "",
            "prompt_lang": str(params.get("prompt_lang") or "zh"),
            "top_k": int(params.get("top_k") or 5),
            "temperature": float(params.get("temperature") or 1.0),
            "speed_factor": float(params.get("speed_factor") or 1.0),
            "media_type": "wav",
            "streaming_mode": False,
        }
        r = httpx.post(self._base + "/tts", json=body, timeout=600.0)
        if r.status_code != 200:
            raise RuntimeError(f"api_v2 {r.status_code}: {r.text[:300]}")
        wav, sr = sf.read(io.BytesIO(r.content), dtype="float32",
                          always_2d=False)
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        return np.asarray(wav, dtype=np.float32), int(sr)
