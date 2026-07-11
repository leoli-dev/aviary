"""Export a worker's OpenAPI document without starting it.

Run inside an engine's venv, from the engine directory:

    uv run --no-sync python -m tts_hub_sdk.export_openapi adapter:MyEngine

Building the app only touches the adapter's static ``capabilities`` —
models load lazily in ``load()``, which is never called here.
"""
from __future__ import annotations

import importlib
import json
import os
import sys


def main():
    spec = sys.argv[1] if len(sys.argv) > 1 else os.environ.get(
        "TTS_HUB_ENGINE_MODULE", "adapter:Engine")
    sys.path.insert(0, os.getcwd())
    mod_name, _, cls_name = spec.partition(":")
    module = importlib.import_module(mod_name)
    engine = getattr(module, cls_name)()

    from .server import build_app
    dialects = getattr(module, "DIALECTS", None)
    app = build_app(engine, dialects=list(dialects) if dialects else None)
    json.dump(app.openapi(), sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
