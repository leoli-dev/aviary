"""MOSS-TTS-Nano adapter (mlx-audio backend, 48 kHz).

Voice paradigm: reference-audio cloning only (the model's voice_clone
mode requires a prompt audio). Demo voices: drop wav files (optionally
with a matching .txt transcript) into ``assets/`` and they appear as
presets — mirrors the official app's demo.jsonl mechanism.

Dialect: the legacy ``POST /api/generate`` (multipart -> base64 JSON)
spoken by audio-book-maker's MossTTSProvider.
"""
from __future__ import annotations

import base64
import io
import logging
import os
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse

log = logging.getLogger("engine.moss_nano")

DEFAULT_MODEL = "mlx-community/MOSS-TTS-Nano-100M"
ASSETS = Path(__file__).resolve().parent / "assets"

_ENGINE = None  # set on load; the dialect router needs a handle


def _demo_voices() -> list[dict]:
    if not ASSETS.exists():
        return []
    return [{"id": p.stem, "label": p.stem}
            for p in sorted(ASSETS.glob("*.wav"))]


class MossNanoEngine:
    capabilities = {
        "engine": "moss_nano",
        "voice_modes": ["reference_audio"] + (["preset_list"] if _demo_voices() else []),
        "voices": _demo_voices(),
        "languages": ["zh", "en"],
        "params": [
            {"name": "max_new_frames", "type": "int", "min": 50, "max": 2000,
             "default": 375,
             "label": {"en": "Max frames (length cap)",
                       "fr": "Trames max (durée plafonnée)",
                       "zh": "最大帧数(时长上限)"}},
            {"name": "temperature", "type": "float", "min": 0.1, "max": 1.5,
             "default": 0.8, "step": 0.05,
             "label": {"en": "Temperature", "fr": "Température", "zh": "温度"}},
            {"name": "seed", "type": "int", "default": None, "label": "Seed"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 48000,
        "max_chunk_chars": 300,
    }

    def __init__(self):
        global _ENGINE
        self.model_id = os.environ.get("MOSS_MODEL", DEFAULT_MODEL)
        self._model = None
        self._sr = 48000
        _ENGINE = self

    def load(self) -> None:
        from mlx_audio.tts.utils import load
        log.info("loading %s ...", self.model_id)
        self._model = load(self.model_id)
        self._sr = int(getattr(self._model, "sample_rate", 48000))
        self.capabilities["sample_rate"] = self._sr
        log.info("model loaded (sample_rate=%d)", self._sr)

    def _resolve_ref(self, params: dict, ref_audio: str | None) -> tuple[str, str | None]:
        """Reference path + transcript from explicit ref or preset id."""
        if ref_audio:
            return ref_audio, None
        preset = params.get("voice")
        if preset:
            p = ASSETS / f"{preset}.wav"
            if p.exists():
                txt = ASSETS / f"{preset}.txt"
                return str(p), (txt.read_text().strip() if txt.exists() else None)
        raise ValueError(
            "MOSS-TTS-Nano requires a reference audio (clone mode) — "
            "pick a reference voice or a preset demo voice")

    def synthesize(self, text: str, params: dict,
                   ref_audio: str | None = None,
                   ref_text: str | None = None):
        import mlx.core as mx
        import numpy as np
        if params.get("seed") is not None:
            try:
                mx.random.seed(int(params["seed"]))
            except (TypeError, ValueError):
                pass
        ref_path, preset_text = self._resolve_ref(params, ref_audio)
        result = next(self._model.generate(
            text,
            ref_audio=ref_path,
            ref_text=ref_text or preset_text,
            max_tokens=int(params.get("max_new_frames") or 375),
            temperature=float(params.get("temperature") or 0.8),
        ))
        mx.eval(result.audio)
        return np.asarray(result.audio, dtype=np.float32), self._sr


# ---- legacy dialect: official app.py-style /api/generate -------------------
dialect = APIRouter()


@dialect.post("/api/generate")
async def api_generate(
    request: Request,
    text: str = Form(...),
    demo_id: Optional[str] = Form(None),
    seed: Optional[str] = Form(None),
    max_new_frames: Optional[str] = Form(None),
    audio: Optional[UploadFile] = File(None),
    reference_audio: Optional[UploadFile] = File(None),
):
    if not text.strip():
        return PlainTextResponse("empty text", status_code=400)
    eng = _ENGINE
    if eng is None or eng._model is None:
        return PlainTextResponse("model not loaded", status_code=503)

    params: dict = {}
    if seed not in (None, ""):
        params["seed"] = seed
    if max_new_frames not in (None, ""):
        params["max_new_frames"] = max_new_frames
    if demo_id:
        params["voice"] = demo_id

    ref_path = None
    up = audio or reference_audio
    if up is not None:
        import hashlib, tempfile
        data = await up.read()
        d = hashlib.sha256(data).hexdigest()[:16]
        ref_path = os.path.join(tempfile.gettempdir(), f"moss-dialect-{d}.wav")
        if not os.path.exists(ref_path):
            with open(ref_path, "wb") as f:
                f.write(data)

    try:
        # The SDK's single inference thread — MLX state is thread-local.
        wav, sr = await request.app.state.runner.synthesize(
            text, params, ref_audio=ref_path)
    except Exception as exc:
        log.exception("dialect generate failed")
        return PlainTextResponse(f"generation failed: {exc}", status_code=500)

    import soundfile as sf
    buf = io.BytesIO()
    sf.write(buf, wav.reshape(-1), sr, format="WAV", subtype="PCM_16")
    return JSONResponse({
        "audio_base64": base64.b64encode(buf.getvalue()).decode(),
        "sample_rate": sr,
        "format": "wav",
    })


DIALECTS = [dialect]
