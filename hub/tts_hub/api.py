"""Hub REST API (WebUI-facing; workers keep their own TTS contract)."""
from __future__ import annotations

import asyncio
import contextlib
import datetime
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from sse_starlette.sse import EventSourceResponse

from . import config as C
from .aio import spawn
from .events import sse_dict


def _whole_number(value) -> Optional[int]:
    """A JSON value as an int, or None when it is not a whole number.

    Bools and floats are refused rather than coerced: `true` is not 1 and
    3.9 is not 3. Digit strings stay accepted because hand-written clients
    send them and the WebUI's number inputs used to.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip():
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None


def build_router(app_state) -> APIRouter:
    r = APIRouter(prefix="/api")
    sup = app_state.supervisor
    jobs = app_state.jobs
    db = app_state.db
    events = app_state.events
    cfg = app_state.cfg

    # ---- engines --------------------------------------------------------
    @r.get("/engines")
    async def engines_list(caps: bool = True):
        return sup.snapshots(with_caps=caps)

    def _engine_or_404(engine_id: str):
        eng = sup.engines.get(engine_id)
        if not eng:
            raise KeyError(engine_id)
        return eng

    @r.post("/engines/{engine_id}/start")
    async def engine_start(engine_id: str):
        eng = _engine_or_404(engine_id)
        spawn(eng.start(), name=f"start:{engine_id}")
        return {"ok": True}

    @r.post("/engines/{engine_id}/stop")
    async def engine_stop(engine_id: str):
        eng = _engine_or_404(engine_id)
        spawn(eng.stop(), name=f"stop:{engine_id}")
        return {"ok": True}

    @r.post("/engines/{engine_id}/restart")
    async def engine_restart(engine_id: str):
        eng = _engine_or_404(engine_id)

        async def _restart():
            await eng.stop()
            await eng.start()
        spawn(_restart(), name=f"restart:{engine_id}")
        return {"ok": True}

    @r.get("/engines/{engine_id}/logs")
    async def engine_logs(engine_id: str, tail: int = 200):
        eng = _engine_or_404(engine_id)
        return {"lines": list(eng.log_ring)[-tail:]}

    @r.get("/engines/{engine_id}/logs/stream")
    async def engine_logs_stream(engine_id: str, request: Request):
        eng = _engine_or_404(engine_id)

        async def gen():
            q: asyncio.Queue = asyncio.Queue(maxsize=512)
            eng.log_subs.add(q)
            try:
                yield sse_dict("log_snapshot", {"lines": list(eng.log_ring)})
                while not await request.is_disconnected():
                    with contextlib.suppress(asyncio.TimeoutError):
                        line = await asyncio.wait_for(q.get(), timeout=15)
                        yield sse_dict("log", {"line": line})
            finally:
                eng.log_subs.discard(q)
        return EventSourceResponse(gen())

    @r.post("/engines/rescan")
    async def engines_rescan():
        new_cfg = C.load_config()
        sup.rescan(C.scan_manifests(new_cfg))
        return {"ok": True, "engines": [e for e in sup.engines]}

    # ---- firehose ---------------------------------------------------------
    @r.get("/events")
    async def events_stream(request: Request):
        async def gen():
            yield sse_dict("snapshot", {
                "engines": sup.snapshots(with_caps=True),
                "jobs": jobs.active_snapshots(),
            })
            async for event, data in events.subscribe():
                if await request.is_disconnected():
                    break
                yield sse_dict(event, data)
        return EventSourceResponse(gen(), ping=15)

    # ---- generation -------------------------------------------------------
    @r.post("/generate", status_code=202)
    async def generate(request: Request):
        body = await request.json()
        engine_id = body.get("engine") or ""
        text = (body.get("text") or "").strip()
        if engine_id not in sup.engines:
            return PlainTextResponse(f"unknown engine: {engine_id}", status_code=404)
        if not text:
            return PlainTextResponse("empty text", status_code=400)
        job = jobs.submit(engine_id, text, dict(body.get("params") or {}),
                          body.get("voice_id") or None,
                          body.get("response_format") or "wav")
        return JSONResponse({"job_id": job.id}, status_code=202)

    @r.post("/engines/{engine_id}/test", status_code=202)
    async def engine_test(engine_id: str, request: Request):
        """One-click test that waits for live capabilities before choosing a mode.

        Clone-only engines cannot be tested until a worker has declared its
        capabilities.  Keeping the decision here prevents a cold browser
        snapshot from submitting a doomed no-reference job.
        """
        eng = _engine_or_404(engine_id)
        body = await request.json()
        text = (body.get("text") or "").strip()
        if not text:
            return PlainTextResponse("empty text", status_code=400)
        try:
            await eng.ensure_ready()
        except RuntimeError as exc:
            return PlainTextResponse(str(exc), status_code=409)
        if await request.is_disconnected():
            return PlainTextResponse("test request cancelled", status_code=499)

        caps = eng.capabilities or {}
        modes = caps.get("voice_modes") or []
        usable_modes = set(modes) & {"preset_list", "description", "reference_audio"}
        params = {
            str(spec["name"]): spec["default"]
            for spec in caps.get("params") or []
            if isinstance(spec, dict) and spec.get("name") and spec.get("default") is not None
        }
        has_presets = "preset_list" in modes and bool(caps.get("voices"))
        clone_only = usable_modes == {"reference_audio"}
        voice_id = None
        if has_presets:
            params["voice"] = caps["voices"][0]["id"]
        elif clone_only:
            rows = db.query("SELECT * FROM voices ORDER BY created_at DESC")
            voice = next((row for row in rows if row["transcript"]), None)
            voice = voice or (rows[0] if rows else None)
            if not voice:
                return PlainTextResponse(
                    f"{eng.m.title} needs a saved reference voice to test",
                    status_code=409)
            if caps.get("requires_ref_text") and not voice["transcript"]:
                return PlainTextResponse(
                    f"{eng.m.title} needs a reference voice with a transcript to test",
                    status_code=409)
            voice_id = voice["id"]

        if await request.is_disconnected():
            return PlainTextResponse("test request cancelled", status_code=499)
        job = jobs.submit(engine_id, text, params, voice_id,
                          body.get("response_format") or "wav")
        return JSONResponse({"job_id": job.id}, status_code=202)

    @r.get("/jobs/{job_id}")
    async def job_get(job_id: str):
        job = jobs.jobs.get(job_id)
        if not job:
            return PlainTextResponse("unknown job", status_code=404)
        return job.snapshot()

    @r.post("/jobs/{job_id}/cancel")
    async def job_cancel(job_id: str):
        return {"ok": jobs.cancel(job_id)}

    @r.get("/jobs/{job_id}/audio")
    async def job_audio(job_id: str, download: bool = False):
        row = db.one("SELECT * FROM history WHERE id=?", (job_id,))
        if not row or not Path(row["path"]).exists():
            return PlainTextResponse("no audio for this job", status_code=404)
        media = "audio/mpeg" if row["format"] == "mp3" else "audio/wav"
        fname = f"{row['engine']}-{job_id}.{row['format']}"
        return FileResponse(row["path"], media_type=media,
                            filename=fname if download else None)

    # ---- voices -----------------------------------------------------------
    @r.get("/voices")
    async def voices_list():
        return db.query("SELECT * FROM voices ORDER BY created_at DESC")

    async def _read_upload_limited(file: UploadFile) -> bytes | None:
        limit = cfg.max_upload_mb * 1024 * 1024
        data = bytearray()
        while chunk := await file.read(1024 * 1024):
            data.extend(chunk)
            if len(data) > limit:
                return None
        return bytes(data)

    def _normalize_voice(data: bytes, out: Path) -> dict:
        from .audio import normalize_upload
        try:
            return normalize_upload(data, out)
        except RuntimeError:
            out.unlink(missing_ok=True)
            raise

    @r.post("/voices", status_code=201)
    async def voice_upload(file: UploadFile = File(...),
                           name: str = Form(...),
                           transcript: Optional[str] = Form(None)):
        data = await _read_upload_limited(file)
        if data is None:
            return PlainTextResponse(
                f"upload too large (>{cfg.max_upload_mb}MB)", status_code=413)
        vid = uuid.uuid4().hex[:12]
        out = jobs.voices_dir / f"{vid}.wav"
        try:
            meta = _normalize_voice(data, out)
        except RuntimeError as exc:
            return PlainTextResponse(f"cannot decode audio: {exc}", status_code=422)
        import json as _json
        try:
            db.execute(
                "INSERT INTO voices (id, created_at, name, transcript,"
                " duration, sample_rate, path, size, warnings)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (vid, datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds"),
                 name.strip() or vid, (transcript or "").strip() or None,
                 meta["duration"], meta["sample_rate"], str(out), meta["size"],
                 _json.dumps(meta["warnings"], ensure_ascii=False) if meta["warnings"] else None))
        except Exception:
            out.unlink(missing_ok=True)
            raise
        events.publish("voices_changed", {"id": vid})
        return {"voice_id": vid, **meta}

    @r.post("/history/{item_id}/save_voice", status_code=201)
    async def history_save_voice(item_id: str, request: Request):
        """Turn a finished generation into a reference voice."""
        row = db.one("SELECT * FROM history WHERE id=?", (item_id,))
        if not row or not Path(row["path"]).exists():
            return PlainTextResponse("not found", status_code=404)
        body = await request.json()
        import json as _json
        vid = uuid.uuid4().hex[:12]
        out = jobs.voices_dir / f"{vid}.wav"
        try:
            meta = _normalize_voice(Path(row["path"]).read_bytes(), out)
        except RuntimeError as exc:
            return PlainTextResponse(f"cannot decode audio: {exc}", status_code=422)
        name = (body.get("name") or "").strip() or f"{row['engine']} take {item_id[:6]}"
        transcript = (body.get("transcript") or row["text"] or "").strip() or None
        try:
            db.execute(
                "INSERT INTO voices (id, created_at, name, transcript,"
                " duration, sample_rate, path, size, warnings)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (vid, datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds"),
                 name, transcript, meta["duration"], meta["sample_rate"], str(out), meta["size"],
                 _json.dumps(meta["warnings"], ensure_ascii=False) if meta["warnings"] else None))
        except Exception:
            out.unlink(missing_ok=True)
            raise
        events.publish("voices_changed", {"id": vid})
        return {"voice_id": vid, **meta}

    @r.delete("/voices/{voice_id}")
    async def voice_delete(voice_id: str):
        row = db.one("SELECT * FROM voices WHERE id=?", (voice_id,))
        if not row:
            return PlainTextResponse("unknown voice", status_code=404)
        Path(row["path"]).unlink(missing_ok=True)
        db.execute("DELETE FROM voices WHERE id=?", (voice_id,))
        events.publish("voices_changed", {"id": voice_id})
        return {"ok": True}

    @r.get("/voices/{voice_id}/audio")
    async def voice_audio(voice_id: str):
        row = db.one("SELECT * FROM voices WHERE id=?", (voice_id,))
        if not row or not Path(row["path"]).exists():
            return PlainTextResponse("unknown voice", status_code=404)
        return FileResponse(row["path"], media_type="audio/wav")

    # ---- history ------------------------------------------------------------
    @r.get("/history")
    async def history_list(limit: int = 50, offset: int = 0):
        """One page of history plus the total, so clients can page through it."""
        limit = max(1, min(int(limit), 200))
        offset = max(0, int(offset))
        items = db.query(
            "SELECT id, created_at, engine, substr(text,1,120) AS text_preview,"
            " length(text) AS text_len, voice_mode, voice, voice_id, params,"
            " format, duration, rtf, sample_rate, size"
            " FROM history ORDER BY created_at DESC LIMIT ? OFFSET ?",
            (limit, offset))
        total = db.one("SELECT COUNT(*) AS n FROM history")["n"]
        return {"items": items, "total": total, "offset": offset, "limit": limit}

    @r.get("/history/{item_id}")
    async def history_get(item_id: str):
        row = db.one("SELECT * FROM history WHERE id=?", (item_id,))
        if not row:
            return PlainTextResponse("not found", status_code=404)
        return row

    @r.get("/history/{item_id}/audio")
    async def history_audio(item_id: str, download: bool = False):
        return await job_audio(item_id, download)

    @r.delete("/history/{item_id}")
    async def history_delete(item_id: str):
        row = db.one("SELECT * FROM history WHERE id=?", (item_id,))
        if not row:
            return PlainTextResponse("not found", status_code=404)
        Path(row["path"]).unlink(missing_ok=True)
        db.execute("DELETE FROM history WHERE id=?", (item_id,))
        return {"ok": True}

    # ---- config ------------------------------------------------------------
    @r.get("/config")
    async def config_get():
        # auth_token itself is never echoed — only whether it is in force.
        return {"hub": {"host": cfg.host, "port": cfg.port,
                        "data_dir": cfg.data_dir,
                        "retention_days": cfg.retention_days,
                        "max_upload_mb": cfg.max_upload_mb},
                "auth_required": bool(cfg.auth_token),
                "engines": cfg.engines}

    @r.put("/config")
    async def config_put(request: Request):
        body = await request.json()
        hub = body.get("hub") or {}
        if not isinstance(hub, dict):
            return PlainTextResponse("hub must be an object", status_code=422)
        # Validate everything before touching cfg: a half-applied config that
        # then fails to save would leave the hub disagreeing with its own file.
        parsed: dict = {}
        for k in ("host", "data_dir"):
            if k not in hub:
                continue
            if not isinstance(hub[k], str):
                return PlainTextResponse(f"{k} must be a string", status_code=422)
            value = hub[k].strip()
            if not value:
                return PlainTextResponse(f"{k} must not be empty", status_code=422)
            parsed[k] = value
        for k, (low, high) in C.HUB_INT_BOUNDS.items():
            if k not in hub:
                continue
            value = _whole_number(hub[k])
            if value is None:
                return PlainTextResponse(f"{k} must be a whole number", status_code=422)
            if not low <= value <= high:
                return PlainTextResponse(
                    f"{k} must be between {low} and {high}", status_code=422)
            parsed[k] = value
        if "auth_token" in hub:
            # Rotating the secret over the API it protects is a lockout waiting
            # to happen, and the WebUI is never shown the current value.
            return PlainTextResponse(
                "auth_token can only be changed in config.toml", status_code=422)
        engines_override = body.get("engines")
        if engines_override is not None and not isinstance(engines_override, dict):
            return PlainTextResponse("engines must be an object", status_code=422)

        for k, value in parsed.items():
            setattr(cfg, k, value)
        if isinstance(engines_override, dict):
            cfg.engines = engines_override
        C.save_config(cfg)
        sup.rescan(C.scan_manifests(cfg))
        restart_required = [k for k in ("host", "port", "data_dir") if k in hub]
        return {"ok": True, "restart_required_fields": restart_required}

    return r
