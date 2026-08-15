"""Hub entrypoint: FastAPI app on :5050 (API + static WebUI)."""
from __future__ import annotations

import logging
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles

from . import config as C
from .api import build_router
from .db import DB
from .events import Broadcaster
from .jobs import JobManager
from .supervisor import Supervisor

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")

STATIC_DIR = Path(__file__).resolve().parent / "static"


class NoCacheStaticFiles(StaticFiles):
    """StaticFiles that forces ETag revalidation on every request.

    Without Cache-Control, browsers (Safari especially) apply heuristic
    freshness from Last-Modified and keep serving stale JS modules after a
    deploy. no-cache still allows 304s, so LAN reloads stay cheap.
    """
    def file_response(self, *args, **kwargs):
        resp = super().file_response(*args, **kwargs)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


def create_app() -> FastAPI:
    cfg = C.load_config()
    events = Broadcaster()
    sup = Supervisor(C.scan_manifests(cfg), cfg, events)
    db = DB(cfg.data_path / "hub.db")
    jobs = JobManager(sup, db, events, cfg.data_path)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await sup.startup()
        await jobs.startup(cfg)
        yield
        await jobs.shutdown()
        await sup.shutdown()

    app = FastAPI(title="Aviary hub", version="0.1.0", lifespan=lifespan)
    app.state.cfg = cfg
    app.state.events = events
    app.state.supervisor = sup
    app.state.db = db
    app.state.jobs = jobs

    @app.exception_handler(KeyError)
    async def unknown_id(_, exc: KeyError):
        return PlainTextResponse(f"not found: {exc}", status_code=404)

    @app.middleware("http")
    async def require_token(request, call_next):
        """Gate /api/* when config.toml sets an auth_token; no-op otherwise.

        EventSource and <audio src> cannot send an Authorization header, so a
        ?token= query parameter is accepted as well. That puts the token in the
        access log of the very machine that already stores it in plaintext,
        which is a trade the single-user LAN threat model can make. Static WebUI
        files stay open so the browser can load the page that asks for it —
        including any whose name happens to start with "api", hence the slash.
        """
        token = cfg.auth_token
        if token and request.url.path.startswith("/api/"):
            header = request.headers.get("authorization", "")
            supplied = (header[7:].strip() if header[:7].lower() == "bearer "
                        else request.query_params.get("token", ""))
            if not secrets.compare_digest(supplied, token):
                return PlainTextResponse("unauthorized", status_code=401)
        return await call_next(request)

    app.include_router(build_router(app.state))
    # No GZip middleware: SSE streams must never pass through gzip (Safari
    # buffers compressed streams), and audio goes out via FileResponse.
    app.mount("/", NoCacheStaticFiles(directory=STATIC_DIR, html=True), name="webui")
    return app


def main():
    import uvicorn
    cfg = C.load_config()
    uvicorn.run(create_app(), host=cfg.host, port=cfg.port, log_level="info")


if __name__ == "__main__":
    main()
