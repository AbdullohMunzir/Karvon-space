"""KARVON Super-Admin operatsion API'si (qat'iy role='admin').

Vazifalari:
- Platforma moliyaviy ko'rsatkichlari (GMV, 8% komissiya tushumi, tasdiqlangan maydonlar).
- Maydon, mehmonxona va xizmatlarni yaratish/tahrirlash, `data_source='verified'` tasdiqlash.
- Veb hamkor akkauntlarini yaratish va ularni aniq obyektlarga (PartnerMembership) bog'lash.
- Hamkorlar uchun HMAC imzolangan Telegram bot ulanish buyrug'ini HTTP orqali berish.
- Muddati tugagan (SLA) pending bronlarni avtomatik tozalash.
"""
import json

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import require_admin
from ..bot import linking
from ..database import get_db
from ..errors import AppError
from ..schemas import (
    AdminAddonCreate,
    AdminAddonPatch,
    AdminHotelCreate,
    AdminHotelPatch,
    AdminInviteRequest,
    AdminInviteResponse,
    AdminOverviewOut,
    AdminPartnerAccountCreate,
    AdminPartnerAccountOut,
    AdminVenueCreate,
    AdminVenuePatch,
    CalendarDatePatch,
    CalendarDatePatchOut,
    ExpireStaleResponse,
)
from ..security import hash_password, normalize_email, password_problem, valid_email
from ..services import audit_svc, booking_svc, calendar_svc

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


@router.get("/overview", response_model=AdminOverviewOut)
def overview(db: Session = Depends(get_db)):
    total_bookings = int(db.scalar(select(func.count()).select_from(m.Booking)) or 0)
    approved_bookings = int(
        db.scalar(select(func.count()).select_from(m.Booking).where(m.Booking.status == "approved")) or 0
    )
    pending_bookings = int(
        db.scalar(select(func.count()).select_from(m.Booking).where(m.Booking.status.in_(["pending", "partial"]))) or 0
    )
    pending_dispatches = int(
        db.scalar(
            select(func.count()).select_from(m.BookingDispatch).where(m.BookingDispatch.status == "pending")
        )
        or 0
    )
    approved_gmv = int(
        db.scalar(select(func.coalesce(func.sum(m.Booking.total_price), 0)).where(m.Booking.status == "approved")) or 0
    )
    approved_commission = int(
        db.scalar(
            select(func.coalesce(func.sum(m.Booking.platform_commission), 0)).where(m.Booking.status == "approved")
        )
        or 0
    )
    total_venues = int(db.scalar(select(func.count()).select_from(m.Venue)) or 0)
    verified_venues = int(
        db.scalar(select(func.count()).select_from(m.Venue).where(m.Venue.data_source == "verified")) or 0
    )
    total_organizers = int(
        db.scalar(select(func.count()).select_from(m.User).where(m.User.role == "organizer")) or 0
    )
    total_partners = int(
        db.scalar(select(func.count()).select_from(m.User).where(m.User.role == "partner")) or 0
    )
    return dict(
        total_bookings=total_bookings,
        approved_bookings=approved_bookings,
        pending_bookings=pending_bookings,
        pending_dispatches=pending_dispatches,
        approved_gmv=approved_gmv,
        approved_commission_revenue=approved_commission,
        total_venues=total_venues,
        verified_venues=verified_venues,
        demo_venues=total_venues - verified_venues,
        total_organizers=total_organizers,
        total_partner_accounts=total_partners,
    )


@router.post("/venues", status_code=201)
def create_venue(body: AdminVenueCreate, db: Session = Depends(get_db)):
    if db.get(m.Region, body.region_key) is None:
        raise AppError(422, "INVALID_REGION", f"Hudud topilmadi: {body.region_key}")
    if db.get(m.Venue, body.id) is not None:
        raise AppError(409, "VENUE_EXISTS", f"'{body.id}' ID li maydon allaqachon mavjud.")
    v = m.Venue(
        id=body.id,
        name=body.name.strip(),
        city=body.city.strip(),
        region_key=body.region_key,
        address=body.address,
        arch_type=body.arch_type,
        arch_label=body.arch_label,
        capacity=body.capacity,
        expo_sqm=body.expo_sqm,
        max_kw=body.max_kw,
        base_rooms=body.base_rooms,
        price_per_day=body.price_per_day,
        formats_json=json.dumps(body.formats, ensure_ascii=False),
        specs_json=json.dumps(body.specs, ensure_ascii=False),
        data_source=body.data_source,
    )
    db.add(v)
    db.commit()
    return {"id": v.id, "name": v.name, "data_source": v.data_source, "price_per_day": v.price_per_day}


@router.patch("/venues/{venue_id}")
def update_venue(venue_id: str, body: AdminVenuePatch, db: Session = Depends(get_db)):
    v = db.get(m.Venue, venue_id)
    if v is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    data = body.model_dump(exclude_unset=True)
    if "formats" in data:
        v.formats_json = json.dumps(data.pop("formats"), ensure_ascii=False)
    if "specs" in data:
        v.specs_json = json.dumps(data.pop("specs"), ensure_ascii=False)
    if "featured" in data:
        v.featured = int(bool(data.pop("featured")))
    for k, val in data.items():
        setattr(v, k, val)
    db.commit()
    return {
        "id": v.id,
        "name": v.name,
        "price_per_day": v.price_per_day,
        "capacity": v.capacity,
        "data_source": v.data_source,
        "telegram_chat_id": v.telegram_chat_id,
    }


@router.patch("/venues/{venue_id}/calendar", response_model=CalendarDatePatchOut)
def admin_update_venue_calendar(venue_id: str, body: CalendarDatePatch, db: Session = Depends(get_db)):
    return calendar_svc.set_venue_date_status(db, venue_id, body.date, body.status)


@router.post("/venues/{venue_id}/hotels", status_code=201)
def create_hotel(venue_id: str, body: AdminHotelCreate, db: Session = Depends(get_db)):
    v = db.get(m.Venue, venue_id)
    if v is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    if db.get(m.PartnerHotel, body.id) is not None:
        raise AppError(409, "HOTEL_EXISTS", f"'{body.id}' ID li mehmonxona allaqachon mavjud.")
    h = m.PartnerHotel(
        id=body.id,
        region_key=v.region_key,
        near_venue_id=v.id,
        name=body.name.strip(),
        distance_km=body.distance_km,
        total_rooms=body.total_rooms,
        price_per_room_night=body.price_per_room_night,
        telegram_chat_id=body.telegram_chat_id,
        data_source=body.data_source,
    )
    db.add(h)
    db.commit()
    return {
        "id": h.id,
        "near_venue_id": h.near_venue_id,
        "name": h.name,
        "total_rooms": h.total_rooms,
        "price_per_room_night": h.price_per_room_night,
        "data_source": h.data_source,
    }


@router.patch("/hotels/{hotel_id}")
def update_hotel(hotel_id: str, body: AdminHotelPatch, db: Session = Depends(get_db)):
    h = db.get(m.PartnerHotel, hotel_id)
    if h is None:
        raise AppError(404, "HOTEL_NOT_FOUND", "Mehmonxona topilmadi.")
    for k, val in body.model_dump(exclude_unset=True).items():
        setattr(h, k, val)
    db.commit()
    return {
        "id": h.id,
        "name": h.name,
        "total_rooms": h.total_rooms,
        "price_per_room_night": h.price_per_room_night,
        "data_source": h.data_source,
    }


@router.post("/venues/{venue_id}/addons", status_code=201)
def create_addon(venue_id: str, body: AdminAddonCreate, db: Session = Depends(get_db)):
    v = db.get(m.Venue, venue_id)
    if v is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    if db.get(m.Addon, body.id) is not None:
        raise AppError(409, "ADDON_EXISTS", f"'{body.id}' ID li xizmat allaqachon mavjud.")
    a = m.Addon(
        id=body.id,
        venue_id=v.id,
        vendor_type=body.vendor_type,
        category=body.category.strip(),
        name=body.name.strip(),
        provider_name=body.provider_name.strip(),
        price_per_day=body.price_per_day,
        telegram_chat_id=body.telegram_chat_id,
        is_backup=0,
        data_source=body.data_source,
    )
    db.add(a)
    backup_id = None
    if body.backup_provider_name and body.backup_provider_name.strip():
        backup_id = f"{body.id}-backup"
        db.add(
            m.Addon(
                id=backup_id,
                venue_id=v.id,
                vendor_type=body.vendor_type,
                category=body.category.strip(),
                name=body.name.strip(),
                provider_name=body.backup_provider_name.strip(),
                price_per_day=body.backup_price_per_day or int(round(body.price_per_day * 1.05)),
                is_backup=1,
                data_source=body.data_source,
            )
        )
    db.commit()
    return {
        "id": a.id,
        "venue_id": a.venue_id,
        "provider_name": a.provider_name,
        "price_per_day": a.price_per_day,
        "backup_id": backup_id,
    }


@router.patch("/addons/{addon_id}")
def update_addon(addon_id: str, body: AdminAddonPatch, db: Session = Depends(get_db)):
    a = db.get(m.Addon, addon_id)
    if a is None:
        raise AppError(404, "ADDON_NOT_FOUND", "Xizmat topilmadi.")
    for k, val in body.model_dump(exclude_unset=True).items():
        setattr(a, k, val)
    db.commit()
    return {
        "id": a.id,
        "provider_name": a.provider_name,
        "price_per_day": a.price_per_day,
        "data_source": a.data_source,
    }


@router.post("/partners/accounts", response_model=AdminPartnerAccountOut, status_code=201)
def create_partner_account(body: AdminPartnerAccountCreate, db: Session = Depends(get_db)):
    """Maydon/mehmonxona/DMC egasi uchun izolyatsiyalangan veb-hamkor hisobini yaratadi."""
    email = normalize_email(body.email)
    if not valid_email(email):
        raise AppError(422, "INVALID_EMAIL", "Email manzili noto‘g‘ri.")
    problem = password_problem(body.password, email)
    if problem:
        raise AppError(422, "WEAK_PASSWORD", problem)

    models_map = {"venue": (m.Venue, "name"), "hotel": (m.PartnerHotel, "name"), "addon": (m.Addon, "provider_name")}
    resolved_entities = []
    for ref in body.entities:
        mod, label = models_map[ref.kind]
        ent = db.get(mod, ref.id)
        if ent is None:
            raise AppError(404, "ENTITY_NOT_FOUND", f"Hamkor obyekti topilmadi: {ref.kind}:{ref.id}")
        resolved_entities.append((ref.kind, ref.id, getattr(ent, label)))

    now_iso = audit_svc.utc_now()
    user = m.User(
        email=email,
        password_hash=hash_password(body.password),
        full_name=body.full_name.strip(),
        role="partner",
        phone=(body.phone or "").strip() or None,
        is_active=1,
        created_at=now_iso,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "EMAIL_TAKEN", "Bu email allaqachon ro‘yxatdan o‘tgan.") from None

    for kind, eid, _ in resolved_entities:
        db.add(m.PartnerMembership(user_id=user.id, entity_kind=kind, entity_id=eid, created_at=now_iso))
    db.commit()
    db.refresh(user)

    return {
        "user": user,
        "entities": [{"kind": k, "id": eid, "name": nm} for k, eid, nm in resolved_entities],
    }


@router.post("/partners/invite", response_model=AdminInviteResponse)
def generate_partner_invite(body: AdminInviteRequest, db: Session = Depends(get_db)):
    """Hamkor obyekti uchun HMAC-imzolangan Telegram `/start` ulanish buyrug'ini qaytaradi."""
    kind = linking.kind_of(body.entity_id)
    if kind is None:
        raise AppError(422, "INVALID_ENTITY", "Obyekt ID 'v-', 'ph-' yoki 'a-' bilan boshlanishi kerak.")
    mod = linking.KINDS[kind]
    ent = db.get(mod, body.entity_id)
    if ent is None:
        raise AppError(404, "ENTITY_NOT_FOUND", "Hamkor obyekti topilmadi.")
    try:
        payload = linking.invite_payload(body.entity_id)
    except RuntimeError as e:
        raise AppError(500, "BOT_INVITE_NOT_CONFIGURED", str(e)) from None
    name = ent.provider_name if kind == "addon" else ent.name
    return {
        "entity_id": body.entity_id,
        "entity_kind": kind,
        "entity_name": name,
        "payload": payload,
        "start_command": f"/start {payload}",
    }


@router.post("/bookings/expire-stale", response_model=ExpireStaleResponse)
def trigger_expire_stale(db: Session = Depends(get_db)):
    return booking_svc.expire_stale_bookings(db)
