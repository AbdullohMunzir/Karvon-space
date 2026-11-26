"""Korporativ marshrut (00-hujjat 10.4): Toshkent shahridan boshlab eng yaqin hudud (nearest neighbour).

MUHIM: masofa = haversine x 1.18, vaqt = max(1.2, km/78) soat. Bu TAXMINIY hisob; real yo'l masofasi
va transport jadvali emas (routing API keyin ulanadi). Javobda is_estimate=true va izoh qaytariladi.

Prototipdan ongli farqlar: (1) bo'sh kun topilmasa soxta sana qo'yilmaydi: is_available=false;
(2) sig'im talabiga mos maydon bo'lmasa, tanlangan maydon ogohlantirish bilan belgilanadi.
"""
import json
import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..errors import AppError
from . import expo_calc, room_block
from .pricing import TAX_NOTE, vat

START_REGION = "toshkent_city"
ROAD_FACTOR, SPEED_KMH, MIN_HOURS, EARTH_R = 1.18, 78, 1.2, 6371
DISTANCE_NOTE = ("Masofa va vaqt taxminiy: to‘g‘ri chiziq × 1.18, o‘rtacha 78 km/soat. "
                 "Haqiqiy yo‘l masofasi va transport jadvali emas.")


def haversine_road_km(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat, dlon = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    s = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return math.floor(EARTH_R * 2 * math.atan2(math.sqrt(s), math.sqrt(1 - s)) * ROAD_FACTOR + 0.5)


def travel_hours(km: int) -> float:
    return 0.0 if km == 0 else max(MIN_HOURS, round(km / SPEED_KMH, 1))


def _pick_venue(venues: list[m.Venue], fmt: str, min_cap: int, preferred: str | None) -> tuple[m.Venue, list[str]]:
    if preferred:
        for v in venues:
            if v.id == preferred:
                return v, []
    for v in venues:
        if fmt in json.loads(v.formats_json) and v.capacity >= min_cap:
            return v, []
    for v in venues:
        if v.capacity >= min_cap:
            return v, [f"Tanlangan format ({fmt}) bu maydonda yo‘q."]
    v = venues[0]
    return v, [f"Maydon sig‘imi ({v.capacity}) talab qilingan {min_cap} dan kam."]


def optimize(db: Session, req) -> dict:
    regions = {r.key: r for r in db.scalars(select(m.Region))}
    unknown = [k for k in req.regions if k not in regions]
    if unknown:
        raise AppError(422, "VALIDATION_ERROR", f"Noma’lum hudud: {', '.join(unknown)}.")
    if req.event_format not in ("Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Sayohat & Retret"):
        raise AppError(422, "VALIDATION_ERROR", "Tadbir formati noto‘g‘ri.")

    # nearest neighbour; dublikatlar olib tashlanadi, kiritilgan tartib teng masofada saqlanadi
    remaining = list(dict.fromkeys(req.regions))
    dist = lambda a, b: haversine_road_km(regions[a].lat, regions[a].lon, regions[b].lat, regions[b].lon) if a != b else 0
    cur, ordered = START_REGION, []
    while remaining:
        remaining.sort(key=lambda k: dist(cur, k))
        cur = remaining.pop(0)
        ordered.append(cur)

    venues_by_region: dict[str, list[m.Venue]] = {}
    for v in db.scalars(select(m.Venue).where(m.Venue.region_key.in_(ordered)).order_by(m.Venue.id)):
        venues_by_region.setdefault(v.region_key, []).append(v)
    missing = [k for k in ordered if k not in venues_by_region]
    if missing:
        raise AppError(422, "VALIDATION_ERROR", f"Bu hududda maydon yo‘q: {', '.join(missing)}.")

    single = len(ordered) == 1
    stop_days = req.duration_days if single else 1
    expo_wanted = single and (req.std_booths_3x3 + req.vip_booths_6x3) > 0
    setup_days = 1 if expo_wanted and req.event_format == "Ko‘rgazma & Ekspo" else 0

    prev, current_day, total_km, subtotal, stops = START_REGION, req.start_day, 0, 0, []
    for idx, rkey in enumerate(ordered):
        venue, warnings = _pick_venue(venues_by_region[rkey], req.event_format, req.min_cap, req.preferred_venue_id)
        leg_km = dist(prev, rkey)
        total_km += leg_km

        free = {int(c.event_date[-2:]) for c in db.scalars(
            select(m.VenueCalendar).where(m.VenueCalendar.venue_id == venue.id, m.VenueCalendar.status == "free"))}
        day = None
        for d in range(current_day, 32 - stop_days + 1):
            if d - setup_days >= 1 and all(x in free for x in range(d - setup_days, d + stop_days)):
                day = d
                break
        if day is None:
            warnings.append(f"{venue.name}: dekabrda {current_day}-kundan keyin {stop_days} kunlik bo‘sh oraliq topilmadi.")
        else:
            current_day = day + stop_days + 1

        hall_cost = venue.price_per_day * stop_days
        rb = (room_block.compute(db, venue.id, req.rooms_needed, stop_days, day)
              if req.rooms_needed > 0 else None)
        if rb and rb["shortage"]:
            warnings.append(rb["warning"])
        expo = (expo_calc.calc(req.std_booths_3x3, req.vip_booths_6x3, setup_days, venue.price_per_day,
                               venue.expo_sqm, venue.max_kw) if expo_wanted else None)
        if expo and not expo["is_valid"]:
            warnings.append(expo["message"])
        services = db.scalars(select(m.Addon).where(
            m.Addon.venue_id == venue.id, m.Addon.is_backup == 0,
            m.Addon.vendor_type.in_(("catering", "transport", "catering_transfer"))))
        services_cost = sum(a.price_per_day * stop_days for a in services)

        stop_total = hall_cost + (rb["total_room_block_cost"] if rb else 0) + (expo["expo_cost"] if expo else 0) + services_cost
        subtotal += stop_total
        stops.append(dict(
            step=idx + 1, from_region_key=prev, from_name=regions[prev].name, region_key=rkey,
            region_name=regions[rkey].name, venue_id=venue.id, venue_name=venue.name, city=venue.city,
            leg_km=leg_km, travel_hours=travel_hours(leg_km), day=day,
            end_day=None if day is None else day + stop_days - 1,
            duration_days=stop_days, setup_days=setup_days, is_available=day is not None,
            hall_cost=hall_cost, room_block=rb, expo=expo, services_cost=services_cost,
            stop_total=stop_total, warnings=warnings,
        ))
        prev = rkey

    dated = [s for s in stops if s["day"] is not None]
    v = vat(subtotal)
    return dict(
        stops=stops, total_km=total_km, delegates=req.delegates,
        delegate_nights=sum(s["duration_days"] for s in stops) * req.delegates,
        start_day=dated[0]["day"] if dated else None, end_day=dated[-1]["end_day"] if dated else None,
        all_stops_available=len(dated) == len(stops),
        subtotal=subtotal, vat_amount=v, total_with_vat=subtotal + v,
        is_estimate=True, distance_note=DISTANCE_NOTE, tax_note=TAX_NOTE,
    )
