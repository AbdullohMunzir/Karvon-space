"""Yagona narx yordamchilari. Pul: butun so'm; yaxlitlash: eng yaqin butunga, .5 yuqoriga.

QQS stavkasi `.env` dagi VAT_RATE: yuridik tekshiruvdan o'tmagan (qarang: README 'Ochiq masalalar').
"""
from decimal import ROUND_HALF_UP, Decimal

from ..config import settings

TAX_NOTE = "QQS (12%) taxminiy hisob: yuridik va soliq tekshiruvidan o‘tmagan, rasmiy hisob-faktura emas."


def vat(subtotal: int) -> int:
    return int((Decimal(subtotal) * Decimal(str(settings.vat_rate))).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def commission(subtotal: int) -> int:
    """Platforma komissiyasi (pilotda 0%, keyingi bosqichda sozlanadigan 2-3%): mijoz narxiga qo'shilmaydi."""
    return int((Decimal(subtotal) * Decimal(str(settings.platform_commission_rate))).quantize(Decimal(1), rounding=ROUND_HALF_UP))
