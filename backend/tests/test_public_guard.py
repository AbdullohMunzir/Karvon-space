"""Ommaviy so'rovlar himoyasi va Mini App statik xizmati."""
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import settings
from app.main import app
from app.public_guard import is_public, path_allowed
from app.seed import reset_and_seed

PUBLIC = {"host": "abc-def.trycloudflare.com"}


@pytest.fixture()
def client(monkeypatch):
    reset_and_seed()
    monkeypatch.setattr(settings, "public_allowlist_enabled", True)
    return TestClient(app)


@pytest.mark.parametrize("path", ["/api/bookings", "/api/venues", "/api/demo/reset", "/api/dispatches/DSP-1-1", "/api/ai/parse-brief",
                                  "/api/quote/room-block", "/api/routes/optimize", "/docs", "/openapi.json", "/redoc", "/api", "/api/partnerX/me"])
def test_organizer_and_admin_paths_blocked_for_public_hosts(client, path):
    for method in ("get", "post", "patch"):
        r = getattr(client, method)(path, headers=PUBLIC)
        assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND", (method, path)


def test_mini_app_paths_open_for_public_hosts(client):
    assert client.get("/api/health", headers=PUBLIC).json()["status"] == "ok"
    r = client.get("/api/partner/me", headers=PUBLIC)
    assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHORIZED"       # himoyadan o'tdi, autentifikatsiya talab qildi


@pytest.mark.parametrize("headers", [{"host": "localhost:8000"}, {"host": "127.0.0.1:8000"}, {"host": "[::1]:8000"}])
def test_local_requests_unrestricted(client, headers):
    assert client.get("/api/bookings", headers=headers).status_code == 200


@pytest.mark.parametrize("extra", [{"cf-connecting-ip": "1.2.3.4"}, {"x-forwarded-for": "1.2.3.4"}])
def test_proxy_headers_make_local_host_public(client, extra):
    """Tunnel Host'ni localhost qilib soxtalashtirsa ham, proksi sarlavhalari bo'lsa u ommaviy."""
    r = client.get("/api/bookings", headers={"host": "localhost:8000", **extra})
    assert r.status_code == 404


def test_disabled_flag_allows_everything(client, monkeypatch):
    monkeypatch.setattr(settings, "public_allowlist_enabled", False)
    assert client.get("/api/bookings", headers=PUBLIC).status_code == 200


def test_websocket_guard(client):
    with TestClient(app) as c:
        with c.websocket_connect("/api/ws/updates", headers={"host": "x.trycloudflare.com"}) as ws:   # ruxsat etilgan
            assert ws.receive_json() == {"type": "ready"}
            ws.send_text("ping")
            assert ws.receive_json() == {"type": "pong"}


def test_unit_helpers():
    assert is_public({b"host": b"x.example.org"}) and not is_public({b"host": b"localhost:8000"})
    assert path_allowed("/") and path_allowed("/assets/index-abc.js") and path_allowed("/api/partner/dispatches")
    assert not path_allowed("/api/bookings") and not path_allowed("/docs")


def test_uvicorn_has_a_websocket_library():
    """TestClient WebSocket'ni uvicorn'siz sinaydi, shuning uchun haqiqiy serverda kutubxona yo'qligi testda sezilmasdi."""
    import importlib.util
    assert importlib.util.find_spec("websockets") or importlib.util.find_spec("wsproto"), "uvicorn WebSocket kutubxonasi yo'q"
