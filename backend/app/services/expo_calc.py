"""Ekspo SaaS hisobi (00-hujjat 10.3). Faqat butun sonlar: float xatosi yo'q.

Tarif va koeffitsientlar hujjatdagi qiymatlar; bozor bilan TASDIQLANMAGAN (intervyudan keyin yangilanadi).
Yaxlitlash: eng yaqin butunga, .5 yuqoriga (used_sqm limitga nisbatan konservativ).
"""
from sqlalchemy.orm import Session

from .. import models as m
from ..errors import AppError

STD_SQM, STD_KW_TENTHS, STD_PRICE = 9, 12, 450_000    # 3x3 m: 9 m², 1.2 kW
VIP_SQM, VIP_KW_TENTHS, VIP_PRICE = 18, 25, 950_000   # 6x3 m: 18 m², 2.5 kW
AISLE_PERCENT = 145                                   # yo'laklar + registratsiya zonasi: x1.45
SETUP_DAY_SHARE_DEN = 2                               # montaj kuni = zal narxining yarmi


def _fmt(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def calc(std: int, vip: int, setup_days: int, price_per_day: int, expo_sqm: int, max_kw: int) -> dict:
    net_sqm = std * STD_SQM + vip * VIP_SQM
    used_sqm = (net_sqm * AISLE_PERCENT + 50) // 100
    kw_tenths = std * STD_KW_TENTHS + vip * VIP_KW_TENTHS
    booth_cost = std * STD_PRICE + vip * VIP_PRICE
    setup_cost = (setup_days * price_per_day + SETUP_DAY_SHARE_DEN // 2) // SETUP_DAY_SHARE_DEN

    violations, parts = [], []
    if used_sqm > expo_sqm:
        violations.append("SQM_LIMIT")
        parts.append(f"Maydon limiti oshdi: {_fmt(used_sqm)} m² kerak, zalda {_fmt(expo_sqm)} m² bor.")
    if kw_tenths > max_kw * 10:
        violations.append("KW_LIMIT")
        parts.append(f"Elektr limiti oshdi: {kw_tenths / 10:.1f} kW kerak, zalda {max_kw} kW bor.")

    return dict(
        std_booths_3x3=std, vip_booths_6x3=vip, setup_days=setup_days,
        net_sqm=net_sqm, used_sqm=used_sqm, sqm_limit=expo_sqm,
        sqm_percent=round(used_sqm * 100 / expo_sqm, 1) if expo_sqm else 0.0,
        used_kw=kw_tenths / 10, kw_limit=max_kw,
        kw_percent=round(kw_tenths * 10 / max_kw, 1) if max_kw else 0.0,
        booth_cost=booth_cost, setup_cost=setup_cost, expo_cost=booth_cost + setup_cost,
        is_valid=not violations, violations=violations, message=" ".join(parts) or None,
    )


def quote(db: Session, venue_id: str, std: int, vip: int, setup_days: int) -> dict:
    venue = db.get(m.Venue, venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi. Katalogdan boshqa maydonni tanlang.")
    if std + vip == 0:
        raise AppError(422, "VALIDATION_ERROR", "Kamida bitta stend tanlang.")
    return calc(std, vip, setup_days, venue.price_per_day, venue.expo_sqm, venue.max_kw)
