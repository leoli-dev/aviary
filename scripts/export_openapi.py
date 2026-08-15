"""Regenerate (or drift-check) the worker OpenAPI documents in docs/api/.

    python scripts/export_openapi.py            # rewrite docs/api/*.openapi.json
    python scripts/export_openapi.py --check    # fail if the committed docs are stale

Adapters import their model libraries lazily inside ``load()``, so building a
worker app only needs the SDK's own dependencies — no engine venv required.
"""
from __future__ import annotations

import argparse
import importlib
import json
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINES_DIR = ROOT / "engines"
DEFAULT_OUT = ROOT / "docs" / "api"

sys.path.insert(0, str(ROOT / "sdk"))


def render(engine_dir: Path) -> dict:
    """Build one worker app off its adapter and return its OpenAPI document."""
    manifest = tomllib.loads((engine_dir / "engine.toml").read_text())
    spec = manifest.get("engine", {}).get("module", "adapter:Engine")
    mod_name, _, cls_name = spec.partition(":")

    sys.path.insert(0, str(engine_dir))
    try:
        # Every engine names its module "adapter"; drop the previous one so
        # each directory is imported fresh instead of hitting the cache.
        for cached in [m for m in sys.modules
                       if m == mod_name or m.startswith(mod_name + ".")]:
            del sys.modules[cached]
        module = importlib.import_module(mod_name)
        engine = getattr(module, cls_name)()

        from tts_hub_sdk.server import build_app
        dialects = getattr(module, "DIALECTS", None)
        app = build_app(engine, dialects=list(dialects) if dialects else None)
        return app.openapi()
    finally:
        sys.path.remove(str(engine_dir))


def serialize(doc: dict) -> str:
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


def engine_dirs() -> list[Path]:
    return [d for d in sorted(ENGINES_DIR.iterdir())
            if d.is_dir() and (d / "engine.toml").exists()]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT,
                        help="output directory (default: docs/api)")
    parser.add_argument("--check", action="store_true",
                        help="compare only; exit 1 when the docs are stale")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    stale: list[str] = []
    for engine_dir in engine_dirs():
        payload = serialize(render(engine_dir))
        target = args.out / f"{engine_dir.name}.openapi.json"
        current = target.read_text() if target.exists() else None
        if args.check:
            if current != payload:
                stale.append(target.name)
            continue
        if current != payload:
            target.write_text(payload)
            print(f"updated {target.relative_to(ROOT)}")

    if stale:
        print("OpenAPI docs are stale: " + ", ".join(stale), file=sys.stderr)
        print("Run: python scripts/export_openapi.py", file=sys.stderr)
        return 1
    print("OpenAPI docs are up to date" if args.check else "done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
