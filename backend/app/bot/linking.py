"""Hamkorni Telegram chat_id ga bog'lash.

XAVFSIZLIK: har kim /start bosib istalgan hamkorga aylana olsa, begona buyurtma ma'lumotlarini ko'radi va
qaror qabul qila oladi. Shuning uchun asosiy yo'l: administrator bergan INVITE KOD (HMAC, kalit .env da):
    /start <entity_id>_<kod>     (CLI: python -m app.bot.invite <entity_id>)
Menyu orqali ulash (kodsiz) faqat BOT_OPEN_LINKING=true (demo) bo'lganda ishlaydi.
"""
import hashlib
import hmac

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings

KINDS = {
    "venue": m.Venue,
    "hotel": m.PartnerHotel,
    "catering": m.Addon,
    "transport": m.Addon,
    "addon": m.Addon,
    "service": m.ServicePartner,
}


def invite_code(entity_id: str) -> str:
    if not settings.bot_invite_secret:
        raise RuntimeError("BOT_INVITE_SECRET .env da berilmagan")
    return hmac.new(settings.bot_invite_secret.encode(), entity_id.encode(), hashlib.sha256).hexdigest()[:10]


def invite_payload(entity_id: str) -> str:
    return f"{entity_id}_{invite_code(entity_id)}"


def parse_invite(payload: str) -> str | None:
    """To'g'ri bo'lsa entity_id, aks holda None. Kod doimiy vaqtda solishtiriladi."""
    if not settings.bot_invite_secret or "_" not in payload:
        return None
    entity_id, code = payload.rsplit("_", 1)
    return entity_id if hmac.compare_digest(code, invite_code(entity_id)) else None


def kind_of(entity_id: str) -> str | None:
    for prefix, kind in (("ph-", "hotel"), ("v-", "venue"), ("a-", "addon"), ("sp-", "service")):
        if entity_id.startswith(prefix):
            return kind
    return None


def list_entities(db: Session, kind: str) -> list[tuple[str, str]]:
    model = KINDS[kind]
    stmt = select(model).order_by(model.id)
    if kind == "catering":
        stmt = stmt.where(m.Addon.is_backup == 0, m.Addon.vendor_type == "catering")
        return [(a.id, a.provider_name) for a in db.scalars(stmt)]
    if kind == "transport":
        stmt = stmt.where(m.Addon.is_backup == 0, m.Addon.vendor_type.in_(("transport", "catering_transfer")))
        return [(a.id, a.provider_name) for a in db.scalars(stmt)]
    if kind == "addon":
        stmt = stmt.where(m.Addon.is_backup == 0)
        return [(a.id, f"{a.provider_name} · {a.category}") for a in db.scalars(stmt)]
    if kind == "service":
        stmt = stmt.where(m.ServicePartner.is_active == 1, ~m.ServicePartner.id.contains("-backup"))
    return [(r.id, r.name) for r in db.scalars(stmt)]


def link_entity(db: Session, kind: str, entity_id: str, chat_id: int) -> tuple[str | None, list[str]]:
    """chat_id ni yozadi va shu hamkorning hali yuborilmagan (chat_id'siz) pending dispatch'larini unga bog'laydi."""
    ent = db.get(KINDS[kind], entity_id)
    if ent is None:
        return None, []
    ent.telegram_chat_id = chat_id
    q = select(m.BookingDispatch).where(m.BookingDispatch.status == "pending", m.BookingDispatch.telegram_chat_id.is_(None))
    if kind == "venue":
        q = q.join(m.Booking, m.Booking.id == m.BookingDispatch.booking_id).where(
            m.BookingDispatch.vendor_type == "venue", m.Booking.venue_id == entity_id)
    elif kind == "hotel":
        q = q.where(m.BookingDispatch.vendor_type == "hotel", m.BookingDispatch.vendor_name == ent.name)
    elif kind == "service":
        q = q.where(m.BookingDispatch.vendor_type == ent.vendor_type)
    else:
        q = q.where(m.BookingDispatch.source_addon_id == entity_id)
    pending = list(db.scalars(q))
    for d in pending:
        d.telegram_chat_id = chat_id
    db.commit()
    name = ent.provider_name if kind in ("addon", "catering", "transport") else ent.name
    return name, [d.id for d in pending]


def link_all_entities(db: Session, chat_id: int) -> tuple[int, list[str]]:
    """Demo rejim: barcha zallar, mehmonxonalar va qo'shimcha xizmatlarni bitta chatga ulaydi."""
    total = 0
    for model in dict.fromkeys(KINDS.values()):
        rows = list(db.scalars(select(model)))
        for r in rows:
            r.telegram_chat_id = chat_id
            total += 1
    pending = list(
        db.scalars(
            select(m.BookingDispatch).where(
                m.BookingDispatch.status == "pending", m.BookingDispatch.telegram_chat_id.is_(None)
            )
        )
    )
    for d in pending:
        d.telegram_chat_id = chat_id
    db.commit()
    return total, [d.id for d in pending]


def link_demo_booking(db: Session, chat_id: int, booking_id: str | None = None) -> tuple[int, list[str]]:
    """Demo/hakamlar uchun: barcha hamkorlarni chatga ulaydi va tanlangan bronning kutilayotgan so'rovlarini yuborishga tayyorlaydi."""
    total, pending_ids = link_all_entities(db, chat_id)
    if not booking_id:
        return total, pending_ids
    extra_ids: list[str] = []
    for d in db.scalars(
        select(m.BookingDispatch)
        .where(m.BookingDispatch.booking_id == booking_id, m.BookingDispatch.status == "pending")
        .order_by(m.BookingDispatch.id)
    ):
        if d.telegram_chat_id != chat_id or d.telegram_message_id is None:
            d.telegram_chat_id = chat_id
            d.telegram_message_id = None
            extra_ids.append(d.id)
    db.commit()
    return total, list(dict.fromkeys([*pending_ids, *extra_ids]))


def list_demo_partners(db: Session) -> list[dict]:
    """Demo konsol uchun barcha faol (asosiy va zaxira) hamkorlar ro'yxati (telegram_chat_id sir tutiladi)."""
    items: list[dict] = []
    venues_by_region: dict[str, int] = {}
    venue_region_map: dict[str, str] = {}
    for v in db.scalars(select(m.Venue).order_by(m.Venue.region_key, m.Venue.featured.desc(), m.Venue.id)):
        venue_region_map[v.id] = v.region_key
        rank = venues_by_region.get(v.region_key, 0)
        venues_by_region[v.region_key] = rank + 1
        items.append(dict(id=v.id, kind="venue", name=v.name, role_label="Zal menejeri", region_key=v.region_key, linked=v.telegram_chat_id is not None, is_backup=rank > 0))
    hotels_by_region: dict[str, int] = {}
    for h in db.scalars(select(m.PartnerHotel).order_by(m.PartnerHotel.region_key, m.PartnerHotel.distance_km, m.PartnerHotel.id)):
        rank = hotels_by_region.get(h.region_key, 0)
        hotels_by_region[h.region_key] = rank + 1
        items.append(dict(id=h.id, kind="hotel", name=h.name, role_label="Mehmonxona", region_key=h.region_key, linked=h.telegram_chat_id is not None, is_backup=rank > 0))
    for a in db.scalars(select(m.Addon).order_by(m.Addon.venue_id, m.Addon.is_backup, m.Addon.id)):
        role_lbl = "Keytering" if a.vendor_type == "catering" else "Transport" if a.vendor_type == "transport" else a.category
        items.append(dict(id=a.id, kind=a.vendor_type, name=a.provider_name, role_label=role_lbl, region_key=venue_region_map.get(a.venue_id, a.venue_id), linked=a.telegram_chat_id is not None, is_backup=bool(a.is_backup)))
    for s in db.scalars(select(m.ServicePartner).where(m.ServicePartner.is_active == 1).order_by(m.ServicePartner.vendor_type, m.ServicePartner.id)):
        role_lbl = "Volontyorlar" if s.vendor_type == "volunteers" else "Poligrafiya"
        items.append(dict(id=s.id, kind=s.vendor_type, name=s.name, role_label=role_lbl, region_key="respublika", linked=s.telegram_chat_id is not None, is_backup="-backup" in s.id))
    return items
