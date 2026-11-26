"""Bot mantig'i (Telegram'dan mustaqil, testlanadi). `bot` ob'ekti: send_message / edit_message_reply_markup.

Oqim: bron yaratilganda (event) har hamkorga FAQAT o'z qismi yuboriladi; tugma bosilganda
`dispatch_svc.apply_decision` chaqiriladi (HTTP emas). Zaxiraga o'tganda yangi hamkorga xabar ketadi;
bron bekor bo'lsa, tegishli hamkorlarga bekor qilingani aytiladi va tugmalar olib tashlanadi.
Telegram xatosi (bot bloklangan, tarmoq) asosiy jarayonni buzmaydi: dispatch `pending` qoladi, qayta yuborish mumkin.
"""
import asyncio
import logging
from dataclasses import dataclass

from sqlalchemy import select, update

from .. import models as m
from ..database import SessionLocal
from ..errors import AppError
from ..services import dispatch_svc
from . import linking, messages

log = logging.getLogger("karvon.bot")
SENDING = -1


@dataclass
class Outcome:
    alert: str | None = None          # popup (xato)
    reply: str | None = None          # xabar ostiga yoziladigan natija
    remove_keyboard: bool = False


class BotService:
    def __init__(self, bot, loop: asyncio.AbstractEventLoop | None = None, session_factory=SessionLocal):
        self.bot, self.loop, self.sf = bot, loop, session_factory
        self._pending: list = []

    # ---------- hodisalar (event shinasi sinxron, ko'pincha boshqa thread'dan chaqiriladi) ----------
    def on_event(self, event: dict) -> None:
        if self.loop is None:
            return
        fut = asyncio.run_coroutine_threadsafe(self.handle_event(event), self.loop)
        self._pending.append(fut)
        fut.add_done_callback(self._log_failure)

    @staticmethod
    def _log_failure(f) -> None:
        if not f.cancelled() and f.exception() is not None:
            log.error("bot hodisa xatosi: %s", type(f.exception()).__name__)

    async def drain(self) -> None:
        futs, self._pending = self._pending, []
        await asyncio.gather(*[asyncio.wrap_future(f) for f in futs], return_exceptions=True)

    async def handle_event(self, event: dict) -> None:
        t = event.get("type")
        if t == "booking_created":
            await self.send_booking(event["booking_id"])
        elif t == "dispatch_reassigned":
            await self.send_dispatch(event["to_dispatch_id"])
        elif t == "dispatch_updated" and event.get("status") in ("approved", "rejected", "reassigned"):
            await self.strip_buttons(event["dispatch_id"])  # qaror qaysi yo'l bilan kelsa ham (tugma yoki API) tugmalar o'chadi
        elif t == "booking_updated" and event.get("status") in ("rejected", "cancelled", "expired"):
            await self.notify_cancelled(event["booking_id"])
        elif t == "booking_updated" and event.get("status") == "approved":
            await self.notify_approved(event["booking_id"])

    # ---------- yuborish ----------
    def _claim(self, dispatch_id: str) -> dict | None:
        """Atomik 'band qilish': bir dispatch ikki marta yuborilmaydi."""
        with self.sf() as db:
            res = db.execute(update(m.BookingDispatch).where(
                m.BookingDispatch.id == dispatch_id, m.BookingDispatch.status == "pending",
                m.BookingDispatch.telegram_chat_id.is_not(None), m.BookingDispatch.telegram_message_id.is_(None),
            ).values(telegram_message_id=SENDING))
            if res.rowcount != 1:
                db.rollback()
                return None
            d = db.get(m.BookingDispatch, dispatch_id)
            b = db.get(m.Booking, d.booking_id)
            v = db.get(m.Venue, b.venue_id)
            info = dict(chat_id=d.telegram_chat_id, text=messages.dispatch_text(
                b.id, v.name if v else "-", d.vendor_name, d.payload_summary, d.amount, bool(d.is_backup)))
            db.commit()
            return info

    def _set_message_id(self, dispatch_id: str, message_id: int | None) -> None:
        with self.sf() as db:
            db.execute(update(m.BookingDispatch).where(m.BookingDispatch.id == dispatch_id).values(telegram_message_id=message_id))
            db.commit()

    async def send_dispatch(self, dispatch_id: str) -> bool:
        info = await asyncio.to_thread(self._claim, dispatch_id)
        if info is None:
            return False
        try:
            msg = await self.bot.send_message(chat_id=info["chat_id"], text=info["text"],
                                              reply_markup=messages.decision_keyboard(dispatch_id))
        except Exception as e:  # noqa: BLE001
            log.warning("telegram yuborilmadi: dispatch=%s xato=%s", dispatch_id, type(e).__name__)
            await asyncio.to_thread(self._set_message_id, dispatch_id, None)  # qayta urinish mumkin
            return False
        await asyncio.to_thread(self._set_message_id, dispatch_id, msg.message_id)
        return True

    def _pending_ids(self, booking_id: str) -> list[str]:
        with self.sf() as db:
            return [d.id for d in db.scalars(select(m.BookingDispatch).where(
                m.BookingDispatch.booking_id == booking_id, m.BookingDispatch.status == "pending",
                m.BookingDispatch.telegram_chat_id.is_not(None), m.BookingDispatch.telegram_message_id.is_(None)
            ).order_by(m.BookingDispatch.id))]

    async def send_booking(self, booking_id: str) -> None:
        for did in await asyncio.to_thread(self._pending_ids, booking_id):
            await self.send_dispatch(did)

    async def send_many(self, dispatch_ids: list[str]) -> None:
        for did in dispatch_ids:
            await self.send_dispatch(did)

    def _message_ref(self, dispatch_id: str) -> tuple[int, int] | None:
        with self.sf() as db:
            d = db.get(m.BookingDispatch, dispatch_id)
            if d is None or not d.telegram_chat_id or not d.telegram_message_id or d.telegram_message_id < 0:
                return None
            return d.telegram_chat_id, d.telegram_message_id

    async def strip_buttons(self, dispatch_id: str) -> None:
        ref = await asyncio.to_thread(self._message_ref, dispatch_id)
        if ref is None:
            return
        try:
            await self.bot.edit_message_reply_markup(chat_id=ref[0], message_id=ref[1], reply_markup=None)
        except Exception as e:  # noqa: BLE001  (allaqachon o'chirilgan: "message is not modified")
            log.debug("tugmalarni o‘chirib bo‘lmadi: dispatch=%s xato=%s", dispatch_id, type(e).__name__)

    def _to_cancel(self, booking_id: str) -> list[tuple[str, int, int | None, str]]:
        with self.sf() as db:
            return [(d.id, d.telegram_chat_id, d.telegram_message_id, d.status) for d in db.scalars(select(m.BookingDispatch).where(
                m.BookingDispatch.booking_id == booking_id, m.BookingDispatch.status.in_(["pending", "approved"]),
                m.BookingDispatch.telegram_chat_id.is_not(None)))]

    async def notify_cancelled(self, booking_id: str) -> None:
        for _id, chat, msg_id, status in await asyncio.to_thread(self._to_cancel, booking_id):
            if not msg_id or msg_id < 0:
                continue  # hamkorga hech qachon yuborilmagan: xabar kerak emas
            try:
                if status == "pending":
                    await self.bot.edit_message_reply_markup(chat_id=chat, message_id=msg_id, reply_markup=None)
                await self.bot.send_message(chat_id=chat, text=messages.cancelled_text(booking_id))
            except Exception as e:  # noqa: BLE001
                log.warning("bekor xabari yuborilmadi: dispatch=%s xato=%s", _id, type(e).__name__)

    def _approved_recipients(self, booking_id: str) -> tuple[str, list[int]] | None:
        with self.sf() as db:
            b = db.get(m.Booking, booking_id)
            if b is None or b.status != "approved":
                return None
            v = db.get(m.Venue, b.venue_id) if b.venue_id else None
            chats = list(dict.fromkeys(
                d.telegram_chat_id for d in db.scalars(select(m.BookingDispatch).where(
                    m.BookingDispatch.booking_id == booking_id, m.BookingDispatch.status == "approved",
                    m.BookingDispatch.telegram_chat_id.is_not(None),
                ))
                if d.telegram_chat_id
            ))
            return (v.name if v else (b.event_title or "-")), chats

    async def notify_approved(self, booking_id: str) -> None:
        info = await asyncio.to_thread(self._approved_recipients, booking_id)
        if not info or not info[1]:
            return
        venue_name, chats = info
        url = messages.contract_url(booking_id)
        text = messages.contract_ready_text(booking_id, venue_name, url)
        markup = messages.contract_keyboard(url)
        for chat_id in chats:
            try:
                await self.bot.send_message(chat_id=chat_id, text=text, reply_markup=markup)
            except Exception as e:  # noqa: BLE001
                log.warning("tasdiq xabari yuborilmadi: booking=%s xato=%s", booking_id, type(e).__name__)

    # ---------- qaror ----------
    def _apply(self, dispatch_id: str, decision: str, actor: int) -> dict:
        with self.sf() as db:
            return dispatch_svc.apply_decision(db, dispatch_id, decision, actor)

    async def decide(self, actor_chat_id: int, action: str, dispatch_id: str) -> Outcome:
        if action not in ("approve", "reject"):
            return Outcome(alert="Noma’lum amal.")
        decision = "approved" if action == "approve" else "rejected"
        try:
            res = await asyncio.to_thread(self._apply, dispatch_id, decision, actor_chat_id)
        except AppError as e:
            return Outcome(alert=e.message, remove_keyboard=e.code in ("DISPATCH_ALREADY_DECIDED", "BOOKING_CLOSED"))
        if not res["changed"]:
            return Outcome(reply="Qaror avvalroq qabul qilingan.", remove_keyboard=True)
        if decision == "approved":
            return Outcome(reply="Tasdiqlandi.", remove_keyboard=True)
        return Outcome(reply=f"Rad etildi. {res['message']}", remove_keyboard=True)

    # ---------- ulash ----------
    def _link(self, kind: str, entity_id: str, chat_id: int):
        with self.sf() as db:
            return linking.link_entity(db, kind, entity_id, chat_id)

    async def link_invite(self, chat_id: int, payload: str) -> tuple[str, list[str]]:
        entity_id = linking.parse_invite(payload)
        kind = linking.kind_of(entity_id) if entity_id else None
        if not entity_id or not kind:
            return "Havola noto‘g‘ri yoki eskirgan. KARVON administratoridan yangi havola oling.", []
        name, pending = await asyncio.to_thread(self._link, kind, entity_id, chat_id)
        if name is None:
            return "Havola noto‘g‘ri yoki eskirgan. KARVON administratoridan yangi havola oling.", []
        return f"Ulandi: {name}. Endi shu hamkorning buyurtmalari shu yerga keladi.", pending

    async def link_open(self, chat_id: int, kind: str, entity_id: str, open_linking: bool) -> tuple[str, list[str]]:
        if not open_linking or kind not in linking.KINDS:
            return "Bu usul o‘chirilgan. Administrator bergan havoladan foydalaning.", []
        name, pending = await asyncio.to_thread(self._link, kind, entity_id, chat_id)
        if name is None:
            return "Hamkor topilmadi.", []
        return f"Ulandi: {name}.", pending

    def _link_all(self, chat_id: int):
        with self.sf() as db:
            return linking.link_all_entities(db, chat_id)

    def _link_demo_booking(self, chat_id: int, booking_id: str | None):
        with self.sf() as db:
            return linking.link_demo_booking(db, chat_id, booking_id)

    async def link_demo_all(self, chat_id: int, open_linking: bool, booking_id: str | None = None) -> tuple[str, list[str]]:
        if not open_linking:
            return "Demo ulash o‘chirilgan. Administrator bergan havoladan foydalaning.", []
        total, pending = await asyncio.to_thread(self._link_demo_booking, chat_id, booking_id)
        focus = f" #{booking_id} bo‘yicha so‘rovlar yuborilmoqda." if booking_id else " Endi saytdan bron yuborishingiz bilan so‘rovlar shu yerga keladi."
        return (
            f"Demo rejim yoqildi! Barcha {total} ta hamkor (3 ta zal, 3 ta mehmonxona, 3 ta keytering, 3 ta transport, volontyorlar va poligrafiya) shu chatga ulandi.{focus}",
            pending,
        )

    def _entities(self, kind: str):
        with self.sf() as db:
            return linking.list_entities(db, kind)

    async def entities(self, kind: str) -> list[tuple[str, str]]:
        return await asyncio.to_thread(self._entities, kind)
