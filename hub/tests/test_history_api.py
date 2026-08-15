"""GET /api/history pages through the whole table instead of capping at 100."""
from __future__ import annotations

import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tts_hub import config as config_module
from tts_hub.main import create_app


@pytest.fixture
def client(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text("[hub]\ndata_dir = 'data'\n")
    app = create_app()
    base = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)
    for index in range(130):
        app.state.db.execute(
            "INSERT INTO history (id, created_at, engine, text, path)"
            " VALUES (?,?,?,?,?)",
            (f"item{index:03d}", (base + datetime.timedelta(minutes=index)).isoformat(),
             "fake", f"line {index}", str(tmp_path / f"{index}.wav")))
    with TestClient(app) as test_client:
        yield test_client


def test_first_page_reports_the_full_total(client):
    page = client.get("/api/history?limit=100").json()
    assert len(page["items"]) == 100
    assert page["total"] == 130
    assert page["offset"] == 0
    assert page["items"][0]["id"] == "item129"   # newest first


def test_the_remaining_rows_are_reachable_by_offset(client):
    page = client.get("/api/history?limit=100&offset=100").json()
    assert len(page["items"]) == 30
    assert page["total"] == 130
    assert page["items"][0]["id"] == "item029"
    assert page["items"][-1]["id"] == "item000"


def test_paging_covers_every_row_exactly_once(client):
    seen = []
    offset = 0
    while True:
        page = client.get(f"/api/history?limit=50&offset={offset}").json()
        seen.extend(item["id"] for item in page["items"])
        offset += len(page["items"])
        if offset >= page["total"]:
            break
    assert len(seen) == len(set(seen)) == 130


@pytest.mark.parametrize("query, expected_limit", [
    ("limit=0", 1), ("limit=-5", 1), ("limit=9999", 200),
])
def test_limit_is_clamped_to_a_sane_range(client, query, expected_limit):
    page = client.get(f"/api/history?{query}").json()
    assert page["limit"] == expected_limit
    assert len(page["items"]) == min(expected_limit, 130)


def test_a_negative_offset_falls_back_to_the_first_page(client):
    page = client.get("/api/history?offset=-10").json()
    assert page["offset"] == 0
    assert page["items"][0]["id"] == "item129"


def test_deleting_a_row_lowers_the_total(client):
    assert client.delete("/api/history/item129").status_code == 200
    assert client.get("/api/history").json()["total"] == 129
