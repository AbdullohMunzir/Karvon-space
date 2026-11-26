"""Tashqi Email (SMTP) va SMS (Eskiz.uz) yetkazib berish adapteri.

`.env` da SMTP yoki Eskiz kalitlari bo'lmasa xato bermaydi (lokal/dev xavfsiz ishlaydi),
kalitlar kiritilishi bilan haqiqiy xat / SMS yuborish avtomatik yoqiladi.
"""
import logging
import smtplib
from email.message import EmailMessage

import httpx

from ..config import settings

log = logging.getLogger("karvon.notify")


def send_email(to_email: str, subject: str, body_text: str) -> bool:
    if not settings.smtp_host or not settings.smtp_user:
        log.info("SMTP sozlanmagan: email yuborish o'tkazib yuborildi (subject=%s)", subject)
        return False
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body_text)
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=8) as s:
            s.starttls()
            s.login(settings.smtp_user, settings.smtp_password)
            s.send_message(msg)
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("SMTP yuborish xatosi: %s", type(e).__name__)
        return False


def send_sms_eskiz(phone: str, message: str) -> bool:
    """Eskiz.uz SMS API (O'zbekiston mobil operatorlari uchun)."""
    if not settings.eskiz_email or not settings.eskiz_password:
        log.info("Eskiz.uz sozlanmagan: SMS yuborish o'tkazib yuborildi")
        return False
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 9:
        return False
    try:
        with httpx.Client(timeout=8.0) as client:
            auth = client.post(
                "https://notify.eskiz.uz/api/auth/login",
                data={"email": settings.eskiz_email, "password": settings.eskiz_password},
            )
            auth.raise_for_status()
            token = auth.json()["data"]["token"]
            res = client.post(
                "https://notify.eskiz.uz/api/message/sms/send",
                headers={"Authorization": f"Bearer {token}"},
                data={"mobile_phone": digits, "message": message, "from": "4546"},
            )
            res.raise_for_status()
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("Eskiz SMS xatosi: %s", type(e).__name__)
        return False
