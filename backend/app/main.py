from contextlib import asynccontextmanager

import asyncio
from pathlib import Path

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.exceptions import HTTPException

from . import errors, events
from .config import settings
from .database import SessionLocal
from .public_guard import PublicGuard
from .routers import (
    admin,
    ai,
    auth as auth_router,
    bookings,
    commercial,
    demo,
    dispatches,
    documents,
    finance,
    onboarding,
    partner,
    quotes,
    regions,
    routes,
    venues,
)
from .services import media_svc
from .services.scheduler import sla_scheduler
from .ws import manager


@asynccontextmanager
async def lifespan(app: FastAPI):
    from .bot.main import start_bot
    from .security import require_secret

    require_secret()
    if settings.trusted_hosts and settings.miniapp_dev_auth:
        raise RuntimeError(
            "MINIAPP_DEV_AUTH=true bilan TRUSTED_HOSTS (tarmoqqa ochish) birga ishlamaydi: dev kirishni o'chiring"
        )
    loop = asyncio.get_running_loop()
    manager.start(loop)
    events.subscribe(manager.on_event)
    sla_scheduler.start(loop)
    stop = await start_bot()
    app.state.bot = "running" if stop else "disabled"
    try:
        yield
    finally:
        await sla_scheduler.stop()
        events.unsubscribe(manager.on_event)
        await manager.stop()
        if stop:
            await stop()


app = FastAPI(title="KARVON API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["content-type", "authorization", "x-karvon-csrf", "x-karvon-signature"],
)
errors.install(app)
app.add_middleware(PublicGuard)
app.include_router(venues.router)
app.include_router(quotes.router)
app.include_router(routes.router)
app.include_router(bookings.router)
app.include_router(documents.router)
app.include_router(finance.router)
app.include_router(onboarding.router)
app.include_router(dispatches.router)
app.include_router(demo.router)
app.include_router(ai.router)
app.include_router(auth_router.router)
app.include_router(partner.router)
app.include_router(admin.router)
app.include_router(regions.router)
app.include_router(commercial.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "bot": getattr(app.state, "bot", "disabled")}


@app.get("/api/ready")
def readiness():
    """Production readiness probe (PostgreSQL ulanishini jonli tekshiradi)."""
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        return {"status": "ready", "db": "ok", "bot": getattr(app.state, "bot", "disabled")}
    except Exception:
        return JSONResponse({"status": "not_ready", "db": "error"}, status_code=503)


@app.websocket("/api/ws/updates")
async def ws_updates(ws: WebSocket):
    await manager.handle(ws)


# Yuklangan maydon rasmlari va sxemalari (xavfsiz static mount)
app.mount("/media", StaticFiles(directory=media_svc.storage_root()), name="media")


class SPAStaticFiles(StaticFiles):
    """Bir sahifali ilova: /api/* va kengaytmali fayllar haqiqiy 404 beradi."""

    async def get_response(self, path: str, scope):
        try:
            resp = await super().get_response(path, scope)
        except HTTPException as e:
            if e.status_code != 404:
                raise
            resp = None
        if resp is None or resp.status_code == 404:
            last = path.rsplit("/", 1)[-1]
            if path == "api" or path.startswith("api/") or "." in last:
                return JSONResponse({"error": {"code": "NOT_FOUND", "message": "Sahifa topilmadi."}}, status_code=404)
            resp = await super().get_response("index.html", scope)
        if resp.headers.get("content-type", "").startswith("text/html"):
            resp.headers["cache-control"] = "no-cache"
        return resp


_mini, _web = Path(settings.miniapp_dist), Path(settings.web_dist)
if (_mini / "index.html").exists():
    app.mount("/tg", SPAStaticFiles(directory=_mini, html=True), name="miniapp")
if (_web / "index.html").exists():
    app.mount("/", SPAStaticFiles(directory=_web, html=True), name="web")
