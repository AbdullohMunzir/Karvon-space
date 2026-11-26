"""8-qadam: haqiqiy aiogram Dispatcher + soxta sessiya (tarmoqsiz): /start, filtrlar, callback parsing."""
import asyncio
from datetime import datetime

import pytest
from aiogram import Bot, Dispatcher
from aiogram.client.session.base import BaseSession
from aiogram.methods import AnswerCallbackQuery, EditMessageReplyMarkup, SendMessage
from aiogram.types import Chat, Message
from fastapi.testclient import TestClient

from app import events
from app.bot import linking
from app.bot.main import build_router
from app.bot.service import BotService
from app.config import settings
from app.main import app
from app.seed import reset_and_seed
from .botfakes import DEMO, add_split_hotels_and_backups, booking_status, link_demo_partners


class FakeSession(BaseSession):
    def __init__(self):
        super().__init__()
        self.calls, self.n = [], 0

    async def close(self):
        pass

    async def stream_content(self, *a, **k):
        if False:
            yield b""

    async def make_request(self, bot, method, timeout=None):
        self.calls.append(method)
        if isinstance(method, SendMessage):
            self.n += 1
            return Message(message_id=self.n, date=datetime.now(), chat=Chat(id=method.chat_id, type="private"), text=method.text)
        return True

    def of(self, cls):
        return [c for c in self.calls if isinstance(c, cls)]


def upd(i, **kw):
    return {"update_id": i, **kw}


def msg(chat, text, ctype="private", uid=None):
    return {"message_id": 1, "date": 0, "chat": {"id": chat, "type": ctype}, "from": {"id": uid or chat, "is_bot": False, "first_name": "T"},
            "text": text, "entities": [{"type": "bot_command", "offset": 0, "length": 6}] if text.startswith("/") else []}


def cb(uid, data, chat=None, ctype="private", date=0):
    # date=0: Telegram 48 soatdan eski xabarni InaccessibleMessage qilib yuboradi
    return {"id": "1", "from": {"id": uid, "is_bot": False, "first_name": "T"}, "chat_instance": "x", "data": data,
            "message": {"message_id": 7, "date": date, "chat": {"id": chat or uid, "type": ctype}, "text": "x"}}


@pytest.fixture()
async def env():
    reset_and_seed()
    sess = FakeSession()
    bot = Bot(token="123456:TESTTOKEN", session=sess)
    service = BotService(bot, loop=asyncio.get_running_loop())
    dp = Dispatcher()
    dp.include_router(build_router(service))
    events.subscribe(service.on_event)
    yield dp, bot, sess, service
    events.unsubscribe(service.on_event)


async def test_callback_button_end_to_end(env):
    dp, bot, sess, service = env
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    r = await asyncio.to_thread(TestClient(app).post, "/api/bookings", json=DEMO)
    assert r.status_code == 201
    await service.drain()
    assert len(sess.of(SendMessage)) == 6
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(1, callback_query=cb(1001, "disp:approve:DSP-842-1")))
    assert booking_status("KRV-2026-842") == "partial"
    await service.drain()
    assert sess.of(AnswerCallbackQuery)[0].show_alert in (None, False)
    assert sess.of(EditMessageReplyMarkup)[0].reply_markup is None          # tugmalar o'chdi
    assert sess.of(SendMessage)[0].text == "Tasdiqlandi."
    # begona foydalanuvchi bosganda: popup, hech narsa o'zgarmaydi
    await service.drain()
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(2, callback_query=cb(999, "disp:approve:DSP-842-2")))
    ans = sess.of(AnswerCallbackQuery)[0]
    assert ans.show_alert is True and "sizga tegishli emas" in ans.text
    assert sess.of(EditMessageReplyMarkup) == [] and sess.of(SendMessage) == []
    # rad etish zaxira hamkorga xabar yuboradi (event -> bot)
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(3, callback_query=cb(1004, "disp:reject:DSP-842-6")))
    await service.drain()
    sent = {(c.chat_id, c.text.split("\n")[0]) for c in sess.of(SendMessage)}
    assert (1005, "Zaxira hamkor sifatida so‘rov #KRV-2026-842") in sent
    assert any(c.chat_id == 1004 and "zaxira hamkorga yuborildi" in c.text for c in sess.of(SendMessage))


async def test_start_with_invite_links_and_delivers_outstanding(env, monkeypatch):
    dp, bot, sess, service = env
    monkeypatch.setattr(settings, "bot_invite_secret", "s3cret")
    await asyncio.to_thread(TestClient(app).post, "/api/bookings", json=DEMO)
    await service.drain()
    await dp.feed_raw_update(bot, upd(1, message=msg(555, f"/start {linking.invite_payload('v-far-1')}")))
    texts = [c.text for c in sess.of(SendMessage)]
    assert texts[0].startswith("Ulandi:") and texts[1].startswith("Yangi bron so‘rovi #KRV-2026-842")
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(2, message=msg(556, "/start v-far-1_badbadbad0")))
    assert "noto‘g‘ri" in sess.of(SendMessage)[0].text


async def test_start_demo_booking_deep_link_links_and_delivers(env, monkeypatch):
    dp, bot, sess, service = env
    monkeypatch.setattr(settings, "bot_open_linking", True)
    r = await asyncio.to_thread(
        TestClient(app).post,
        "/api/bookings",
        json={"venue_id": "v-far-1", "org_name": "Silk Road MChJ", "org_inn": "309482715", "start_day": 16, "duration_days": 1, "addon_ids": ["a-far-catering", "a-far-travel"]},
    )
    assert r.status_code == 201
    bid = r.json()["id"]
    await service.drain()
    assert sess.of(SendMessage) == []  # avval ulanmagan

    await dp.feed_raw_update(bot, upd(10, message=msg(888, f"/start demo_{bid}")))
    texts = [c.text for c in sess.of(SendMessage)]
    assert any("Demo rejim yoqildi" in t for t in texts)
    assert any(f"Yangi bron so‘rovi #{bid}" in t for t in texts)
    assert len([t for t in texts if f"Yangi bron so‘rovi #{bid}" in t]) == 3  # zal + keytering + transport


async def test_start_without_args_and_private_only(env, monkeypatch):
    dp, bot, sess, _ = env
    await dp.feed_raw_update(bot, upd(1, message=msg(10, "/start")))
    assert "havolani oching" in sess.of(SendMessage)[0].text and sess.of(SendMessage)[0].reply_markup is None
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(2, message=msg(-100, "/start", ctype="group", uid=10)))
    assert "shaxsiy chatda" in sess.of(SendMessage)[0].text
    sess.calls.clear()
    monkeypatch.setattr(settings, "bot_open_linking", True)
    await dp.feed_raw_update(bot, upd(3, message=msg(10, "/start")))
    kb = sess.of(SendMessage)[0].reply_markup.inline_keyboard
    assert [row[0].callback_data for row in kb] == ["lk:role:venue", "lk:role:hotel", "lk:role:catering", "lk:role:transport", "lk:role:service", "lk:demo_all"]


async def test_demo_all_links_all_partners_and_approved_sends_contract(env, monkeypatch):
    dp, bot, sess, service = env
    monkeypatch.setattr(settings, "bot_open_linking", True)
    await dp.feed_raw_update(bot, upd(1, callback_query=cb(777, "lk:demo_all")))
    assert "Demo rejim yoqildi!" in sess.of(SendMessage)[0].text

    sess.calls.clear()
    r = await asyncio.to_thread(
        TestClient(app).post,
        "/api/bookings",
        json={"venue_id": "v-far-1", "org_name": "Silk Road MChJ", "org_inn": "309482715", "start_day": 16, "duration_days": 1},
    )
    assert r.status_code == 201
    await service.drain()
    disp_id = r.json()["dispatches"][0]["id"]
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(2, callback_query=cb(777, f"disp:approve:{disp_id}")))
    await service.drain()
    assert any("BARCHA hamkorlar tomonidan tasdiqlandi" in m.text for m in sess.of(SendMessage))


async def test_open_linking_menu_flow_and_off_switch(env, monkeypatch):
    dp, bot, sess, _ = env
    await dp.feed_raw_update(bot, upd(1, callback_query=cb(10, "lk:set:venue:v-far-1")))      # flag o'chiq
    assert sess.of(AnswerCallbackQuery)[0].show_alert is True and sess.of(SendMessage) == []
    monkeypatch.setattr(settings, "bot_open_linking", True)
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(2, callback_query=cb(10, "lk:role:catering")))
    assert len(sess.of(SendMessage)[0].reply_markup.inline_keyboard) == 3                      # 3 ta hudud keyteringi
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(3, callback_query=cb(10, "lk:set:catering:a-far-catering")))
    assert sess.of(SendMessage)[0].text == "Ulandi: Vodiy Keytering Servis."
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(4, callback_query=cb(10, "lk:set:transport:a-far-travel")))
    assert sess.of(SendMessage)[0].text == "Ulandi: Fergana Trans Fleet."
    sess.calls.clear()
    await dp.feed_raw_update(bot, upd(5, callback_query=cb(-5, "lk:set:venue:v-far-1", ctype="group")))  # guruhda ulash yo'q
    assert sess.of(AnswerCallbackQuery)[0].show_alert is True


async def test_callback_works_for_accessible_and_inaccessible_messages(env):
    dp, bot, sess, service = env
    link_demo_partners()
    add_split_hotels_and_backups(link_chats=True)
    await asyncio.to_thread(TestClient(app).post, "/api/bookings", json=DEMO)
    await service.drain()
    for i, (did, date) in enumerate((("DSP-842-1", 1_700_000_000), ("DSP-842-5", 0)), start=1):
        sess.calls.clear()
        chat = 1001 if did == "DSP-842-1" else 1003
        await dp.feed_raw_update(bot, upd(i, callback_query=cb(chat, f"disp:approve:{did}", date=date)))
        await service.drain()
        assert any(e.message_id == 7 and e.reply_markup is None for e in sess.of(EditMessageReplyMarkup))  # bosilgan xabar (kirish yo'li)
        assert sess.of(SendMessage)[0].text == "Tasdiqlandi."
