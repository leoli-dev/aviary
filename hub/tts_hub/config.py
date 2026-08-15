"""Global config: repo-root config.toml, engine manifests, data dirs."""
from __future__ import annotations

import dataclasses
import os
import tomllib
from pathlib import Path

import tomli_w

# Repo root = two levels up from this file (hub/tts_hub/config.py).
ROOT = Path(os.environ.get("TTS_HUB_ROOT", Path(__file__).resolve().parents[2]))
CONFIG_PATH = ROOT / "config.toml"
ENGINES_DIR = ROOT / "engines"


# Accepted ranges for the numeric hub settings the Settings page writes.
HUB_INT_BOUNDS = {
    "port": (1, 65535),
    "retention_days": (0, 3650),
    "max_upload_mb": (1, 2048),
}


@dataclasses.dataclass
class HubConfig:
    host: str = "0.0.0.0"
    port: int = 5050
    data_dir: str = "data"
    retention_days: int = 0          # history retention; 0 = keep forever
    max_upload_mb: int = 100
    auth_token: str = ""             # empty = no authentication (default)
    engines: dict = dataclasses.field(default_factory=dict)  # per-engine overrides

    @property
    def data_path(self) -> Path:
        p = Path(self.data_dir)
        return p if p.is_absolute() else ROOT / p


def load_config() -> HubConfig:
    raw: dict = {}
    if CONFIG_PATH.exists():
        raw = tomllib.loads(CONFIG_PATH.read_text())
    hub = raw.get("hub", {})
    cfg = HubConfig(
        host=hub.get("host", "0.0.0.0"),
        port=int(hub.get("port", 5050)),
        data_dir=hub.get("data_dir", "data"),
        retention_days=int(hub.get("retention_days", 0)),
        max_upload_mb=int(hub.get("max_upload_mb", 100)),
        auth_token=str(hub.get("auth_token", "")).strip(),
        engines=raw.get("engines", {}),
    )
    for sub in ("audio", "voices", "logs", "run", "capabilities"):
        (cfg.data_path / sub).mkdir(parents=True, exist_ok=True)
    return cfg


CONFIG_HEADER = """\
# Aviary global config (written by the Settings page; edit freely).
#
# Engine DEFAULTS do not live here — each engine declares its own defaults
# in engines/<id>/engine.toml (port, python version, backend, model module,
# autostart, idle_unload_min, install steps). This file only holds:
#   [hub]            hub-level settings
#   [engines.<id>]   per-engine OVERRIDES on top of that engine's manifest
#
# Access control is off by default. Set [hub] auth_token = "<secret>" to make
# every /api/* call require it; the WebUI then asks for it once per browser.
#
# Example overrides (any subset of keys):
#   [engines.melotts]
#   port = 5066
#   autostart = true
#   idle_unload_min = 0          # 0 = never unload
#   env = { MELO_LANG = "ZH" }   # extra env vars for the worker process
#
"""


def save_config(cfg: HubConfig) -> None:
    hub = {
        "host": cfg.host, "port": cfg.port, "data_dir": cfg.data_dir,
        "retention_days": cfg.retention_days,
        "max_upload_mb": cfg.max_upload_mb,
    }
    # Written back only when set, so saving from the Settings page can never
    # silently drop an access token the WebUI never sees.
    if cfg.auth_token:
        hub["auth_token"] = cfg.auth_token
    doc = {"hub": hub, "engines": cfg.engines}
    CONFIG_PATH.write_text(CONFIG_HEADER + tomli_w.dumps(doc))


@dataclasses.dataclass
class EngineManifest:
    id: str                 # directory name
    name: str
    title: str
    port: int
    backend: str
    python: str
    module: str
    autostart: bool = False
    idle_unload_min: int = 0
    enabled: bool = True
    env: dict = dataclasses.field(default_factory=dict)
    dir: Path = None  # type: ignore[assignment]
    install_brew: list = dataclasses.field(default_factory=list)
    install_post: list = dataclasses.field(default_factory=list)


def scan_manifests(cfg: HubConfig) -> dict[str, EngineManifest]:
    """Discover engines/*/engine.toml, applying config.toml overrides."""
    found: dict[str, EngineManifest] = {}
    if not ENGINES_DIR.exists():
        return found
    for d in sorted(ENGINES_DIR.iterdir()):
        mf = d / "engine.toml"
        if not d.is_dir() or not mf.exists():
            continue
        raw = tomllib.loads(mf.read_text())
        eng = raw.get("engine", {})
        over = cfg.engines.get(d.name, {})
        m = EngineManifest(
            id=d.name,
            name=eng.get("name", d.name),
            title=eng.get("title", eng.get("name", d.name)),
            port=int(over.get("port", eng.get("port", 0))),
            backend=eng.get("backend", "unknown"),
            python=str(eng.get("python", "3.12")),
            module=eng.get("module", "adapter:Engine"),
            autostart=bool(over.get("autostart", eng.get("autostart", False))),
            idle_unload_min=int(over.get("idle_unload_min",
                                         eng.get("idle_unload_min", 0))),
            enabled=bool(over.get("enabled", eng.get("enabled", True))),
            env={**eng.get("env", {}), **over.get("env", {})},
            dir=d,
            install_brew=raw.get("install", {}).get("brew", []),
            install_post=raw.get("install", {}).get("post", []),
        )
        found[m.id] = m
    return found
