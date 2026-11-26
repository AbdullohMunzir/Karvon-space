import json

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..database import get_db
from ..errors import AppError
from ..schemas import VenueCalendarMonthOut, VenueDetail, VenueListItem, VenueListResponse
from ..services import calendar_svc

router = APIRouter(prefix="/api")


def _date(day: int) -> str:
    return f"{settings.demo_year}-{settings.demo_month:02d}-{day:02d}"


def _calendar_days(db: Session, venue_ids: list[str]) -> dict[str, dict[str, set[int]]]:
    out = {v: {"free": set(), "pending": set(), "booked": set()} for v in venue_ids}
    month_prefix = f"{settings.demo_year}-{settings.demo_month:02d}-%"
    rows = db.execute(
        select(m.VenueCalendar.venue_id, m.VenueCalendar.event_date, m.VenueCalendar.status)
        .where(m.VenueCalendar.venue_id.in_(venue_ids), m.VenueCalendar.event_date.like(month_prefix))
    )
    for venue_id, event_date, status in rows:
        out[venue_id][status].add(int(event_date[-2:]))
    return out


def _next_free(free: set[int], from_day: int) -> int | None:
    """from_day dan boshlab birinchi bo'sh kun; topilmasa oy boshidan (prototip mantig'i)."""
    after = sorted(d for d in free if d >= from_day)
    before = sorted(d for d in free if d < from_day)
    return (after or before or [None])[0]


def _pool_rooms(db: Session, venues: list[m.Venue]) -> dict[str, int]:
    venue_ids = [v.id for v in venues]
    by_venue = {
        vid: int(total)
        for vid, total in db.execute(
            select(m.PartnerHotel.near_venue_id, func.sum(m.PartnerHotel.total_rooms))
            .where(m.PartnerHotel.near_venue_id.in_(venue_ids))
            .group_by(m.PartnerHotel.near_venue_id)
        )
    }
    region_keys = {v.region_key for v in venues}
    by_region = {
        rk: int(total)
        for rk, total in db.execute(
            select(m.PartnerHotel.region_key, func.sum(m.PartnerHotel.total_rooms))
            .where(m.PartnerHotel.region_key.in_(region_keys))
            .group_by(m.PartnerHotel.region_key)
        )
    }
    return {v.id: by_venue.get(v.id) or by_region.get(v.region_key, 0) for v in venues}


def _item(v: m.Venue, free: set[int], pool: int) -> dict:
    return dict(
        id=v.id, name=v.name, city=v.city, region_key=v.region_key, arch_type=v.arch_type,
        arch_label=v.arch_label, capacity=v.capacity, expo_sqm=v.expo_sqm, max_kw=v.max_kw,
        base_rooms=v.base_rooms, city_pool_rooms=pool or v.base_rooms, price_per_day=v.price_per_day,
        next_free_day=_next_free(free, settings.demo_today_day),
        formats=json.loads(v.formats_json), data_source=v.data_source, featured=bool(v.featured),
    )


@router.get("/venues", response_model=VenueListResponse)
def list_venues(
    q: str | None = Query(None, max_length=100),
    region: str | None = Query(None, max_length=40),
    day: int | None = Query(None, ge=1, le=31),
    format: str | None = Query(None, max_length=60),
    min_cap: int | None = Query(None, ge=0, le=100_000),
    db: Session = Depends(get_db),
):
    stmt = select(m.Venue).order_by(m.Venue.featured.desc(), m.Venue.id)
    if q and q.strip():
        needle = q.strip().lower()
        stmt = stmt.where(
            func.lower(m.Venue.name).contains(needle, autoescape=True)
            | func.lower(m.Venue.city).contains(needle, autoescape=True)
        )
    if region:
        stmt = stmt.where(m.Venue.region_key == region)
    if min_cap:
        stmt = stmt.where(m.Venue.capacity >= min_cap)
    if day:  # shu kuni 'free' bo'lgan maydonlar
        stmt = stmt.where(m.Venue.id.in_(
            select(m.VenueCalendar.venue_id).where(
                m.VenueCalendar.event_date == _date(day), m.VenueCalendar.status == "free")
        ))
    venues = list(db.scalars(stmt))
    if format:
        venues = [v for v in venues if format in json.loads(v.formats_json)]

    ids = [v.id for v in venues]
    cal = _calendar_days(db, ids) if ids else {}
    pool = _pool_rooms(db, venues) if venues else {}
    # umumiy ko'rsatkichlar filtrga bog'liq emas (sarlavha qatori)
    return dict(
        total_regions=db.scalar(select(func.count(func.distinct(m.Venue.region_key)))),
        total_venues=db.scalar(select(func.count()).select_from(m.Venue)),
        total_rooms=db.scalar(select(func.coalesce(func.sum(m.PartnerHotel.total_rooms), 0))),
        items=[_item(v, cal[v.id]["free"], pool.get(v.id, 0)) for v in venues],
    )


@router.get("/venues/{venue_id}", response_model=VenueDetail)
def venue_detail(venue_id: str, db: Session = Depends(get_db)):
    v = db.get(m.Venue, venue_id)
    if v is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi. Katalogdan boshqa maydonni tanlang.")
    cal = _calendar_days(db, [v.id])[v.id]
    hotels = list(db.scalars(
        select(m.PartnerHotel).where(m.PartnerHotel.near_venue_id == v.id).order_by(m.PartnerHotel.distance_km)))
    if not hotels:
        hotels = list(db.scalars(
            select(m.PartnerHotel).where(m.PartnerHotel.region_key == v.region_key).order_by(m.PartnerHotel.distance_km)))
    # zaxira hamkorlar ichki ma'lumot: tashkilotchiga ko'rsatilmaydi
    addons = list(db.scalars(
        select(m.Addon).where(m.Addon.venue_id == v.id, m.Addon.is_backup == 0).order_by(m.Addon.id)))
    if not addons:
        region_vids = list(db.scalars(select(m.Venue.id).where(m.Venue.region_key == v.region_key)))
        addons = list(db.scalars(
            select(m.Addon).where(m.Addon.venue_id.in_(region_vids), m.Addon.is_backup == 0).order_by(m.Addon.id)))
    return dict(
        **_item(v, cal["free"], sum(h.total_rooms for h in hotels)),
        address=v.address, specs=json.loads(v.specs_json),
        booked_days=sorted(cal["booked"]), pending_days=sorted(cal["pending"]),
        addons=[dict(id=a.id, vendor_type=a.vendor_type, category=a.category, name=a.name,
                     provider_name=a.provider_name, price_per_day=a.price_per_day) for a in addons],
        partner_hotels=[dict(id=h.id, name=h.name, distance_km=h.distance_km, total_rooms=h.total_rooms,
                             price_per_room_night=h.price_per_room_night) for h in hotels],
    )


@router.get("/venues/{venue_id}/calendar", response_model=VenueCalendarMonthOut)
def venue_month_calendar(
    venue_id: str,
    month: str | None = Query(None, description="YYYY-MM, masalan 2026-12 yoki 2027-02"),
    db: Session = Depends(get_db),
):
    year, mo = calendar_svc.parse_year_month(month)
    out = calendar_svc.get_venue_month_calendar(db, venue_id, year, mo)
    db.commit()
    return out
