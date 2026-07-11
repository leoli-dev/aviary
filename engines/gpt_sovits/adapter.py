"""GPT-SoVITS adapter: wraps the official api_v2.py as an internal subprocess.

The official server already does streaming REST + text splitting; this
worker just supervises it and translates the hub contract. v2ProPlus on
CPU (official RTF table: M4 CPU 0.526). The child lives in this worker's
process group, so a hub kill takes both down.
"""
from __future__ import annotations

import logging
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

log = logging.getLogger("engine.gpt_sovits")

HERE = Path(__file__).resolve().parent
REPO = HERE / "vendor/GPT-SoVITS"
INTERNAL_PORT = int(os.environ.get("GPT_SOVITS_INTERNAL_PORT", "15053"))

LANGS = ["auto", "zh", "en", "ja", "ko", "yue"]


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
    }

    def __init__(self):
        self._proc: subprocess.Popen | None = None
        self._base = f"http://127.0.0.1:{INTERNAL_PORT}"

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
