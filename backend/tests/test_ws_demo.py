"""9-qadam testlari: WebSocket va demo reset."""
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from starlette.websockets import WebSocketDisconnect

from app import models as m
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from app.ws import manager
from .botfakes import DEMO, add_split_hotels_and_backups


@pytest.fixture()
def live():
    reset_and_seed()
    with TestClient(app) as c:          # lifespan: manager hodisalarga ulanadi
        yield c


@contextmanager
def ws_open(c, **kw):
    with c.websocket_connect("/api/ws/updates", **kw) as ws:
        assert ws.receive_json() == {"type": "ready"}   # kirish tasdiqlandi
        yield ws


def sync(ws):
    """ping -> pong: shu paytgacha yuborilgan hodisalarni ajratib olish."""
    ws.send_text("ping")
    got = []
    while (ev := ws.receive_json())["type"] != "pong":
        got.append(ev)
    return got


def test_events_arrive_in_order_after_commit(live):
    add_split_hotels_and_backups()
    with ws_open(live) as ws:
        assert live.post("/api/bookings", json=DEMO).status_code == 201
        assert ws.receive_json() == {"type": "booking_created", "booking_id": "KRV-2026-842", "status": "pending"}
        assert ws.receive_json() == {"type": "calendar_updated", "venue_id": "v-far-1", "days": [15, 16, 17], "status": "pending"}
        r = live.patch("/api/dispatches/DSP-842-6", json={"decision": "rejected", "actor_chat_id": 1})
        assert r.json()["reassigned_dispatch_id"] == "DSP-842-7"
        assert [ws.receive_json()["type"] for _ in range(3)] == ["dispatch_updated", "dispatch_reassigned", "booking_updated"]
        # muvaffaqiyatsiz bron hodisa chiqarmaydi
        assert live.post("/api/bookings", json=DEMO).status_code == 409
        assert sync(ws) == []


def test_full_approval_broadcasts_calendar_booked(live):
    live.post("/api/bookings", json=DEMO)
    with ws_open(live) as ws:
        for i in range(1, 5):
            live.patch(f"/api/dispatches/DSP-842-{i}", json={"decision": "approved", "actor_chat_id": 1})
        evs = sync(ws)
    assert {"type": "calendar_updated", "venue_id": "v-far-1", "days": [15, 16, 17], "status": "booked"} in evs
    assert evs[-1] == {"type": "booking_updated", "booking_id": "KRV-2026-842", "status": "approved"}


def test_all_clients_receive_and_dead_ones_are_dropped(live):
    with ws_open(live) as a, ws_open(live) as b:
        assert len(manager.conns) == 2
        live.post("/api/bookings", json=DEMO)
        assert a.receive_json()["type"] == b.receive_json()["type"] == "booking_created"
    assert sync_free(live) and len(manager.conns) == 0


def sync_free(live):
    with ws_open(live) as ws:
        return sync(ws) == []


def test_ping_pong(live):
    with ws_open(live) as ws:
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}


def test_foreign_origin_rejected_own_and_missing_allowed(live):
    with pytest.raises(WebSocketDisconnect) as e:
        with ws_open(live, headers={"origin": "http://evil.example"}):
            pass
    assert e.value.code == 1008
    with ws_open(live, headers={"origin": settings.frontend_origins[0]}) as ws:
        assert sync(ws) == []
    with ws_open(live) as ws:               # brauzersiz mijoz (Origin yo'q)
        assert sync(ws) == []


def test_connection_limit(live, monkeypatch):
    monkeypatch.setattr(manager, "MAX_CONNECTIONS", 1)
    with ws_open(live):
        with pytest.raises(WebSocketDisconnect) as e:
            with ws_open(live):
                pass
        assert e.value.code == 1013


def counts():
    with SessionLocal() as db:
        return {t: db.scalar(select(func.count()).select_from(getattr(m, t))) for t in
                ("Booking", "BookingDispatch", "RoomHold")}


def test_demo_reset_restores_initial_state_and_notifies(live):
    live.post("/api/bookings", json=DEMO)
    for i in (1, 2):
        live.patch(f"/api/dispatches/DSP-842-{i}", json={"decision": "approved", "actor_chat_id": 1})
    with ws_open(live) as ws:
        assert live.post("/api/demo/reset").json() == {"status": "reset"}
        assert sync(ws) == [{"type": "demo_reset"}]
    assert counts() == {"Booking": 2, "BookingDispatch": 8, "RoomHold": 0}
    assert [b["id"] for b in live.get("/api/bookings").json()["items"]][0] == "KRV-2026-841"
    assert live.get("/api/venues/v-far-1").json()["pending_days"] == []
    with SessionLocal() as db:
        assert db.scalar(select(func.sum(m.HotelInventory.rooms_held))) == 0
    # raqamlash ham boshidan, xuddi shu demo qayta o'tadi
    r = live.post("/api/bookings", json=DEMO)
    assert r.status_code == 201 and r.json()["id"] == "KRV-2026-842"
    assert live.post("/api/demo/reset").status_code == 200 and live.post("/api/demo/reset").status_code == 200  # takroriy ham xavfsiz


def test_demo_reset_keeps_partner_telegram_links(live):
    with SessionLocal() as db:
        db.get(m.Venue, "v-far-1").telegram_chat_id = 111
        db.get(m.Addon, "a-far-travel").telegram_chat_id = 222
        db.commit()
    live.post("/api/bookings", json=DEMO)
    live.post("/api/demo/reset")
    with SessionLocal() as db:
        assert db.get(m.Venue, "v-far-1").telegram_chat_id == 111
        assert db.get(m.Addon, "a-far-travel").telegram_chat_id == 222
        assert db.get(m.Venue, "v-sam-1").telegram_chat_id is None


def test_demo_reset_disabled_is_403_and_destroys_nothing(live, monkeypatch):
    live.post("/api/bookings", json=DEMO)
    monkeypatch.setattr(settings, "demo_reset_enabled", False)
    r = live.post("/api/demo/reset")
    assert r.status_code == 403 and r.json() == {"error": {"code": "DEMO_RESET_DISABLED", "message": "Demo holatni tiklash o‘chirilgan."}}
    assert counts()["Booking"] == 3


def test_demo_bot_state_and_decide_syncs_and_guards(live, monkeypatch):
    monkeypatch.setattr(settings, "bot_open_linking", True)
    st = live.get("/api/demo/bot-state").json()
    assert st["open_linking"] is True and len(st["partners"]) == 136
    assert any(p["is_backup"] for p in st["partners"]) and any(not p["is_backup"] for p in st["partners"])
    assert "telegram_chat_id" not in str(st)

    created = live.post(
        "/api/bookings",
        json={"venue_id": "v-far-1", "org_name": "Silk Road MChJ", "org_inn": "309482715", "start_day": 18, "duration_days": 1, "addon_ids": ["a-far-travel"]},
    ).json()
    disps = created["dispatches"]
    assert len(disps) == 2

    with ws_open(live) as ws:
        r1 = live.post(f"/api/demo/dispatches/{disps[0]['id']}/decide", json={"decision": "approved"})
        assert r1.status_code == 200 and r1.json()["booking"]["status"] == "partial"
        r2 = live.post(f"/api/demo/dispatches/{disps[1]['id']}/decide", json={"decision": "approved"})
        assert r2.status_code == 200 and r2.json()["booking"]["status"] == "approved"
        evs = sync(ws)
    assert {"type": "calendar_updated", "venue_id": "v-far-1", "days": [18], "status": "booked"} in evs

    monkeypatch.setattr(settings, "bot_open_linking", False)
    off = live.post(f"/api/demo/dispatches/{disps[0]['id']}/decide", json={"decision": "rejected"})
    assert off.status_code == 403 and off.json()["error"]["code"] == "DEMO_BOT_DISABLED"
