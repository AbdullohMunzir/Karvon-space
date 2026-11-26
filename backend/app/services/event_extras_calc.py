"""Volontyorlar jamoasi va poligrafiya materiallari (banner, roll-up, x-stend, delegat payogi)
uchun shaffof B2B demo tariflar va tavsiya hisobi. Barcha hisoblar faqat butun sonlarda (so'm).
"""
from sqlalchemy.orm import Session

from .. import models as m
from ..errors import AppError

VOLUNTEER_RATE_PER_DAY = 350_000   # 1 ta tajribali event-volontyor / kun (registratsiya, zal yo'naltirish, mikrofon)
BANNER_PRICE = 1_800_000           # Press-wall / asosiy sahna banneri (3x6 m, montaj bilan)
ROLLUP_PRICE = 450_000             # Roll-up stend (85x200 sm)
XSTAND_PRICE = 220_000             # X-stend ("Pauk")
DELEGATE_PACK_PRICE = 85_000       # Delegat to'plami ("Payok / Welcome-pack": beyjik, lenta, buklet, bloknot)


def recommend_volunteers(capacity: int, expo_booths: int = 0) -> int:
    """Zal sig'imi va stendlar soniga qarab tavsiya etiladigan volontyorlar soni."""
    if capacity <= 150 and expo_booths == 0:
        return 4
    if capacity <= 400 and expo_booths <= 6:
        return 8
    if capacity <= 1000 or expo_booths > 6:
        return 12
    return 16


def recommend_delegate_packs(capacity: int) -> int:
    """Zal sig'imiga mos o'rtacha delegat to'plami (payok) tavsiyasi."""
    half = max(50, min(500, capacity // 2))
    return ((half + 25) // 50) * 50


def polygraphy_items_summary(
    banner_count: int,
    rollup_count: int,
    x_stand_count: int,
    delegate_pack_count: int,
) -> str | None:
    parts: list[str] = []
    if banner_count > 0:
        parts.append(f"{banner_count} ta Press-wall banner")
    if rollup_count > 0:
        parts.append(f"{rollup_count} ta Roll-up (85×200)")
    if x_stand_count > 0:
        parts.append(f"{x_stand_count} ta X-stend (Pauk)")
    if delegate_pack_count > 0:
        parts.append(f"{delegate_pack_count} ta Delegat to‘plami (Payok)")
    return ", ".join(parts) if parts else None


def calc(
    *,
    capacity: int,
    duration_days: int,
    expo_booths_count: int = 0,
    volunteers_count: int = 0,
    banner_count: int = 0,
    rollup_count: int = 0,
    x_stand_count: int = 0,
    delegate_pack_count: int = 0,
) -> dict:
    days = max(1, duration_days)
    vol_cnt = max(0, volunteers_count)
    ban_cnt = max(0, banner_count)
    rol_cnt = max(0, rollup_count)
    xst_cnt = max(0, x_stand_count)
    pak_cnt = max(0, delegate_pack_count)

    volunteers_cost = vol_cnt * days * VOLUNTEER_RATE_PER_DAY
    polygraphy_cost = (
        ban_cnt * BANNER_PRICE
        + rol_cnt * ROLLUP_PRICE
        + xst_cnt * XSTAND_PRICE
        + pak_cnt * DELEGATE_PACK_PRICE
    )

    volunteers_summary = (
        f"{vol_cnt} ta volontyor × {days} kun (registratsiya, zal yo‘naltirish, spiker ko‘magi)"
        if vol_cnt > 0
        else None
    )
    poly_summary = polygraphy_items_summary(ban_cnt, rol_cnt, xst_cnt, pak_cnt)

    return dict(
        recommended_volunteers=recommend_volunteers(capacity, expo_booths_count),
        recommended_delegate_packs=recommend_delegate_packs(capacity),
        volunteers_count=vol_cnt,
        banner_count=ban_cnt,
        rollup_count=rol_cnt,
        x_stand_count=xst_cnt,
        delegate_pack_count=pak_cnt,
        volunteers_cost=volunteers_cost,
        polygraphy_cost=polygraphy_cost,
        total_extras_cost=volunteers_cost + polygraphy_cost,
        unit_prices=dict(
            volunteer_per_day=VOLUNTEER_RATE_PER_DAY,
            banner=BANNER_PRICE,
            rollup=ROLLUP_PRICE,
            x_stand=XSTAND_PRICE,
            delegate_pack=DELEGATE_PACK_PRICE,
        ),
        volunteers_summary=volunteers_summary,
        polygraphy_summary=poly_summary,
    )


def quote(
    db: Session,
    *,
    venue_id: str,
    duration_days: int = 1,
    expo_booths_count: int = 0,
    volunteers_count: int = 0,
    banner_count: int = 0,
    rollup_count: int = 0,
    x_stand_count: int = 0,
    delegate_pack_count: int = 0,
) -> dict:
    venue = db.get(m.Venue, venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi. Katalogdan boshqa maydonni tanlang.")
    return calc(
        capacity=venue.capacity,
        duration_days=duration_days,
        expo_booths_count=expo_booths_count,
        volunteers_count=volunteers_count,
        banner_count=banner_count,
        rollup_count=rollup_count,
        x_stand_count=x_stand_count,
        delegate_pack_count=delegate_pack_count,
    )
