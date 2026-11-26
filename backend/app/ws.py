"""WebSocket: /api/ws/updates (00-hujjat 9.2). Hodisalar `events` shinasidan keladi (faqat COMMITdan keyin).

KIRISH majburiy (ikki yo'l):
  - tashkilotchi/admin: sessiya cookie'si (brauzer ulanishda o'zi yuboradi);
  - hamkor (Mini App): birinchi xabar {"type":"auth","init_data":"<Telegram initData>"}, 5 soniya ichida.
Hodisalar FAQAT tegishli kishiga boradi: admin hammasini; tashkilotchi o'z bronlarini; hamkor o'z dispatch'i bor bronlarni.
`calendar_updated` va `demo_reset` hammaga (kalendar katalogda ochiq, ID'siz). Hodisada summa yo'q, faqat ID va holat.
Himoya: Origin tekshiruvi, ulanishlar soni cheklovi, sekin mijoz uchun yuborish timeouti.
"""
import asyncio
import json
import logging
from dataclasses import dataclass

from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy import select

from . import models as m
from .auth import COOKIE, demo_user, user_from_token
from .config import settings
from .database import SessionLocal
from .miniapp_auth import InvalidInitData, validate_init_data

log = logging.getLogger("karvon.ws")
PUBLIC_TYPES = {"calendar_updated", "demo_reset"}


@dataclass(frozen=True)
class Principal:
    kind: str                 # "admin" | "organizer" | "partner"
    user_id: int | None = None
    chat_id: int | None = None


def _principal_from_cookie(token: str | None) -> Principal | None:
    with SessionLocal() as db:
        u = user_from_token(db, token) or demo_user(db)
        return Principal(u.role, user_id=u.id) if u else None


def _audience(booking_id: str) -> tuple[int | None, set[int], set[int]]:
    with SessionLocal() as db:
        owner = db.scalar(select(m.Booking.user_id).where(m.Booking.id == booking_id))
        disps = list(db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id == booking_id)))
        chats = {d.telegram_chat_id for d in disps if d.telegram_chat_id is not None}

        # Veb-hamkor (PartnerMembership) egalarini aniqlash
        partner_user_ids: set[int] = set()
        v_ids = {d.venue_id for d in disps if d.vendor_type == "venue" and d.venue_id}
        b_vid = db.scalar(select(m.Booking.venue_id).where(m.Booking.id == booking_id))
        if b_vid and any(d.vendor_type == "venue" for d in disps):
            v_ids.add(b_vid)
        h_ids = {d.source_hotel_id for d in disps if d.source_hotel_id}
        a_ids = {d.source_addon_id for d in disps if d.source_addon_id}
        for kind, ids in (("venue", v_ids), ("hotel", h_ids), ("addon", a_ids)):
            if ids:
                partner_user_ids.update(
                    db.scalars(
                        select(m.PartnerMembership.user_id).where(
                            m.PartnerMembership.entity_kind == kind, m.PartnerMembership.entity_id.in_(ids)
                        )
                    )
                )
        return owner, chats, partner_user_ids


def allowed(p: Principal, event: dict, owner: int | None, chats: set[int], partner_users: set[int] | None = None) -> bool:
    if event.get("type") in PUBLIC_TYPES or p.kind == "admin":
        return True
    if "booking_id" not in event:
        return False
    if p.kind == "organizer":
        return owner is not None and owner == p.user_id
    if p.kind == "partner":
        if p.chat_id is not None and p.chat_id in chats:
            return True
        if p.user_id is not None and partner_users and p.user_id in partner_users:
            return True
    return False


class WsManager:
    MAX_CONNECTIONS = 200
    SEND_TIMEOUT = 2.0

    def __init__(self) -> None:
        self.conns: dict[WebSocket, Principal] = {}
        self.loop: asyncio.AbstractEventLoop | None = None
        self._queue: asyncio.Queue | None = None
        self._pump_task: asyncio.Task | None = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        """Hodisalar BITTA navbat orqali ketma-ket yuboriladi: filtrlash uchun bazaga murojaat qilinadigan hodisa
        ochiq hodisadan keyin qolib ketmasin (tartib buzilmasin)."""
        self.loop, self._queue = loop, asyncio.Queue()
        self._pump_task = loop.create_task(self._pump())

    async def stop(self) -> None:
        if self._pump_task:
            self._pump_task.cancel()
            await asyncio.gather(self._pump_task, return_exceptions=True)
        self.loop = self._queue = self._pump_task = None

    async def _pump(self) -> None:
        assert self._queue is not None
        while True:
            item = await self._queue.get()
            try:
                if isinstance(item, tuple):          # ("pong", ws): oldingi hodisalardan KEYIN yuboriladi
                    await self._send(item[1], {"type": "pong"})
                else:
                    await self.broadcast(item)
            except Exception:  # noqa: BLE001  (bitta hodisa xatosi navbatni to'xtatmasin)
                log.exception("navbat elementini yuborishda xato")

    def on_event(self, event: dict) -> None:
        """events.publish tinglovchisi: istalgan thread'dan chaqiriladi."""
        if self.loop is not None and self._queue is not None and self.conns:
            self.loop.call_soon_threadsafe(self._queue.put_nowait, event)

    async def _send(self, ws: WebSocket, event: dict) -> None:
        try:
            await asyncio.wait_for(ws.send_json(event), self.SEND_TIMEOUT)
        except Exception:  # noqa: BLE001  (uzilgan yoki sekin mijoz)
            self.conns.pop(ws, None)

    async def broadcast(self, event: dict) -> None:
        owner, chats, partner_users = (None, set(), set())
        if "booking_id" in event and event.get("type") not in PUBLIC_TYPES:
            owner, chats, partner_users = await asyncio.to_thread(_audience, event["booking_id"])
        targets = [ws for ws, p in list(self.conns.items()) if allowed(p, event, owner, chats, partner_users)]
        await asyncio.gather(*[self._send(ws, event) for ws in targets])

    async def _authenticate(self, ws: WebSocket) -> Principal | None:
        p = await asyncio.to_thread(_principal_from_cookie, ws.cookies.get(COOKIE))
        if p:
            return p
        try:  # hamkor: birinchi xabar
            raw = await asyncio.wait_for(ws.receive_text(), settings.ws_auth_timeout_seconds)
            msg = json.loads(raw)
            if msg.get("type") != "auth":
                return None
            if settings.miniapp_dev_auth and isinstance(msg.get("dev_user_id"), int):  # FAQAT dev
                return Principal("partner", chat_id=msg["dev_user_id"])
            user = validate_init_data(str(msg.get("init_data", "")), settings.telegram_bot_token, settings.miniapp_auth_max_age_seconds)
            return Principal("partner", chat_id=user.id)
        except (asyncio.TimeoutError, ValueError, TypeError, InvalidInitData, WebSocketDisconnect, AttributeError):
            return None

    async def handle(self, ws: WebSocket) -> None:
        origin = ws.headers.get("origin")
        host = ws.headers.get("host", "")
        same_origin = origin is not None and origin.split("://", 1)[-1] == host   # brauzer Origin'ni soxtalashtira olmaydi
        if origin is not None and origin not in settings.frontend_origins and not same_origin:
            return await ws.close(code=1008)          # policy violation
        if len(self.conns) >= self.MAX_CONNECTIONS:
            return await ws.close(code=1013)          # try again later
        await ws.accept()
        principal = await self._authenticate(ws)
        if principal is None:
            return await ws.close(code=1008)
        self.conns[ws] = principal
        try:
            await ws.send_json({"type": "ready"})
            while True:
                if (await ws.receive_text()).strip() == "ping":
                    if self._queue is not None:
                        self._queue.put_nowait(("pong", ws))   # tartib kafolati: pong avval yuborilgan hodisalardan keyin
                    else:
                        await ws.send_json({"type": "pong"})
        except WebSocketDisconnect:
            pass
        finally:
            self.conns.pop(ws, None)


manager = WsManager()
