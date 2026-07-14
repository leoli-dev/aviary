import asyncio
import datetime
import io
import json
import os
import socket
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
import psutil
import pytest
import soundfile as sf

from tts_hub import audio
from tts_hub import config as config_module
from tts_hub.config import EngineManifest, HubConfig
from tts_hub.db import DB
from tts_hub.events import Broadcaster
from tts_hub.jobs import Job, JobManager, chunk_text
from tts_hub.main import create_app
from tts_hub.supervisor import EngineProc, Supervisor, missing_brew_dependencies


def test_chunk_text_preserves_sentence_boundary_and_honors_limit():
    chunks = chunk_text("Hello there. Nice to meet you.", 18)
    assert chunks == ["Hello there.", "Nice to meet you."]
    assert all(len(chunk) <= 18 for chunk in chunks)

    chunks = chunk_text("Short. abcdefghijklmnopqrstuvwxyz0123456789", 12)
    assert all(len(chunk) <= 12 for chunk in chunks)
    assert chunks[0] == "Short."


def test_prune_history_removes_only_managed_generated_audio(tmp_path: Path):
    for name in ("audio", "voices", "logs", "run", "capabilities"):
        (tmp_path / name).mkdir()
    db = DB(tmp_path / "hub.db")
    jobs = JobManager(None, db, Broadcaster(), tmp_path)
    old = (datetime.datetime.now(datetime.UTC) - datetime.timedelta(days=3)).isoformat()
    managed = tmp_path / "audio" / "old.wav"
    managed.write_bytes(b"audio")
    outside = tmp_path / "outside.wav"
    outside.write_bytes(b"keep")
    for item_id, path in (("managed", managed), ("outside", outside)):
        db.execute(
            "INSERT INTO history (id, created_at, engine, text, path) VALUES (?,?,?,?,?)",
            (item_id, old, "fake", "test", str(path)),
        )

    assert jobs.prune_history(1) == 2
    assert not managed.exists()
    assert outside.exists()
    assert db.query("SELECT id FROM history") == []


def test_brew_preflight_reports_only_missing_dependencies(monkeypatch):
    monkeypatch.setattr("tts_hub.supervisor.shutil.which",
                        lambda name: "/opt/homebrew/bin/cmake" if name == "cmake" else None)
    assert missing_brew_dependencies(["cmake", "mecab"]) == ["mecab"]


def test_ensure_ready_restarts_after_stopping_state(tmp_path: Path):
    for name in ("audio", "voices", "logs", "run", "capabilities"):
        (tmp_path / name).mkdir()
    manifest = EngineManifest(
        id="fake", name="fake", title="Fake", port=5099, backend="fake",
        python="3.12", module="adapter:Engine", dir=tmp_path,
    )
    engine = EngineProc(manifest, HubConfig(data_dir=str(tmp_path)), Broadcaster())
    engine.status = "stopping"

    async def scenario():
        async def finish_stop():
            await asyncio.sleep(0.01)
            engine.status = "stopped"

        async def start():
            engine.status = "ready"

        engine.start = start
        await asyncio.gather(engine.ensure_ready(), finish_stop())

    asyncio.run(scenario())
    assert engine.status == "ready"


def test_job_failure_after_wav_write_cleans_every_artifact(tmp_path: Path, monkeypatch):
    for name in ("audio", "voices", "logs", "run", "capabilities"):
        (tmp_path / name).mkdir()
    db = DB(tmp_path / "hub.db")

    class ReadyEngine:
        status = "ready"
        capabilities = {}
        base_url = "http://fake"
        last_rtf = None

        def touch(self):
            pass

        def snapshot(self):
            return {}

    class SupervisorStub:
        engines = {"fake": ReadyEngine()}

    class Response:
        status_code = 200

        def __init__(self):
            payload = io.BytesIO()
            sf.write(payload, np.zeros(64, dtype=np.float32), 24000, format="WAV")
            self.content = payload.getvalue()

    class Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def post(self, *_args, **_kwargs):
            return Response()

    jobs = JobManager(SupervisorStub(), db, Broadcaster(), tmp_path)
    monkeypatch.setattr("tts_hub.jobs.httpx.AsyncClient", lambda **_: Client())

    def write_then_fail(path, *_):
        path.write_bytes(b"partial")
        raise RuntimeError("disk full")

    monkeypatch.setattr("tts_hub.jobs.A.write_wav", write_then_fail)
    job = Job("fake", "hello", {}, None, "wav")
    asyncio.run(jobs._run(job))
    assert job.status == "error"
    assert list((tmp_path / "audio").iterdir()) == []
    assert db.query("SELECT id FROM history") == []


def test_orphan_cleanup_never_kills_an_unrelated_reused_pid(tmp_path: Path, monkeypatch):
    for name in ("audio", "voices", "logs", "run", "capabilities"):
        (tmp_path / name).mkdir()
    manifest = EngineManifest(
        id="fake", name="fake", title="Fake", port=5099, backend="fake",
        python="3.12", module="adapter:Engine", dir=tmp_path,
    )
    supervisor = Supervisor({"fake": manifest}, HubConfig(data_dir=str(tmp_path)), Broadcaster())
    proc = psutil.Process(os.getpid())
    pid_file = tmp_path / "run" / "fake.pid"
    pid_file.write_text(json.dumps({
        "pid": os.getpid(), "engine_id": "fake", "create_time": proc.create_time(),
    }))
    killed = []
    monkeypatch.setattr("tts_hub.supervisor.os.killpg", lambda *args: killed.append(args))

    supervisor.cleanup_orphans()
    assert killed == []
    assert not pid_file.exists()


def test_fake_engine_cold_start_direct_clone_and_idle_wake_round_trip(tmp_path: Path):
    source = Path(__file__).resolve().parents[2] / "engines" / "fake"
    if not (source / ".venv").exists():
        pytest.skip("Fake engine virtual environment is not installed")
    engine_dir = tmp_path / "fake"
    engine_dir.mkdir()
    for name in ("adapter.py", "pyproject.toml", "uv.lock", ".venv"):
        engine_dir.joinpath(name).symlink_to(
            source / name, target_is_directory=(name == ".venv"))
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]

    for name in ("audio", "voices", "logs", "run", "capabilities"):
        (tmp_path / name).mkdir()
    manifest = EngineManifest(
        id="fake", name="fake", title="Fake", port=port, backend="fake",
        python="3.12", module="adapter:FakeEngine", dir=engine_dir,
    )
    cfg = HubConfig(data_dir=str(tmp_path))
    events = Broadcaster()
    engine = EngineProc(manifest, cfg, events)
    db = DB(tmp_path / "hub.db")
    jobs = JobManager(SimpleNamespace(engines={"fake": engine}), db, events, tmp_path)

    async def scenario():
        try:
            await engine.ensure_ready()
            job = jobs.submit("fake", "A real fake-engine smoke test.", {}, None, "wav")
            await job.task
            assert job.status == "done", job.error
            row = db.one("SELECT path FROM history WHERE id=?", (job.id,))
            assert row and Path(row["path"]).exists()

            ref_path = tmp_path / "voices" / "reference.wav"
            sf.write(ref_path, np.zeros(2400, dtype=np.float32), 24000, format="WAV")
            db.execute(
                "INSERT INTO voices (id, created_at, name, transcript, duration,"
                " sample_rate, path, size) VALUES (?,?,?,?,?,?,?,?)",
                ("reference", datetime.datetime.now(datetime.UTC).isoformat(), "Reference",
                 "reference clip", 0.1, 24000, str(ref_path), ref_path.stat().st_size),
            )
            clone = jobs.submit("fake", "Clone smoke test.", {}, "reference", "wav")
            await clone.task
            assert clone.status == "done", clone.error

            original_kill = engine._kill_quietly

            async def delayed_kill():
                await asyncio.sleep(0.2)
                await original_kill()

            engine._kill_quietly = delayed_kill
            stop_task = asyncio.create_task(engine.stop())
            while engine.status != "stopping":
                await asyncio.sleep(0.01)
            wake = jobs.submit("fake", "Wake during idle unload.", {}, None, "wav")
            await stop_task
            await wake.task
            assert wake.status == "done", wake.error
        finally:
            await engine.stop()

    asyncio.run(scenario())
    assert not (tmp_path / "run" / "fake.pid").exists()


def test_api_enforces_actual_upload_size_and_reports_restart_fields(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text("[hub]\nmax_upload_mb = 1\ndata_dir = 'data'\n")
    app = create_app()
    with TestClient(app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-cache"

        too_large = b"x" * (1024 * 1024 + 1)
        response = client.post("/api/voices", data={"name": "oversized"}, files={
            "file": ("voice.wav", too_large, "audio/wav"),
        })
        assert response.status_code == 413

        response = client.put("/api/config", json={"hub": {"data_dir": "other"}})
        assert response.json()["restart_required_fields"] == ["data_dir"]


def test_history_save_voice_returns_422_for_undecodable_audio(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text("[hub]\ndata_dir = 'data'\n")
    app = create_app()
    source = tmp_path / "source.wav"
    source.write_bytes(b"not audio")
    app.state.db.execute(
        "INSERT INTO history (id, created_at, engine, text, path) VALUES (?,?,?,?,?)",
        ("bad-audio", datetime.datetime.now(datetime.UTC).isoformat(), "fake", "test", str(source)),
    )

    def undecodable(_, __):
        raise RuntimeError("bad audio")

    monkeypatch.setattr(audio, "normalize_upload", undecodable)
    with TestClient(app) as client:
        response = client.post("/api/history/bad-audio/save_voice", json={})
    assert response.status_code == 422
    assert list((tmp_path / "data" / "voices").glob("*.wav")) == []
