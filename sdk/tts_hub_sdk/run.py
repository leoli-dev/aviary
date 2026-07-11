"""Worker entrypoint: ``python -m tts_hub_sdk.run``.

The hub spawns this in the engine's own uv venv with env vars:
  TTS_HUB_ENGINE_MODULE   e.g. "adapter:FakeEngine" (import path relative
                          to the engine directory, which is the CWD)
  TTS_HUB_HOST / TTS_HUB_PORT
  TTS_HUB_PARENT_WATCH    "1" (default) -> exit if the hub process dies

Orphan protection: uv run exec()s us, so our parent pid IS the hub. A
daemon thread polls os.getppid(); if it changes (hub died, we were
re-parented), the worker exits instead of lingering on the port.
"""
from __future__ import annotations

import importlib
import logging
import os
import sys
import threading
import time


def _watch_parent(initial_ppid: int):
    while True:
        time.sleep(5)
        if os.getppid() != initial_ppid:
            logging.getLogger("tts_hub_sdk.run").warning(
                "hub process gone (ppid changed); exiting")
            os._exit(1)


def main():
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    spec = os.environ.get("TTS_HUB_ENGINE_MODULE", "adapter:Engine")
    host = os.environ.get("TTS_HUB_HOST", "127.0.0.1")
    port = int(os.environ.get("TTS_HUB_PORT", "5099"))

    sys.path.insert(0, os.getcwd())
    mod_name, _, cls_name = spec.partition(":")
    module = importlib.import_module(mod_name)
    engine_cls = getattr(module, cls_name)
    engine = engine_cls()

    if os.environ.get("TTS_HUB_PARENT_WATCH", "1") == "1":
        threading.Thread(target=_watch_parent, args=(os.getppid(),),
                         daemon=True).start()

    from .server import build_app
    dialects = getattr(module, "DIALECTS", None)
    app = build_app(engine, dialects=list(dialects) if dialects else None)

    import uvicorn
    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
