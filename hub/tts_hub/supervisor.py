"""Per-engine worker process supervision.

Lifecycle: stopped -> installing (uv sync, first run only) -> starting
(process spawned, model loading, port not answering yet) -> ready ->
stopping -> stopped | error.

Workers are spawned in their own process group (uv run exec()s python, so
killing the group kills everything). Orphans from a crashed hub are cleaned
up at startup via pid files in data/run/.
"""
from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import shutil
import signal
import time
from collections import deque
from pathlib import Path

import httpx
import psutil

from .aio import spawn
from .config import EngineManifest, HubConfig
from .events import Broadcaster

log = logging.getLogger("hub.supervisor")

HEALTH_TIMEOUT_S = 900   # model load can take minutes on first download
LOG_RING = 400
CAPS_CACHE_SCHEMA = 1


def missing_brew_dependencies(dependencies: list) -> list[str]:
    """Return manifest-declared executables absent from PATH."""
    return [str(dep) for dep in dependencies if not shutil.which(str(dep))]


class EngineProc:
    def __init__(self, manifest: EngineManifest, cfg: HubConfig,
                 events: Broadcaster):
        self.m = manifest
        self.cfg = cfg
        self.events = events
        self.status = "stopped"
        self.error: str | None = None
        self.proc: asyncio.subprocess.Process | None = None
        self.started_at: float | None = None
        self.rss: int = 0
        self.last_rtf: float | None = None
        self.last_used: float = 0.0
        self.capabilities: dict | None = None
        self.log_ring: deque[str] = deque(maxlen=LOG_RING)
        self.log_subs: set[asyncio.Queue] = set()
        self._lock = asyncio.Lock()
        self._tasks: list[asyncio.Task] = []
        self.log_file = cfg.data_path / "logs" / f"{manifest.id}.log"
        self._load_cached_capabilities()

    @property
    def _caps_cache_path(self) -> Path:
        return self.cfg.data_path / "capabilities" / f"{self.m.id}.json"

    def _caps_fingerprint(self) -> str:
        """Fingerprint the local adapter contract without importing its venv."""
        module_name = self.m.module.split(":", 1)[0].replace(".", "/")
        sources = (self.m.dir / "engine.toml", self.m.dir / f"{module_name}.py")
        digest = hashlib.sha256()
        for source in sources:
            try:
                digest.update(source.read_bytes())
            except OSError:
                digest.update(str(source).encode())
            digest.update(b"\0")
        return digest.hexdigest()

    def _load_cached_capabilities(self) -> None:
        path = self._caps_cache_path
        if not path.exists():
            return
        try:
            cached = json.loads(path.read_text())
            caps = cached["capabilities"]
            if (cached.get("schema_version") != CAPS_CACHE_SCHEMA
                    or cached.get("engine_id") != self.m.id
                    or cached.get("fingerprint") != self._caps_fingerprint()
                    or not isinstance(caps, dict)):
                raise ValueError("stale or invalid capability cache")
            self.capabilities = caps
            log.info("loaded cached capabilities for %s", self.m.id)
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
            log.warning("ignoring capability cache for %s: %s", self.m.id, exc)

    def _persist_capabilities(self) -> None:
        if not isinstance(self.capabilities, dict):
            return
        path = self._caps_cache_path
        doc = {
            "schema_version": CAPS_CACHE_SCHEMA,
            "engine_id": self.m.id,
            "fingerprint": self._caps_fingerprint(),
            "cached_at": time.time(),
            "capabilities": self.capabilities,
        }
        tmp = path.with_suffix(".tmp")
        try:
            tmp.write_text(json.dumps(doc, ensure_ascii=False, sort_keys=True))
            os.replace(tmp, path)
        except OSError as exc:
            log.warning("could not persist capabilities for %s: %s", self.m.id, exc)
            with contextlib.suppress(OSError):
                tmp.unlink()

    def refresh_manifest(self, manifest: EngineManifest) -> None:
        """Refresh stopped-engine metadata and reload its matching cache."""
        self.m = manifest
        self.capabilities = None
        self._load_cached_capabilities()

    # ---- public snapshot -------------------------------------------------
    def snapshot(self, with_caps: bool = True) -> dict:
        d = {
            "id": self.m.id, "name": self.m.name, "title": self.m.title,
            "port": self.m.port, "backend": self.m.backend,
            "python": self.m.python, "status": self.status,
            "error": self.error,
            "pid": self.proc.pid if self.proc else None,
            "rss": self.rss,
            "uptime": round(time.time() - self.started_at) if self.started_at and self.status == "ready" else None,
            "last_rtf": self.last_rtf,
            "autostart": self.m.autostart,
            "idle_unload_min": self.m.idle_unload_min,
            "enabled": self.m.enabled,
        }
        if with_caps:
            d["capabilities"] = self.capabilities
        return d

    def _set_status(self, status: str, error: str | None = None):
        self.status = status
        self.error = error
        self.events.publish("engine", self.snapshot())

    # ---- logging ---------------------------------------------------------
    def _log_line(self, line: str):
        line = line.rstrip("\n")
        if not line:
            return
        stamped = f"{time.strftime('%H:%M:%S')} {line}"
        self.log_ring.append(stamped)
        try:
            with self.log_file.open("a") as f:
                f.write(stamped + "\n")
        except OSError:
            pass
        for q in list(self.log_subs):
            with contextlib.suppress(asyncio.QueueFull):
                q.put_nowait(stamped)

    async def _pump_logs(self):
        assert self.proc and self.proc.stdout
        while True:
            raw = await self.proc.stdout.readline()
            if not raw:
                break
            self._log_line(raw.decode("utf-8", "replace"))

    # ---- lifecycle -------------------------------------------------------
    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.m.port}"

    def touch(self):
        self.last_used = time.time()

    async def start(self):
        async with self._lock:
            if not self.m.enabled:
                self._set_status("error", "engine is disabled — enable it first")
                return
            if self.status in ("installing", "starting", "ready", "stopping"):
                return
            self.log_ring.clear()
            try:
                await self._start_inner()
            except Exception as exc:
                log.exception("start %s failed", self.m.id)
                self._log_line(f"[hub] start failed: {exc}")
                await self._kill_quietly()
                self._set_status("error", str(exc)[:500])

    async def _start_inner(self):
        m = self.m
        if not (m.dir / ".venv").exists():
            missing = missing_brew_dependencies(m.install_brew)
            if missing:
                command = "brew install " + " ".join(missing)
                self._log_line(f"[hub] missing system dependencies: {', '.join(missing)}")
                raise RuntimeError(f"missing system dependency; run: {command}")
            self._set_status("installing")
            self._log_line(f"[hub] uv sync (python {m.python}) ...")
            sync = await asyncio.create_subprocess_exec(
                "uv", "sync", "--python", m.python, cwd=m.dir,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
            out, _ = await sync.communicate()
            for ln in out.decode("utf-8", "replace").splitlines()[-30:]:
                self._log_line(f"[uv] {ln}")
            if sync.returncode != 0:
                raise RuntimeError(f"uv sync failed (exit {sync.returncode})")
            # One-time post-install steps from the manifest (dictionary
            # downloads etc.), run inside the fresh venv.
            for cmd in m.install_post:
                self._log_line(f"[hub] post-install: {cmd}")
                post = await asyncio.create_subprocess_exec(
                    "uv", "run", "--no-sync", "--", "sh", "-c", cmd,
                    cwd=m.dir,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.STDOUT)
                out, _ = await post.communicate()
                for ln in out.decode("utf-8", "replace").splitlines()[-10:]:
                    self._log_line(f"[post] {ln}")
                if post.returncode != 0:
                    raise RuntimeError(f"post-install failed: {cmd}")

        self._set_status("starting")
        env = {**os.environ, **{k: str(v) for k, v in m.env.items()},
               "TTS_HUB_ENGINE_MODULE": m.module,
               "TTS_HUB_HOST": "127.0.0.1",
               "TTS_HUB_PORT": str(m.port),
               "PYTHONUNBUFFERED": "1"}
        self._log_line(f"[hub] spawning worker on :{m.port} ({m.module})")
        self.proc = await asyncio.create_subprocess_exec(
            "uv", "run", "--no-sync", "python", "-m", "tts_hub_sdk.run",
            cwd=m.dir, env=env, start_new_session=True,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        self.started_at = time.time()
        pid_doc = {"pid": self.proc.pid, "engine_id": m.id}
        with contextlib.suppress(psutil.Error):
            pid_doc["create_time"] = psutil.Process(self.proc.pid).create_time()
        (self.cfg.data_path / "run" / f"{m.id}.pid").write_text(json.dumps(pid_doc))
        self._tasks = [asyncio.create_task(self._pump_logs()),
                       asyncio.create_task(self._await_ready()),
                       asyncio.create_task(self._watch_exit())]

    async def _await_ready(self):
        deadline = time.time() + HEALTH_TIMEOUT_S
        async with httpx.AsyncClient(timeout=2.0) as client:
            while time.time() < deadline and self.status == "starting":
                try:
                    r = await client.get(self.base_url + "/")
                    if r.status_code < 300:
                        caps = await client.get(self.base_url + "/capabilities")
                        self.capabilities = caps.json() if caps.status_code == 200 else {}
                        self._persist_capabilities()
                        self.touch()
                        self._log_line("[hub] worker healthy; engine ready")
                        self._set_status("ready")
                        return
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.5)
        if self.status == "starting":
            self._log_line("[hub] health check timed out")
            await self.stop(error="health check timed out")

    async def ensure_ready(self) -> None:
        """Start the worker if needed and wait until its capabilities are live."""
        deadline = time.time() + HEALTH_TIMEOUT_S
        attempted_start = False
        while time.time() < deadline:
            if self.status == "ready":
                return
            if self.status == "error" and attempted_start:
                raise RuntimeError(self.error or f"engine {self.m.id} failed to start")
            if self.status in ("stopped", "error"):
                await self.start()
                attempted_start = True
                if self.status == "error":
                    raise RuntimeError(self.error or f"engine {self.m.id} failed to start")
            # A request arriving during idle unload must wait for the process
            # group to exit, then start it again on the next loop iteration.
            await asyncio.sleep(0.25)
        raise RuntimeError(self.error or f"engine {self.m.id} failed to start ({self.status})")

    async def _watch_exit(self):
        assert self.proc
        code = await self.proc.wait()
        (self.cfg.data_path / "run" / f"{self.m.id}.pid").unlink(missing_ok=True)
        if self.status in ("starting", "ready"):
            self._log_line(f"[hub] worker exited unexpectedly (code {code})")
            self.proc = None
            self.started_at = None
            self.rss = 0
            self._set_status("error", f"worker exited (code {code})")

    async def _kill_quietly(self):
        if not self.proc:
            return
        pid = self.proc.pid
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(pid, signal.SIGTERM)
        try:
            await asyncio.wait_for(self.proc.wait(), timeout=8)
        except asyncio.TimeoutError:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(pid, signal.SIGKILL)
            await self.proc.wait()
        self.proc = None
        self.started_at = None
        self.rss = 0
        (self.cfg.data_path / "run" / f"{self.m.id}.pid").unlink(missing_ok=True)

    async def stop(self, error: str | None = None):
        async with self._lock:
            if self.status in ("stopped", "error") and not self.proc:
                if error:
                    self._set_status("error", error)
                return
            self._set_status("stopping")
            for t in self._tasks:
                if t is not asyncio.current_task():
                    t.cancel()
            self._tasks = []
            await self._kill_quietly()
            self._log_line("[hub] worker stopped")
            self._set_status("error" if error else "stopped", error)

    def poll_rss(self) -> None:
        """Refresh RSS of the worker process tree (called by supervisor loop)."""
        if not self.proc or self.status not in ("starting", "ready"):
            self.rss = 0
            return
        try:
            p = psutil.Process(self.proc.pid)
            self.rss = p.memory_info().rss + sum(
                c.memory_info().rss for c in p.children(recursive=True))
        except psutil.Error:
            pass


class Supervisor:
    def __init__(self, manifests: dict[str, EngineManifest], cfg: HubConfig,
                 events: Broadcaster):
        self.cfg = cfg
        self.events = events
        self.engines: dict[str, EngineProc] = {
            mid: EngineProc(m, cfg, events) for mid, m in manifests.items()}
        self._bg: asyncio.Task | None = None

    def rescan(self, manifests: dict[str, EngineManifest]):
        """Adopt new/changed manifests without touching running workers."""
        for mid, m in manifests.items():
            if mid in self.engines:
                cur = self.engines[mid]
                if cur.status in ("stopped", "error"):
                    cur.refresh_manifest(m)
                else:  # running: only refresh settings that apply live
                    cur.m.autostart = m.autostart
                    cur.m.idle_unload_min = m.idle_unload_min
                    cur.m.enabled = m.enabled
                    if not m.enabled:
                        spawn(cur.stop(), name=f"rescan-disable:{mid}")
                self.events.publish("engine", cur.snapshot())
            else:
                self.engines[mid] = EngineProc(m, self.cfg, self.events)
                self.events.publish("engine", self.engines[mid].snapshot())
        for mid in [k for k in self.engines if k not in manifests]:
            if self.engines[mid].status in ("stopped", "error"):
                gone = self.engines.pop(mid)
                self.events.publish("engine_removed", {"id": gone.m.id})

    def cleanup_orphans(self):
        run_dir = self.cfg.data_path / "run"
        for pf in run_dir.glob("*.pid"):
            try:
                raw = json.loads(pf.read_text())
                if not isinstance(raw, dict):
                    raise ValueError("pid metadata is not an object")
                pid = int(raw["pid"])
                create_time = float(raw["create_time"])
                engine_id = str(raw["engine_id"])
            except (OSError, ValueError, TypeError, KeyError, json.JSONDecodeError):
                # Legacy pid-only files cannot prove process identity and are
                # therefore never killed solely from a recycled PID.
                log.warning("discarding unverifiable stale pid file %s", pf)
                pf.unlink(missing_ok=True)
                continue
            try:
                proc = psutil.Process(pid)
                expected = self.engines.get(engine_id)
                cmdline = " ".join(proc.cmdline())
                is_worker = "tts_hub_sdk.run" in cmdline
                is_expected_cwd = expected and Path(proc.cwd()).resolve() == expected.m.dir.resolve()
                is_same_process = abs(proc.create_time() - create_time) < 0.01
                is_group_leader = os.getpgid(pid) == pid
                if is_worker and is_expected_cwd and is_same_process and is_group_leader:
                    log.warning("killing orphan worker pgid %s (%s)", pid, engine_id)
                    os.killpg(pid, signal.SIGKILL)
                else:
                    log.warning("refusing to kill unverified pid %s from %s", pid, pf)
            except (psutil.Error, ProcessLookupError, PermissionError, OSError):
                pass
            pf.unlink(missing_ok=True)

    async def startup(self):
        self.cleanup_orphans()
        self._bg = asyncio.create_task(self._housekeeping())
        for e in self.engines.values():
            if e.m.autostart:
                spawn(e.start(), name=f"autostart:{e.m.id}")

    async def shutdown(self):
        if self._bg:
            self._bg.cancel()
        await asyncio.gather(*(e.stop() for e in self.engines.values()),
                             return_exceptions=True)

    async def _housekeeping(self):
        while True:
            await asyncio.sleep(3)
            now = time.time()
            for e in self.engines.values():
                prev = e.rss
                e.poll_rss()
                if e.status == "ready" and abs(e.rss - prev) > 20 * 1024 * 1024:
                    self.events.publish("engine", e.snapshot())
                idle_min = e.m.idle_unload_min
                if (e.status == "ready" and idle_min > 0
                        and now - e.last_used > idle_min * 60):
                    e._log_line(f"[hub] idle for {idle_min} min; unloading")
                    spawn(e.stop(), name=f"idle-unload:{e.m.id}")

    def snapshots(self, with_caps: bool = True) -> list[dict]:
        return [e.snapshot(with_caps) for e in self.engines.values()]
