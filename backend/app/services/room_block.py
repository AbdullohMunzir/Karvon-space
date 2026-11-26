"""Split Room Block (00-hujjat 10.2) — real ISO sanalar + eski start_day bilan mos.

Algoritm: maydonga yaqin mehmonxonalar distance_km o'sish tartibida aylanib, xonalar yig'iladi.
`start_date` (YYYY-MM-DD) yoki `start_day` (demo oyi) berilsa, har mehmonxona uchun mavjud xona =
total_rooms - max(rooms_held) (tunlar bo'yicha eng yomon kun).
"""
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..errors import AppError
from . import calendar_svc

NOTE = "Taxminiy taqsimot. Xonalar hamkor tasdig‘idan keyingina kafolatlanadi."


def _resolve_night_dates(start_day: int | None, nights: int, start_date: str | None = None) -> list[str] | None:
    if start_date:
        start = calendar_svc.parse_iso_date(start_date)
        return [(start + timedelta(days=i)).isoformat() for i in range(nights)]
    if start_day is not None:
        if start_day + nights - 1 > 31:
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Tanlangan tunlar dekabr oyidan chiqib ketdi. Sana yoki tunlar sonini kamaytiring.",
            )
        start = date(settings.demo_year, settings.demo_month, start_day)
        return [(start + timedelta(days=i)).isoformat() for i in range(nights)]
    return None


def compute(
    db: Session,
    venue_id: str,
    required_rooms: int,
    nights: int,
    start_day: int | None = None,
    start_date: str | None = None,
) -> dict:
    venue = db.get(m.Venue, venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi. Katalogdan boshqa maydonni tanlang.")

    dates = _resolve_night_dates(start_day, nights, start_date)
    held: dict[str, int] = {}
    if dates is not None:
        rows = db.execute(
            select(m.HotelInventory.hotel_id, func.max(m.HotelInventory.rooms_held))
            .where(m.HotelInventory.event_date.in_(dates))
            .group_by(m.HotelInventory.hotel_id)
        )
        held = {hid: int(h) for hid, h in rows}

    hotels = list(
        db.scalars(
            select(m.PartnerHotel)
            .where(m.PartnerHotel.near_venue_id == venue_id)
            .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)
        )
    )
    if not hotels:
        hotels = list(
            db.scalars(
                select(m.PartnerHotel)
                .where(m.PartnerHotel.region_key == venue.region_key)
                .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)
            )
        )
    remaining, allocations, total = required_rooms, [], 0
    for h in hotels:
        if remaining == 0:
            break
        available = max(0, h.total_rooms - held.get(h.id, 0))
        take = min(remaining, available)
        if take == 0:
            continue
        sub = take * nights * h.price_per_room_night
        allocations.append(
            dict(
                hotel_id=h.id,
                hotel_name=h.name,
                rooms=take,
                distance_km=h.distance_km,
                price_per_room_night=h.price_per_room_night,
                subtotal=sub,
            )
        )
        remaining -= take
        total += sub

    return dict(
        required_rooms=required_rooms,
        covered_rooms=required_rooms - remaining,
        is_split=len(allocations) > 1,
        shortage=remaining,
        allocations=allocations,
        total_room_block_cost=total,
        nights=nights,
        availability_checked=dates is not None,
        warning=(
            f"{remaining} ta xona yetishmaydi. Boshqa sana tanlang yoki xonalar sonini kamaytiring."
            if remaining
            else None
        ),
        availability_note=NOTE,
    )
