"""Telegram Mini App: initData autentifikatsiyasi, hamkor API'si, bot tugmalari."""
import asyncio
import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import models as m
from app.bot import messages
from app.bot.main import configure_menu
from app.bot.service import BotService
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.miniapp_auth import InvalidInitData, validate_init_data
from app.seed import reset_and_seed
from .botfakes import DEMO, FakeBot, MenuBot, add_split_hotels_and_backups, link_demo_partners

TOKEN = "123456:TEST-TOKEN-ONLY"


def init_data(uid, token=TOKEN, auth_date=None, drop=(), tamper=None, first_name="Ali"):
    fields = {"auth_date": str(int(time.time()) if auth_date is None else auth_date), "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
              "user": json.dumps({"id": uid, "first_name": first_name, "username": "ali"})}
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    for k in drop:
        fields.pop(k)
    if tamper:
        fields.update(tamper)
    return urlencode(fields)


def H(uid, **kw):
    return {"Authorization": "tma " + init_data(uid, **kw)}


@pytest.fixture()
def client(monkeypatch):
    reset_and_seed()
    monkeypatch.setattr(settings, "telegram_bot_token", TOKEN)
    link_demo_partners()          # zal 1001, mehmonxona 1002, transfer 1004
    add_split_hotels_and_backups(link_chats=True)  # + split mehmonxonalar 1002, ekspo 1003, zaxira 1005/1006
    c = TestClient(app)
    assert c.post("/api/bookings", json=DEMO).status_code == 201
    return c


# ---------- initData tekshiruvi ----------
def test_valid_init_data_returns_user():
    u = validate_init_data(init_data(1001), TOKEN, 3600)
    assert (u.id, u.first_name, u.username) == (1001, "Ali", "ali")


@pytest.mark.parametrize("kw", [
    dict(token="999:OTHER"),                                   # boshqa bot tokeni bilan imzolangan
    dict(auth_date=int(time.time()) - 90_000),                 # muddati o'tgan (24 soatdan eski)
    dict(auth_date=int(time.time()) + 3600),                   # kelajakdagi sana
    dict(drop=("hash",)), dict(drop=("user",)), dict(drop=("auth_date",)),
    dict(tamper={"user": json.dumps({"id": 1, "first_name": "Hacker"})}),   # imzodan keyin o'zgartirilgan
    dict(tamper={"hash": "0" * 64}),
])
def test_bad_init_data_rejected(kw):
    with pytest.raises(InvalidInitData):
        validate_init_data(init_data(1001, **kw), TOKEN, 86400)


def test_init_data_edge_cases():
    for bad in ("", "x" * 5000, "garbage", "hash=abc"):
        with pytest.raises(InvalidInitData):
            validate_init_data(bad, TOKEN, 3600)
    with pytest.raises(InvalidInitData):
        validate_init_data(init_data(1), "", 3600)           # token sozlanmagan: hech kim kira olmaydi


def test_auth_header_required_and_uniform_error(client):
    for headers in ({}, {"Authorization": "Bearer x"}, {"Authorization": "tma "}, {"Authorization": "tma " + init_data(1001, token="1:X")}):
        r = client.get("/api/partner/me", headers=headers)
        assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHORIZED"
        assert TOKEN not in r.text


def test_dev_header_disabled_by_default_and_works_when_enabled(client, monkeypatch):
    assert client.get("/api/partner/me", headers={"X-Dev-User-Id": "1001"}).status_code == 401
    monkeypatch.setattr(settings, "miniapp_dev_auth", True)
    assert client.get("/api/partner/me", headers={"X-Dev-User-Id": "1001"}).json()["user_id"] == 1001
    assert client.get("/api/partner/me", headers={"X-Dev-User-Id": "abc"}).status_code == 401


# ---------- hamkor API ----------
def test_me_lists_only_own_entities(client):
    me = client.get("/api/partner/me", headers=H(1002)).json()
    assert me["user_id"] == 1002 and [(e["kind"], e["id"]) for e in me["entities"]] == [("hotel", "ph-far-0"), ("hotel", "ph-far-1"), ("hotel", "ph-far-2")]
    assert client.get("/api/partner/me", headers=H(1001)).json()["entities"] == [{"kind": "venue", "id": "v-far-1", "name": "Farg‘ona Business & Expo Pavilyoni"}]
    assert client.get("/api/partner/me", headers=H(777)).json()["entities"] == []         # ulanmagan foydalanuvchi


def test_each_partner_sees_only_own_dispatches_without_secrets(client):
    venue = client.get("/api/partner/dispatches", headers=H(1001))
    assert [d["id"] for d in venue.json()["items"]] == ["DSP-842-1"] and venue.json()["items"][0]["amount"] == 37_000_000
    hotels = client.get("/api/partner/dispatches", headers=H(1002)).json()["items"]
    assert [d["id"] for d in hotels] == ["DSP-842-4", "DSP-842-3", "DSP-842-2"]           # yangi -> eski
    assert client.get("/api/partner/dispatches", headers=H(777)).json()["items"] == []
    body = venue.text + json.dumps(hotels)
    for secret in ("total_price", "platform_commission", "subtotal", "org_name", "org_inn", "Silk Road", "309482715", "256312000", "telegram_chat_id", "228850000"):
        assert secret not in body, secret


def test_status_filter(client):
    client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "approved"}, headers=H(1001))
    assert client.get("/api/partner/dispatches?status=pending", headers=H(1001)).json()["items"] == []
    assert [d["status"] for d in client.get("/api/partner/dispatches?status=approved", headers=H(1001)).json()["items"]] == ["approved"]
    assert client.get("/api/partner/dispatches?status=zzz", headers=H(1001)).status_code == 422


def test_partner_decisions_flow_and_backup(client):
    r = client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "approved"}, headers=H(1001))
    assert r.status_code == 200 and r.json()["changed"] and r.json()["dispatch"]["status"] == "approved" and r.json()["dispatch"]["booking_status"] == "partial"
    again = client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "approved"}, headers=H(1001)).json()
    assert again["changed"] is False
    assert client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "rejected"}, headers=H(1001)).json()["error"]["code"] == "DISPATCH_ALREADY_DECIDED"
    rej = client.patch("/api/partner/dispatches/DSP-842-6", json={"decision": "rejected"}, headers=H(1004)).json()
    assert "zaxira hamkorga yuborildi" in rej["message"] and rej["dispatch"]["status"] == "reassigned"
    backup = client.get("/api/partner/dispatches", headers=H(1005)).json()["items"]
    assert len(backup) == 1 and backup[0]["is_backup"] is True and backup[0]["amount"] == 16_400_000
    assert "total_price" not in json.dumps(rej) and "platform_commission" not in json.dumps(rej)


def test_cannot_decide_for_someone_elses_dispatch(client):
    for uid in (1002, 777):
        r = client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "rejected"}, headers=H(uid))
        assert r.status_code == 404 and r.json()["error"]["code"] == "DISPATCH_NOT_FOUND"      # mavjudligi ham oshkor bo'lmaydi
    assert client.patch("/api/partner/dispatches/DSP-000-1", json={"decision": "approved"}, headers=H(1001)).status_code == 404
    assert client.get("/api/bookings").json()["items"][0]["status"] == "pending"                 # hech narsa o'zgarmadi
    assert client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "approved"}).status_code == 401
    assert client.patch("/api/partner/dispatches/DSP-842-1", json={"decision": "maybe"}, headers=H(1001)).status_code == 422


def test_manual_dispatch_patch_is_admin_only(client):
    from .authutil import anon, as_user
    body = {"decision": "approved", "actor_chat_id": 1001}
    assert anon().patch("/api/dispatches/DSP-842-1", json=body).status_code == 401            # kirmagan
    r = as_user(2).patch("/api/dispatches/DSP-842-1", json=body)                              # tashkilotchi
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    assert client.get("/api/bookings").json()["items"][0]["status"] == "pending"
    assert client.patch("/api/dispatches/DSP-842-1", json=body).status_code == 200            # admin


def test_frontend_origins_parse_and_websocket_accepts_miniapp_origin(client, monkeypatch):
    from starlette.websockets import WebSocketDisconnect
    monkeypatch.setattr(settings, "frontend_origin", "http://localhost:5173, https://app.example.org")
    assert settings.frontend_origins == ["http://localhost:5173", "https://app.example.org"]
    with TestClient(app) as c:
        with c.websocket_connect("/api/ws/updates", headers={"origin": "https://app.example.org"}) as ws:
            assert ws.receive_json() == {"type": "ready"}
            ws.send_text("ping")
            assert ws.receive_json() == {"type": "pong"}
        with pytest.raises(WebSocketDisconnect):
            with c.websocket_connect("/api/ws/updates", headers={"origin": "https://evil.example"}):
                pass


# ---------- bot: Mini App tugmalari ----------
def test_app_url_requires_https_and_adds_deep_link(monkeypatch):
    monkeypatch.setattr(settings, "miniapp_url", "")
    assert messages.app_url() is None and messages.open_app_keyboard() is None
    monkeypatch.setattr(settings, "miniapp_url", "http://insecure.example")
    assert messages.app_url() is None                                   # Telegram faqat HTTPS qabul qiladi
    monkeypatch.setattr(settings, "miniapp_url", "https://app.example.org/tg?x=1")
    assert messages.app_url("DSP-842-1") == "https://app.example.org/tg?x=1&d=DSP-842-1"
    kb = messages.decision_keyboard("DSP-842-1").inline_keyboard
    assert [b.callback_data for b in kb[0]] == ["disp:approve:DSP-842-1", "disp:reject:DSP-842-1"]
    assert kb[1][0].web_app.url.endswith("d=DSP-842-1") and kb[1][0].callback_data is None


def test_no_app_button_without_url(monkeypatch):
    monkeypatch.setattr(settings, "miniapp_url", "")
    assert len(messages.decision_keyboard("DSP-1-1").inline_keyboard) == 1


async def test_configure_menu(monkeypatch):
    bot = MenuBot()
    monkeypatch.setattr(settings, "miniapp_url", "")
    assert await configure_menu(bot) is False and bot.calls == []
    monkeypatch.setattr(settings, "miniapp_url", "https://app.example.org")
    assert await configure_menu(bot) is True and bot.calls[0].web_app.url == "https://app.example.org"
    assert await configure_menu(MenuBot(fail=True)) is False              # Telegram xatosi jarayonni to'xtatmaydi


async def test_dispatch_message_carries_app_button(client, monkeypatch):
    monkeypatch.setattr(settings, "miniapp_url", "https://app.example.org")
    reset_and_seed(); link_demo_partners()
    bot = FakeBot()
    svc = BotService(bot, loop=asyncio.get_running_loop())
    assert (await asyncio.to_thread(client.post, "/api/bookings", json=DEMO)).status_code == 201
    await svc.send_booking("KRV-2026-842")
    rows = bot.to(1001)[0].markup.inline_keyboard
    assert len(rows) == 2 and rows[1][0].web_app.url == "https://app.example.org?d=DSP-842-1"
