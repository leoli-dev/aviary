"""Guards for scripts/export_openapi.py, the source of docs/api/."""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _load_exporter():
    spec = importlib.util.spec_from_file_location(
        "aviary_export_openapi", ROOT / "scripts" / "export_openapi.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


exporter = _load_exporter()


def test_every_engine_directory_is_exported():
    exported = {d.name for d in exporter.engine_dirs()}
    on_disk = {d.name for d in (ROOT / "engines").iterdir()
               if d.is_dir() and (d / "engine.toml").exists()}
    assert exported == on_disk


def test_render_is_deterministic_and_describes_the_worker_contract():
    fake = ROOT / "engines" / "fake"
    first = exporter.serialize(exporter.render(fake))
    second = exporter.serialize(exporter.render(fake))
    assert first == second, "export must be byte-stable to be drift-checkable"

    doc = json.loads(first)
    assert set(doc["paths"]) >= {"/", "/capabilities", "/v1/audio/speech", "/clone"}


@pytest.mark.parametrize("engine_id", sorted(
    d.name for d in (ROOT / "engines").iterdir()
    if d.is_dir() and (d / "engine.toml").exists()))
def test_committed_docs_match_the_adapters(engine_id: str):
    committed = ROOT / "docs" / "api" / f"{engine_id}.openapi.json"
    assert committed.exists(), f"missing docs/api/{engine_id}.openapi.json"
    fresh = exporter.serialize(exporter.render(ROOT / "engines" / engine_id))
    assert committed.read_text() == fresh, (
        "docs/api is stale — run: uv run --project hub python scripts/export_openapi.py")
