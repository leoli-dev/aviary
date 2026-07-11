"""Unified worker HTTP contract, written once for every engine.

Endpoints:
  GET  /                  health (any 2xx once the model is loaded)
  GET  /capabilities      engine capabilities JSON (drives the hub WebUI)
  POST /v1/audio/speech   JSON  -> raw wav/mp3 bytes
  POST /clone             multipart -> raw wav/mp3 bytes (voice cloning)

Engines with legacy clients can mount extra dialect routers via
``build_app(engine, dialects=[router])`` (e.g. MOSS ``/api/generate``).

All model work (load + every synthesize) runs on ONE dedicated thread:
MLX stream/device state is thread-local, and a single worker naturally
serializes inference while keeping the event loop free for health checks
and uploads. Harmless for PyTorch engines.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import tempfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import APIRouter, FastAPI, File, Form, Request, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse, Response

from .audio import encode, to_float32_mono
from .params import coerce_params

log = logging.getLogger("tts_hub_sdk.server")


class InferenceRunner:
    """Single-thread executor owning the engine instance."""

    def __init__(self, engine):
        self.engine = engine
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="infer")

    def load(self) -> None:
        self._executor.submit(self.engine.load).result()

    async def synthesize(self, text: str, params: dict,
                         ref_audio: str | None = None,
                         ref_text: str | None = None):
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(
            self._executor, lambda: self.engine.synthesize(
                text, params, ref_audio=ref_audio, ref_text=ref_text))


def _cache_ref_audio(ref_dir: str, data: bytes, ext: str) -> str:
    """Persist reference-audio bytes to a stable temp path keyed by hash,
    so re-sending the same voice for every chunk of a book is free."""
    digest = hashlib.sha256(data).hexdigest()[:16]
    path = os.path.join(ref_dir, f"{digest}.{ext.lstrip('.') or 'wav'}")
    if not os.path.exists(path):
        with open(path, "wb") as f:
            f.write(data)
    return path


def build_app(engine, *, name: str | None = None,
              dialects: list[APIRouter] | None = None) -> FastAPI:
    caps = dict(engine.capabilities)
    name = name or caps.get("engine", "engine")
    runner = InferenceRunner(engine)
    param_schema = caps.get("params", [])
    ref_dir = os.path.join(tempfile.gettempdir(), f"tts-hub-refs-{name}")
    os.makedirs(ref_dir, exist_ok=True)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        runner.load()
        log.info("engine %s loaded", name)
        yield

    app = FastAPI(title=f"tts-hub worker: {name}", lifespan=lifespan)
    app.state.runner = runner
    app.state.engine_name = name

    def audio_response(wav, sr: int, response_format: str) -> Response:
        payload, content_type = encode(wav, sr, response_format)
        n = to_float32_mono(wav).shape[0]
        return Response(content=payload, media_type=content_type,
                        headers={"X-Audio-Duration": f"{n / sr:.3f}",
                                 "X-Sample-Rate": str(sr)})

    @app.get("/")
    async def health() -> PlainTextResponse:
        return PlainTextResponse(f"{name} ok")

    @app.get("/capabilities")
    async def capabilities() -> JSONResponse:
        return JSONResponse(caps)

    @app.post("/v1/audio/speech")
    async def speech(request: Request):
        body = await request.json()
        text = body.get("input") or ""
        if not text.strip():
            return PlainTextResponse("empty input", status_code=400)
        params = coerce_params(body, param_schema)
        for extra in ("voice", "control", "seed"):
            if extra not in params and body.get(extra) not in (None, ""):
                params[extra] = body[extra]
        fmt = body.get("response_format") or "wav"
        log.info("/v1/audio/speech chars=%d fmt=%s params=%s", len(text), fmt, params)
        try:
            wav, sr = await runner.synthesize(text, params)
        except Exception as exc:
            log.exception("generation failed")
            return PlainTextResponse(f"generation failed: {exc}", status_code=500)
        return audio_response(wav, sr, fmt)

    @app.post("/clone")
    async def clone(
        request: Request,
        text: str = Form(...),
        response_format: str = Form("wav"),
        reference_audio: UploadFile = File(...),
        prompt_audio: Optional[UploadFile] = File(None),
        prompt_text: Optional[str] = Form(None),
    ):
        if not text.strip():
            return PlainTextResponse("empty text", status_code=400)
        form = await request.form()
        raw = {k: v for k, v in form.items() if isinstance(v, str)}
        params = coerce_params(raw, param_schema)
        if raw.get("seed") not in (None, "") and "seed" not in params:
            params["seed"] = raw["seed"]
        ref_bytes = await reference_audio.read()
        ext = os.path.splitext(reference_audio.filename or "reference.wav")[1] or ".wav"
        ref_path = _cache_ref_audio(ref_dir, ref_bytes, ext)
        log.info("/clone chars=%d fmt=%s ref=%dB transcript=%s params=%s",
                 len(text), response_format, len(ref_bytes), bool(prompt_text), params)
        try:
            wav, sr = await runner.synthesize(
                text, params, ref_audio=ref_path, ref_text=prompt_text or None)
        except Exception as exc:
            log.exception("clone generation failed")
            return PlainTextResponse(f"clone failed: {exc}", status_code=500)
        return audio_response(wav, sr, response_format)

    for router in dialects or []:
        app.include_router(router)

    return app
