"""8-qadam: bot mantig'i (Telegram o'rniga FakeBot)."""
import asyncio

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import events, models as m
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from app.bot import linking, messages
from app.bot.service import BotService
from .botfakes import DEMO, FakeBot, add_split_hotels_and_backups, booking_status, link_demo_partners, stored_message_ids

BID = "KRV-2026-842"


@pytest.fixture()
def client():
    reset_and_seed()
    return TestClient(app)


@pytest.fixture()
async def svc(client):
    bot = FakeBot()
    s = BotService(bot, loop=asyncio.get_running_loop())
    events.subscribe(s.on_event)   # ishlab chiqarishdagi yo'l: event -> run_coroutine_threadsafe
    yield s
    events.unsubscribe(s.on_event)


async def create(client, **kw):
    r = await asyncio.to_thread(client.post, "/api/bookings", json={**DEMO, **kw})
    assert r.status_code == 201, r.text
    return r.json()


async def test_each_partner_gets_only_their_part(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    b = await create(client)
    await svc.drain()
    bot = svc.bot
    assert len(bot.sent) == 6
    assert (len(bot.to(1001)), len(bot.to(1002)), len(bot.to(1003)), len(bot.to(1004))) == (1, 3, 1, 1)
    by_id = {d["id"]: d for d in b["dispatches"]}
    secrets = [messages.fmt_money(b["total_price"]), messages.fmt_money(b["subtotal"]), "309482715", "Silk Road", "komissiya"]
    if b["platform_commission"]:
        secrets.append(messages.fmt_money(b["platform_commission"]))
    for s in bot.sent:
        did = s.markup.inline_keyboard[0][0].callback_data.split(":", 2)[2]
        mine = by_id[did]
        assert messages.fmt_money(mine["amount"]) in s.text and mine["payload_summary"] in s.text
        others = [messages.fmt_money(d["amount"]) for i, d in by_id.items() if i != did and d["amount"] != mine["amount"]]
        assert not any(o in s.text for o in others), s.text
        assert not any(x in s.text for x in secrets), s.text
        assert [btn.callback_data for btn in s.markup.inline_keyboard[0]] == [f"disp:approve:{did}", f"disp:reject:{did}"]
    assert "37 000 000 so‘m" in bot.to(1001)[0].text and "154" not in bot.to(1001)[0].text
    assert all(v > 0 for v in stored_message_ids().values())


async def test_no_duplicate_sends(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await create(client)
    await svc.drain()
    await svc.send_booking(BID)
    await asyncio.gather(svc.send_dispatch("DSP-842-1"), svc.send_dispatch("DSP-842-1"))
    assert len(svc.bot.sent) == 6


async def test_decisions_and_authorization(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await create(client)
    await svc.drain()
    bad = await svc.decide(999, "approve", "DSP-842-1")
    assert "sizga tegishli emas" in bad.alert and not bad.remove_keyboard and booking_status(BID) == "pending"
    ok = await svc.decide(1001, "approve", "DSP-842-1")
    assert ok.reply == "Tasdiqlandi." and ok.remove_keyboard and booking_status(BID) == "partial"
    again = await svc.decide(1001, "approve", "DSP-842-1")                 # ikki marta bosish
    assert "avvalroq" in again.reply and again.remove_keyboard
    conflict = await svc.decide(1001, "reject", "DSP-842-1")
    assert conflict.alert and conflict.remove_keyboard
    assert (await svc.decide(1001, "boom", "DSP-842-1")).alert == "Noma’lum amal."


async def test_reject_goes_to_backup_partner_phone(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await create(client)
    await svc.drain()
    out = await svc.decide(1004, "reject", "DSP-842-6")
    assert "zaxira hamkorga yuborildi" in out.reply
    await svc.drain()
    msg = svc.bot.to(1005)
    assert len(msg) == 1 and msg[0].text.startswith("Zaxira hamkor sifatida so‘rov #KRV-2026-842")
    assert "16 400 000 so‘m" in msg[0].text and msg[0].markup.inline_keyboard[0][0].callback_data == "disp:approve:DSP-842-7"
    ok = await svc.decide(1005, "approve", "DSP-842-7")                    # zaxira hamkor tasdiqlay oladi
    assert ok.reply == "Tasdiqlandi."


async def test_booking_cancel_notifies_partners_and_removes_buttons(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await create(client)
    await svc.drain()
    await svc.decide(1003, "approve", "DSP-842-5")                         # ekspo tasdiqladi
    svc.bot.sent.clear()
    out = await svc.decide(1001, "reject", "DSP-842-1")                    # zal rad etdi -> bron bekor
    assert "bekor qilindi" in out.reply
    await svc.drain()
    cancelled = "Bron #KRV-2026-842 bekor qilindi"
    assert len(svc.bot.to(1002)) == 3 and all(cancelled in s.text for s in svc.bot.to(1002))   # kutayotgan mehmonxonalar
    assert len(svc.bot.to(1003)) == 1 and len(svc.bot.to(1004)) == 1       # tasdiqlagan ekspo ham, kutayotgan transfer ham
    assert svc.bot.to(1001) == []                                          # rad etgan zalga takroriy xabar yo'q
    removed = {(c, mid) for c, mid, mk in svc.bot.edits if mk is None}
    ids = stored_message_ids()
    pending_msgs = {(1002, ids["DSP-842-2"]), (1002, ids["DSP-842-3"]), (1002, ids["DSP-842-4"]), (1004, ids["DSP-842-6"])}
    assert pending_msgs <= removed                                         # kutayotgan 3 mehmonxona + transfer tugmalari o'chdi
    assert removed == pending_msgs | {(1001, ids["DSP-842-1"]), (1003, ids["DSP-842-5"])}  # + qaror qilingan zal va ekspo


async def test_telegram_failure_does_not_break_flow_and_can_be_retried(client, svc):
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    svc.bot.fail_chats = {1002}
    b = await create(client)
    await svc.drain()
    assert b["status"] == "pending" and {s.chat_id for s in svc.bot.sent} == {1001, 1003, 1004}
    ids = stored_message_ids()
    assert [ids[f"DSP-842-{i}"] for i in (2, 3, 4)] == [None, None, None]  # qayta urinish mumkin
    svc.bot.fail_chats = set()
    await svc.send_booking(BID)
    assert len(svc.bot.to(1002)) == 3 and len(svc.bot.sent) == 6


async def test_unlinked_partners_are_skipped_then_get_outstanding_after_linking(client, svc, monkeypatch):
    add_split_hotels_and_backups(link_chats=False)
    await create(client)                                                   # hech kim ulanmagan
    await svc.drain()
    assert svc.bot.sent == []
    monkeypatch.setattr(settings, "bot_invite_secret", "test-secret")
    reply, pending = await svc.link_invite(555, linking.invite_payload("v-far-1"))
    assert reply.startswith("Ulandi: ") and pending == ["DSP-842-1"]
    await svc.send_many(pending)
    assert [s.chat_id for s in svc.bot.sent] == [555] and "zal ijarasi" in svc.bot.sent[0].text
    with SessionLocal() as db:
        assert db.get(m.Venue, "v-far-1").telegram_chat_id == 555
    # mehmonxona nomi bo'yicha kutayotgan dispatch'lar ham bog'lanadi
    _, pending = await svc.link_invite(556, linking.invite_payload("ph-far-1"))
    assert pending == ["DSP-842-3"]


async def test_invite_links_are_unforgeable(client, svc, monkeypatch):
    monkeypatch.setattr(settings, "bot_invite_secret", "test-secret")
    good = linking.invite_payload("v-far-1")
    code = good.rsplit("_", 1)[1]
    for bad in (f"v-far-1_{'0' * 10}", f"v-sam-1_{code}", "v-far-1", "nonsense", "_", f"x-1_{code}", f"v-yoq-9_{linking.invite_code('v-yoq-9')}"):
        reply, pending = await svc.link_invite(777, bad)
        assert "noto‘g‘ri" in reply and pending == [], bad
    with SessionLocal() as db:
        assert db.scalar(select(m.Venue.telegram_chat_id).where(m.Venue.id == "v-far-1")) is None
    monkeypatch.setattr(settings, "bot_invite_secret", "")
    assert "noto‘g‘ri" in (await svc.link_invite(777, good))[0]            # kalit yo'q: invite o'chiq
    with pytest.raises(RuntimeError):
        linking.invite_code("v-far-1")


async def test_open_linking_is_off_by_default(client, svc):
    reply, pending = await svc.link_open(888, "venue", "v-far-1", open_linking=False)
    assert "o‘chirilgan" in reply and pending == []
    reply, _ = await svc.link_open(888, "venue", "v-far-1", open_linking=True)
    assert reply == "Ulandi: Farg‘ona Business & Expo Pavilyoni."
    assert (await svc.link_open(888, "hotel", "ph-yoq-9", True))[0] == "Hamkor topilmadi."
    assert (await svc.link_open(888, "xxx", "v-far-1", True))[0].startswith("Bu usul")
    items = await svc.entities("addon")
    assert len(items) == 6 and ("a-far-travel", "Fergana Trans Fleet · Transport") in items
    catering_items = await svc.entities("catering")
    assert len(catering_items) == 3 and ("a-far-catering", "Vodiy Keytering Servis") in catering_items
    transport_items = await svc.entities("transport")
    assert len(transport_items) == 3 and ("a-far-travel", "Fergana Trans Fleet") in transport_items
    add_split_hotels_and_backups()
    assert all(eid != "a-far-travel-backup" for eid, _ in await svc.entities("addon"))


def test_pagination_keyboard():
    items = [(f"v-{i}", f"Nom {i}") for i in range(20)]
    kb = messages.entities_keyboard("venue", items, 1).inline_keyboard
    assert len(kb) == 9 and [b.callback_data for b in kb[-1]] == ["lk:pg:venue:0", "lk:pg:venue:2"]
    assert all(len(b.callback_data.encode()) <= 64 for row in messages.entities_keyboard("addon", [("a-far-travel-backup", "x")], 0).inline_keyboard for b in row)


async def test_bot_disabled_without_token(monkeypatch):
    from app.bot.main import start_bot
    monkeypatch.setattr(settings, "bot_enabled", False)
    assert await start_bot() is None
    monkeypatch.setattr(settings, "bot_enabled", True)
    monkeypatch.setattr(settings, "telegram_bot_token", "")
    assert await start_bot() is None


def test_health_reports_bot_state(client):
    assert client.get("/api/health").json() == {"status": "ok", "bot": "disabled"}


async def test_buttons_removed_for_any_decision_route(client, svc):
    """Qaror API orqali kelsa ham (tugma emas), telefondagi xabarning tugmalari o'chadi."""
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await create(client)
    await svc.drain()
    refs = {d: m_id for d, m_id in stored_message_ids().items()}
    svc.bot.edits.clear()
    r = await asyncio.to_thread(client.patch, "/api/dispatches/DSP-842-1", json={"decision": "approved", "actor_chat_id": 1001})
    assert r.status_code == 200
    await asyncio.to_thread(client.patch, "/api/dispatches/DSP-842-6", json={"decision": "rejected", "actor_chat_id": 1004})
    await svc.drain()
    stripped = {(c, mid) for c, mid, mk in svc.bot.edits if mk is None}
    assert (1001, refs["DSP-842-1"]) in stripped        # tasdiqlangan
    assert (1004, refs["DSP-842-6"]) in stripped        # zaxiraga o'tgan
    assert (1002, refs["DSP-842-2"]) not in stripped    # hali kutayotgan: tugmalari qoladi


async def test_service_partners_link_and_receive_volunteers_polygraphy_dispatches(client, svc):
    r_vol, p_vol = await svc.link_open(9001, "service", "sp-volunteers-uz", open_linking=True)
    r_poly, p_poly = await svc.link_open(9002, "service", "sp-polygraphy-uz", open_linking=True)
    assert "Volontyorlar" in r_vol and p_vol == []
    assert "Polygraphy" in r_poly and p_poly == []

    res = await asyncio.to_thread(
        client.post,
        "/api/bookings",
        json={
            "venue_id": "v-far-1",
            "org_name": "Silk Road Consulting MChJ",
            "org_inn": "309482715",
            "start_date": "2027-04-12",
            "duration_days": 1,
            "time_slot": "09:00-18:00",
            "volunteers_config": {"count": 6},
            "polygraphy_config": {"banner_count": 1, "rollup_count": 2, "x_stand_count": 0, "delegate_pack_count": 50},
        },
    )
    assert res.status_code == 201
    await svc.drain()
    vol_msgs = svc.bot.to(9001)
    poly_msgs = svc.bot.to(9002)
    assert len(vol_msgs) == 1 and "6 ta volontyor" in vol_msgs[0].text
    assert len(poly_msgs) == 1 and "50 ta Delegat to‘plami (Payok)" in poly_msgs[0].text


async def test_catering_and_transport_link_and_receive_separate_messages(client, svc):
    r_cat, p_cat = await svc.link_open(9101, "catering", "a-far-catering", open_linking=True)
    r_tr, p_tr = await svc.link_open(9102, "transport", "a-far-travel", open_linking=True)
    assert r_cat == "Ulandi: Vodiy Keytering Servis." and p_cat == []
    assert r_tr == "Ulandi: Fergana Trans Fleet." and p_tr == []

    res = await asyncio.to_thread(
        client.post,
        "/api/bookings",
        json={
            "venue_id": "v-far-1",
            "org_name": "Silk Road Consulting MChJ",
            "org_inn": "309482715",
            "start_date": "2027-06-10",
            "duration_days": 1,
            "with_host": True,
            "addon_ids": ["a-far-catering", "a-far-travel"],
        },
    )
    assert res.status_code == 201
    await svc.drain()
    cat_msgs = svc.bot.to(9101)
    tr_msgs = svc.bot.to(9102)
    assert len(cat_msgs) == 1 and "Vodiy Keytering Servis" in cat_msgs[0].text and "Host" not in cat_msgs[0].text
    assert len(tr_msgs) == 1 and "Fergana Trans Fleet" in tr_msgs[0].text and "Host bilan" in tr_msgs[0].text
