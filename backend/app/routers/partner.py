"""Hamkor API'si (Telegram Mini App `tma initData` YOKI Veb-hamkor sessiyasi).

QAT'IY IZOLYATSIYA:
- Har bir hamkor FAQAT o'zining obyekti (zal / mehmonxona / xizmat) ga tegishli so'rovlar va kalendarni ko'radi.
- Begona hamkor narxi, mijoz STIR/nomi, jami bron summasi yoki 8% komissiya HECH QACHON qaytarilmaydi.
"""
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import PartnerActor, partner_actor, partner_owned_entities
from ..database import get_db
from ..errors import AppError
from ..schemas import (
    CalendarDatePatch,
    CalendarDatePatchOut,
    PartnerDecision,
    PartnerDecisionResult,
    PartnerDispatch,
    PartnerDispatchList,
    PartnerMe,
    VenueCalendarMonthOut,
)
from ..services import calendar_svc, dispatch_svc
from ..services.booking_svc import dispatch_key

router = APIRouter(prefix="/api/partner")


def _view(db: Session, ds: list[m.BookingDispatch]) -> list[dict]:
    bookings = (
        {b.id: b for b in db.scalars(select(m.Booking).where(m.Booking.id.in_({d.booking_id for d in ds})))}
        if ds
        else {}
    )
    venues = {v.id: v.name for v in db.scalars(select(m.Venue))}
    out = []
    for d in ds:
        b = bookings[d.booking_id]
        vid = d.venue_id or b.venue_id
        out.append(
            dict(
                id=d.id,
                booking_id=b.id,
                booking_status=b.status,
                venue_name=venues.get(vid, "-"),
                vendor_type=d.vendor_type,
                vendor_name=d.vendor_name,
                payload_summary=d.payload_summary,
                amount=d.amount,
                status=d.status,
                is_backup=bool(d.is_backup),
            )
        )
    return out


def _booking_no(d: m.BookingDispatch) -> tuple[int, int]:
    return int(d.booking_id.rsplit("-", 1)[1]), dispatch_key(d)


def _owned_dispatch_query(db: Session, actor: PartnerActor):
    if actor.auth_mode == "telegram" and actor.telegram_chat_id is not None:
        return select(m.BookingDispatch).where(m.BookingDispatch.telegram_chat_id == actor.telegram_chat_id)

    ents = partner_owned_entities(db, actor)
    venue_ids = [e["id"] for e in ents if e["kind"] == "venue"]
    hotel_ids = [e["id"] for e in ents if e["kind"] == "hotel"]
    hotel_names = [e["name"] for e in ents if e["kind"] == "hotel"]
    addon_ids = [e["id"] for e in ents if e["kind"] == "addon"]

    conds = []
    if venue_ids:
        conds.append(
            (m.BookingDispatch.vendor_type == "venue")
            & (
                m.BookingDispatch.venue_id.in_(venue_ids)
                | m.BookingDispatch.booking_id.in_(
                    select(m.Booking.id).where(m.Booking.venue_id.in_(venue_ids))
                )
            )
        )
    if hotel_ids:
        conds.append(
            (m.BookingDispatch.vendor_type == "hotel")
            & (
                m.BookingDispatch.source_hotel_id.in_(hotel_ids)
                | m.BookingDispatch.vendor_name.in_(hotel_names)
            )
        )
    if addon_ids:
        conds.append(m.BookingDispatch.source_addon_id.in_(addon_ids))

    if not conds:
        return select(m.BookingDispatch).where(m.BookingDispatch.id == "__none__")
    return select(m.BookingDispatch).where(or_(*conds))


def _owns_venue(db: Session, actor: PartnerActor, venue_id: str) -> bool:
    return any(e["kind"] == "venue" and e["id"] == venue_id for e in partner_owned_entities(db, actor))


@router.get("/me", response_model=PartnerMe)
def me(actor: PartnerActor = Depends(partner_actor), db: Session = Depends(get_db)):
    ents = partner_owned_entities(db, actor)
    return dict(user_id=actor.actor_id, first_name=actor.display_name, auth_mode=actor.auth_mode, entities=ents)


@router.get("/dispatches", response_model=PartnerDispatchList)
def my_dispatches(
    status: Literal["all", "pending", "approved", "rejected", "reassigned"] = "all",
    limit: int = Query(100, ge=1, le=200),
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    q = _owned_dispatch_query(db, actor)
    if status != "all":
        q = q.where(m.BookingDispatch.status == status)
    ds = sorted(db.scalars(q), key=_booking_no, reverse=True)[:limit]
    return {"items": _view(db, ds)}


@router.patch("/dispatches/{dispatch_id}", response_model=PartnerDecisionResult)
def decide(
    dispatch_id: str,
    body: PartnerDecision,
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    owned = db.scalar(_owned_dispatch_query(db, actor).where(m.BookingDispatch.id == dispatch_id))
    if owned is None:
        raise AppError(404, "DISPATCH_NOT_FOUND", "Buyurtma topilmadi.")
    res = dispatch_svc.apply_decision(
        db,
        dispatch_id,
        body.decision,
        actor.telegram_chat_id,
        authorized_bypass=(actor.auth_mode == "web"),
        actor_label=actor.display_name,
    )
    db.expire_all()
    fresh = db.get(m.BookingDispatch, dispatch_id)
    return dict(changed=res["changed"], message=res["message"], dispatch=_view(db, [fresh])[0])


@router.get("/venues/{venue_id}/calendar", response_model=VenueCalendarMonthOut)
def my_venue_calendar(
    venue_id: str,
    month: str | None = Query(None, description="YYYY-MM, masalan 2026-12"),
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    if not _owns_venue(db, actor, venue_id):
        raise AppError(403, "FORBIDDEN", "Bu maydon kalendarini ko‘rish huquqingiz yo‘q.")
    year, mo = calendar_svc.parse_year_month(month)
    out = calendar_svc.get_venue_month_calendar(db, venue_id, year, mo)
    db.commit()
    return out


@router.patch("/venues/{venue_id}/calendar", response_model=CalendarDatePatchOut)
def update_my_venue_calendar(
    venue_id: str,
    body: CalendarDatePatch,
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    if not _owns_venue(db, actor, venue_id):
        raise AppError(403, "FORBIDDEN", "Bu maydon kalendarini o‘zgartirish huquqingiz yo‘q.")
    return calendar_svc.set_venue_date_status(db, venue_id, body.date, body.status)
