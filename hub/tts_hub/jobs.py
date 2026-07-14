"""Generation jobs: 202 + job_id, SSE progress, hub-side text chunking.

In-process registry (dict + asyncio.Task) — single user, single machine.
The hub always asks workers for WAV, concatenates chunks itself, then
encodes the requested final format once.
"""
from __future__ import annotations

import asyncio
import contextlib
import datetime
import json
import logging
import os
import re
import time
import uuid
from pathlib import Path

import httpx

from . import audio as A
from .db import DB
from .events import Broadcaster
from .supervisor import EngineProc, Supervisor

log = logging.getLogger("hub.jobs")

SENT_SPLIT = re.compile(r"(?<=[。！？!?；;.])\s+|\n+")


def chunk_text(text: str, max_chars: int) -> list[str]:
    text = text.strip()
    if max_chars <= 0 or len(text) <= max_chars:
        return [text]
    sentences = [s.strip() for s in SENT_SPLIT.split(text) if s and s.strip()]
    chunks: list[str] = []
    cur = ""
    for s in sentences:
        while len(s) > max_chars:  # single monster sentence: hard cut
            if cur:
                chunks.append(cur)
                cur = ""
            chunks.append(s[:max_chars])
            s = s[max_chars:]
        candidate = f"{cur} {s}" if cur else s
        if len(candidate) > max_chars and cur:
            chunks.append(cur.strip())
            cur = s
        else:
            cur = candidate
    if cur.strip():
        chunks.append(cur.strip())
    return chunks or [text[:max_chars]]


class Job:
    def __init__(self, engine_id: str, text: str, params: dict,
                 voice_id: str | None, fmt: str):
        self.id = uuid.uuid4().hex[:12]
        self.engine = engine_id
        self.text = text
        self.params = params
        self.voice_id = voice_id
        self.format = fmt if fmt in ("wav", "mp3") else "wav"
        self.status = "queued"   # queued|starting_engine|running|done|error|cancelled
        self.chunks_done = 0
        self.chunks_total = 0
        self.error: str | None = None
        self.duration: float | None = None
        self.rtf: float | None = None
        self.sample_rate: int | None = None
        self.created_at = datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds")
        self.task: asyncio.Task | None = None

    def snapshot(self) -> dict:
        return {
            "id": self.id, "engine": self.engine, "status": self.status,
            "progress": (self.chunks_done / self.chunks_total) if self.chunks_total else 0,
            "chunks_done": self.chunks_done, "chunks_total": self.chunks_total,
            "text_preview": self.text[:80], "format": self.format,
            "voice_id": self.voice_id,
            "duration": self.duration, "rtf": self.rtf,
            "sample_rate": self.sample_rate,
            "error": self.error, "created_at": self.created_at,
        }


class JobManager:
    def __init__(self, supervisor: Supervisor, db: DB, events: Broadcaster,
                 data_dir: Path):
        self.sup = supervisor
        self.db = db
        self.events = events
        self.audio_dir = data_dir / "audio"
        self.voices_dir = data_dir / "voices"
        self.jobs: dict[str, Job] = {}
        self._maintenance_task: asyncio.Task | None = None

    def _publish(self, job: Job):
        self.events.publish("job", job.snapshot())

    def submit(self, engine_id: str, text: str, params: dict,
               voice_id: str | None, fmt: str) -> Job:
        job = Job(engine_id, text, params, voice_id, fmt)
        self.jobs[job.id] = job
        job.task = asyncio.create_task(self._run(job))
        if len(self.jobs) > 200:  # keep the registry bounded
            for jid in list(self.jobs)[:-100]:
                if self.jobs[jid].status in ("done", "error", "cancelled"):
                    del self.jobs[jid]
        return job

    def cancel(self, job_id: str) -> bool:
        job = self.jobs.get(job_id)
        if not job or job.status in ("done", "error", "cancelled"):
            return False
        if job.task:
            job.task.cancel()
        return True

    async def _ensure_ready(self, job: Job) -> EngineProc:
        eng = self.sup.engines.get(job.engine)
        if not eng:
            raise RuntimeError(f"unknown engine: {job.engine}")
        if eng.status != "ready":
            job.status = "starting_engine"
            self._publish(job)
            await eng.ensure_ready()
        return eng

    async def _run(self, job: Job):
        artifacts: set[Path] = set()
        committed = False

        def cleanup_artifacts():
            if committed:
                return
            for path in artifacts:
                with contextlib.suppress(OSError):
                    path.unlink()

        try:
            eng = await self._ensure_ready(job)
            caps = eng.capabilities or {}
            max_chunk = int(caps.get("max_chunk_chars") or 0)
            chunks = chunk_text(job.text, max_chunk)
            job.chunks_total = len(chunks)
            job.status = "running"
            self._publish(job)

            voice_row = None
            if job.voice_id:
                voice_row = self.db.one("SELECT * FROM voices WHERE id=?",
                                        (job.voice_id,))
                if not voice_row:
                    raise RuntimeError(f"unknown voice: {job.voice_id}")

            t0 = time.monotonic()
            parts: list = []
            async with httpx.AsyncClient(timeout=httpx.Timeout(600.0, connect=5.0)) as client:
                for chunk in chunks:
                    eng.touch()
                    if voice_row:
                        with open(voice_row["path"], "rb") as f:
                            files = {"reference_audio": ("ref.wav", f.read(), "audio/wav")}
                        data = {"text": chunk, "response_format": "wav",
                                **{k: str(v) for k, v in job.params.items()
                                   if v not in (None, "")}}
                        if voice_row["transcript"]:
                            data["prompt_text"] = voice_row["transcript"]
                        r = await client.post(eng.base_url + "/clone",
                                              data=data, files=files)
                    else:
                        body = {"input": chunk, "response_format": "wav",
                                **{k: v for k, v in job.params.items()
                                   if v not in (None, "")}}
                        r = await client.post(eng.base_url + "/v1/audio/speech",
                                              json=body)
                    if r.status_code != 200:
                        raise RuntimeError(
                            f"worker {r.status_code}: {r.text[:300]}")
                    parts.append(A.decode_wav_bytes(r.content))
                    job.chunks_done += 1
                    eng.touch()
                    self._publish(job)

            wav, sr = A.concat_wavs(parts)
            wall = time.monotonic() - t0
            job.duration = round(len(wav) / sr, 3)
            job.rtf = round(wall / job.duration, 3) if job.duration else None
            job.sample_rate = sr
            eng.last_rtf = job.rtf
            self.events.publish("engine", eng.snapshot())

            wav_path = self.audio_dir / f"{job.id}.wav"
            wav_tmp = self.audio_dir / f".{job.id}.tmp.wav"
            artifacts.add(wav_tmp)
            size = A.write_wav(wav_tmp, wav, sr)
            path = wav_path
            if job.format == "mp3":
                mp3_path = self.audio_dir / f"{job.id}.mp3"
                mp3_tmp = self.audio_dir / f".{job.id}.tmp.mp3"
                artifacts.add(mp3_tmp)
                size = A.wav_to_mp3_file(wav_tmp, mp3_tmp)
                wav_tmp.unlink(missing_ok=True)
                artifacts.discard(wav_tmp)
                os.replace(mp3_tmp, mp3_path)
                artifacts.discard(mp3_tmp)
                artifacts.add(mp3_path)
                path = mp3_path
            else:
                os.replace(wav_tmp, wav_path)
                artifacts.discard(wav_tmp)
                artifacts.add(wav_path)

            self.db.execute(
                "INSERT INTO history (id, created_at, engine, text, voice_mode,"
                " voice, voice_id, params, format, duration, rtf, sample_rate,"
                " path, size) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (job.id, job.created_at, job.engine, job.text,
                 "clone" if job.voice_id else "direct",
                 str(job.params.get("voice") or ""), job.voice_id,
                 json.dumps(job.params, ensure_ascii=False), job.format,
                 job.duration, job.rtf, sr, str(path), size))
            committed = True
            job.status = "done"
            self._publish(job)
            log.info("job %s done: %.1fs audio, rtf=%s", job.id, job.duration, job.rtf)
        except asyncio.CancelledError:
            cleanup_artifacts()
            job.status = "cancelled"
            self._publish(job)
        except Exception as exc:
            cleanup_artifacts()
            log.exception("job %s failed", job.id)
            job.status = "error"
            job.error = str(exc)[:500]
            self._publish(job)

    def active_snapshots(self) -> list[dict]:
        return [j.snapshot() for j in self.jobs.values()
                if j.status in ("queued", "starting_engine", "running")]

    def prune_history(self, retention_days: int) -> int:
        """Delete expired generated audio and its history rows.

        Retention intentionally applies to generated history only, never to
        the separately managed reference-voice library.  Stored paths are
        treated as untrusted before unlinking so a corrupted database row
        cannot delete an arbitrary file.
        """
        if retention_days <= 0:
            return 0
        cutoff = (datetime.datetime.now(datetime.UTC)
                  - datetime.timedelta(days=retention_days)).isoformat(timespec="seconds")
        rows = self.db.query("SELECT id, path FROM history WHERE created_at < ?", (cutoff,))
        root = self.audio_dir.resolve()
        removed = 0
        for row in rows:
            path = Path(row["path"])
            try:
                owned = path.resolve().is_relative_to(root)
            except OSError:
                owned = False
            if owned:
                with contextlib.suppress(OSError):
                    path.unlink()
            else:
                log.warning("retention refused to unlink history %s outside audio dir: %s",
                            row["id"], path)
            self.db.execute("DELETE FROM history WHERE id=?", (row["id"],))
            removed += 1
        if removed:
            log.info("pruned %d history item(s) older than %d day(s)", removed, retention_days)
        return removed

    async def startup(self, cfg):
        self.prune_history(cfg.retention_days)
        self._maintenance_task = asyncio.create_task(self._maintenance_loop(cfg))

    async def shutdown(self):
        if self._maintenance_task:
            self._maintenance_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._maintenance_task
            self._maintenance_task = None

    async def _maintenance_loop(self, cfg):
        while True:
            await asyncio.sleep(24 * 60 * 60)
            self.prune_history(cfg.retention_days)
