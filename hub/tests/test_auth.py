"""Opt-in access token: off by default, enforced on /api/* when configured."""
from __future__ import annotations

import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tts_hub import config as config_module
from tts_hub.config import load_config, save_config
from tts_hub.main import create_app

TOKEN = "s3cret-token"


def _client(tmp_path: Path, monkeypatch, config_text: str) -> TestClient:
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text(config_text)
    return TestClient(create_app())


@pytest.fixture
def open_hub(tmp_path: Path, monkeypatch):
    with _client(tmp_path, monkeypatch, "[hub]\ndata_dir = 'data'\n") as client:
        yield client


@pytest.fixture
def guarded_hub(tmp_path: Path, monkeypatch):
    with _client(tmp_path, monkeypatch,
                 f"[hub]\ndata_dir = 'data'\nauth_token = '{TOKEN}'\n") as client:
        yield client


def test_without_a_token_the_api_stays_open(open_hub):
    assert open_hub.get("/api/engines").status_code == 200
    assert open_hub.get("/api/config").json()["auth_required"] is False


def test_guarded_api_rejects_missing_and_wrong_credentials(guarded_hub):
    assert guarded_hub.get("/api/engines").status_code == 401
    assert guarded_hub.get("/api/engines", headers={
        "Authorization": "Bearer wrong"}).status_code == 401
    assert guarded_hub.get("/api/engines?token=wrong").status_code == 401
    assert guarded_hub.get("/api/engines").text == "unauthorized"


def test_guarded_api_accepts_the_header_and_the_query_fallback(guarded_hub):
    # EventSource and <audio src> can only pass the query parameter.
    assert guarded_hub.get("/api/engines", headers={
        "Authorization": f"Bearer {TOKEN}"}).status_code == 200
    assert guarded_hub.get("/api/engines", headers={
        "authorization": f"bearer {TOKEN}"}).status_code == 200
    assert guarded_hub.get(f"/api/engines?token={TOKEN}").status_code == 200


def test_the_webui_shell_loads_without_credentials(guarded_hub):
    """The page that asks for the token must not itself need the token."""
    assert guarded_hub.get("/").status_code == 200


def test_only_the_api_prefix_is_gated(guarded_hub):
    """A static file whose name merely starts with "api" is not an API call."""
    served = guarded_hub.get("/apiary.html")
    assert served.status_code != 401


def test_config_never_echoes_the_token(guarded_hub):
    body = guarded_hub.get("/api/config", headers={"Authorization": f"Bearer {TOKEN}"})
    assert body.json()["auth_required"] is True
    assert TOKEN not in body.text


def test_token_cannot_be_rotated_through_the_api(guarded_hub):
    response = guarded_hub.put("/api/config",
                               headers={"Authorization": f"Bearer {TOKEN}"},
                               json={"hub": {"auth_token": "new"}})
    assert response.status_code == 422
    assert guarded_hub.get(f"/api/engines?token={TOKEN}").status_code == 200


def test_saving_settings_preserves_a_token_the_webui_never_sees(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    monkeypatch.setattr(config_module, "ENGINES_DIR", tmp_path / "engines")
    (tmp_path / "config.toml").write_text(
        f"[hub]\ndata_dir = 'data'\nport = 5050\nauth_token = '{TOKEN}'\n")

    cfg = load_config()
    cfg.port = 5051
    save_config(cfg)

    assert load_config().auth_token == TOKEN
    assert f'auth_token = "{TOKEN}"' in (tmp_path / "config.toml").read_text()


def test_an_unset_token_is_not_written_back(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config_module, "ROOT", tmp_path)
    monkeypatch.setattr(config_module, "CONFIG_PATH", tmp_path / "config.toml")
    (tmp_path / "config.toml").write_text("[hub]\ndata_dir = 'data'\n")
    save_config(load_config())
    written = tomllib.loads((tmp_path / "config.toml").read_text())
    assert "auth_token" not in written["hub"]
