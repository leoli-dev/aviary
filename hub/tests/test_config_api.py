"""PUT /api/config rejects bad input instead of 500-ing or half-applying it."""
from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tts_hub import config as config_module
from tts_hub.main import create_app

BASELINE = "[hub]\nhost = '0.0.0.0'\nport = 5050\ndata_dir = 'data'\n" \
           "retention_days = 7\nmax_upload_mb = 100\n"


@pytest.fixture
def client(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text(BASELINE)
    with TestClient(create_app()) as test_client:
        test_client.config_path = tmp_path / "config.toml"  # type: ignore[attr-defined]
        yield test_client


@pytest.mark.parametrize("payload, expected", [
    ({"hub": {"port": "not-a-number"}}, "port must be a whole number"),
    ({"hub": {"port": 0}}, "port must be between 1 and 65535"),
    ({"hub": {"port": 70000}}, "port must be between 1 and 65535"),
    ({"hub": {"retention_days": -1}}, "retention_days must be between 0 and 3650"),
    ({"hub": {"max_upload_mb": 0}}, "max_upload_mb must be between 1 and 2048"),
    ({"hub": {"port": 3.9}}, "port must be a whole number"),
    ({"hub": {"port": True}}, "port must be a whole number"),
    ({"hub": {"retention_days": None}}, "retention_days must be a whole number"),
    ({"hub": {"max_upload_mb": [50]}}, "max_upload_mb must be a whole number"),
    ({"hub": {"host": "   "}}, "host must not be empty"),
    ({"hub": {"host": None}}, "host must be a string"),
    ({"hub": {"data_dir": ""}}, "data_dir must not be empty"),
    ({"hub": {"data_dir": 7}}, "data_dir must be a string"),
    ({"hub": {}, "engines": "melotts"}, "engines must be an object"),
    ({"hub": "0.0.0.0"}, "hub must be an object"),
])
def test_invalid_settings_are_rejected_without_touching_the_file(client, payload, expected):
    before = client.config_path.read_text()
    response = client.put("/api/config", json=payload)
    assert response.status_code == 422
    assert response.text == expected
    assert client.config_path.read_text() == before


def test_one_bad_field_does_not_apply_the_valid_fields_beside_it(client):
    response = client.put("/api/config", json={
        "hub": {"retention_days": 30, "max_upload_mb": 99999}})
    assert response.status_code == 422
    assert "retention_days = 7" in client.config_path.read_text()

    config = client.get("/api/config").json()
    assert config["hub"]["retention_days"] == 7


def test_valid_settings_are_persisted_and_report_restart_fields(client):
    response = client.put("/api/config", json={
        "hub": {"port": 5051, "retention_days": 30, "max_upload_mb": 50,
                "host": "127.0.0.1"},
        "engines": {"melotts": {"idle_unload_min": 15}}})
    assert response.status_code == 200
    assert sorted(response.json()["restart_required_fields"]) == ["host", "port"]

    saved = client.config_path.read_text()
    assert "port = 5051" in saved
    assert "retention_days = 30" in saved
    assert 'host = "127.0.0.1"' in saved

    config = client.get("/api/config").json()
    assert config["hub"]["max_upload_mb"] == 50
    assert config["engines"] == {"melotts": {"idle_unload_min": 15}}


def test_boundary_values_are_accepted(client):
    response = client.put("/api/config", json={
        "hub": {"port": 65535, "retention_days": 0, "max_upload_mb": 1}})
    assert response.status_code == 200
    assert "retention_days = 0" in client.config_path.read_text()


def test_numbers_sent_as_strings_still_apply(client):
    """Hand-written clients (and older WebUI inputs) send digit strings."""
    response = client.put("/api/config", json={"hub": {"retention_days": " 30 "}})
    assert response.status_code == 200
    assert "retention_days = 30" in client.config_path.read_text()
