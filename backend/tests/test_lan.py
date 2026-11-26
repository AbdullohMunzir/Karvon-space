"""Lokal tarmoqda ishga tushirish: ishonchli host, bitta manzilda ikkala ilova (SPA), xavfli kombinatsiyani rad etish."""
import importlib

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.public_guard import is_public
from app.seed import reset_and_seed

LAN = "172.20.10.2"


@pytest.fixture()
def built(monkeypatch, tmp_path):
    """Soxta build'lar bilan ilovani qayta yuklaydi (statik mount'lar import vaqtida o'rnatiladi)."""
    web, mini = tmp_path / "web", tmp_path / "mini"
    (web / "assets").mkdir(parents=True); mini.mkdir()
    (web / "index.html").write_text("<!doctype html><title>KARVON WEB</title>")
    (web / "assets" / "app.js").write_text("console.log('web')")
    (mini / "index.html").write_text("<!doctype html><title>KARVON MINI</title>")
    reset_and_seed()
    import app.main as main
    monkeypatch.setattr(settings, "web_dist", str(web))
    monkeypatch.setattr(settings, "miniapp_dist", str(mini))
    monkeypatch.setattr(settings, "public_allowlist_enabled", True)
    monkeypatch.setattr(settings, "trusted_hosts", LAN)
    app = importlib.reload(main).app
    yield app
    monkeypatch.setattr(settings, "web_dist", "/nonexistent")
    monkeypatch.setattr(settings, "miniapp_dist", "/nonexistent")
    importlib.reload(main)


def lan(headers=None):
    return {"host": f"{LAN}:8000", **(headers or {})}


def test_both_frontends_served_from_one_address_with_spa_fallback(built):
    c = TestClient(built)
    assert "KARVON WEB" in c.get("/", headers=lan()).text
    assert "KARVON WEB" in c.get("/bookings/KRV-2026-842", headers=lan()).text          # chuqur havola: index.html
    assert c.get("/assets/app.js", headers=lan()).text == "console.log('web')"
    assert "KARVON MINI" in c.get("/tg/", headers=lan()).text
    assert "KARVON MINI" in c.get("/tg/chuqur/yol", headers=lan()).text
    assert c.get("/", headers=lan()).headers["cache-control"] == "no-cache"


def test_missing_files_and_unknown_api_are_real_404_not_html(built):
    c = TestClient(built)
    for path in ("/assets/yoq.js", "/api/yoq", "/api", "/tg/assets/yoq.css"):
        r = c.get(path, headers=lan())
        assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND", path
    assert c.get("/api/health", headers=lan()).json()["status"] == "ok"                 # API statik bilan to'qnashmaydi


def test_trusted_lan_host_gets_organizer_routes_but_others_and_proxied_do_not(built):
    c = TestClient(built)                                                                # admin cookie bilan
    assert c.get("/api/bookings", headers=lan()).status_code == 200                      # ishonchli LAN host
    assert c.get("/api/bookings", headers={"host": "172.20.10.99:8000"}).status_code == 404   # ishonchsiz host
    assert c.get("/api/bookings", headers=lan({"x-forwarded-for": "8.8.8.8"})).status_code == 404   # proksi: har doim ommaviy
    assert c.get("/api/bookings", headers=lan({"cf-connecting-ip": "8.8.8.8"})).status_code == 404  # tunnel
    assert c.get("/api/bookings", headers={"host": "x.trycloudflare.com"}).status_code == 404


def test_is_public_unit(monkeypatch):
    monkeypatch.setattr(settings, "trusted_hosts", f"{LAN}, karvon.local")
    assert not is_public({b"host": f"{LAN}:8000".encode()}) and not is_public({b"host": b"KARVON.local"}) and not is_public({b"host": b"localhost"})
    assert is_public({b"host": b"172.20.10.3"}) and is_public({b"host": f"{LAN}".encode(), b"x-forwarded-for": b"1.1.1.1"})
    monkeypatch.setattr(settings, "trusted_hosts", "")
    assert is_public({b"host": f"{LAN}:8000".encode()})                                  # sozlanmasa LAN ham ommaviy


def test_refuses_to_start_when_exposed_with_dev_auth(monkeypatch):
    import app.main as main
    monkeypatch.setattr(settings, "trusted_hosts", LAN)
    monkeypatch.setattr(settings, "miniapp_dev_auth", True)
    with pytest.raises(RuntimeError, match="MINIAPP_DEV_AUTH"):
        with TestClient(main.app):
            pass
    monkeypatch.setattr(settings, "miniapp_dev_auth", False)
    with TestClient(main.app):                                                           # xavfsiz kombinatsiya ishga tushadi
        pass


def test_websocket_same_origin_allowed_foreign_origin_rejected(monkeypatch):
    from starlette.websockets import WebSocketDisconnect
    from app.main import app
    reset_and_seed()
    monkeypatch.setattr(settings, "trusted_hosts", LAN)
    with TestClient(app) as c:
        with c.websocket_connect("/api/ws/updates", headers={"host": f"{LAN}:8000", "origin": f"http://{LAN}:8000"}) as ws:
            assert ws.receive_json() == {"type": "ready"}                                # o'z manzilidan: ruxsat (sozlamasiz)
        for bad in ({"host": f"{LAN}:8000", "origin": "http://evil.example"}, {"host": "other:8000", "origin": f"http://{LAN}:8000"}):
            with pytest.raises(WebSocketDisconnect):
                with c.websocket_connect("/api/ws/updates", headers=bad):
                    pass
