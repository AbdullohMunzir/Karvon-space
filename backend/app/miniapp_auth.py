"""Telegram Mini App autentifikatsiyasi: `Authorization: tma <initData>`.

initData Telegram tomonidan imzolanadi: hash = HMAC_SHA256(key=HMAC_SHA256("WebAppData", BOT_TOKEN), data_check_string).
Backend uni har so'rovda tekshiradi (sessiyasiz), foydalanuvchi ID'si (= shaxsiy chat_id) ishonchli hisoblanadi.
Himoya: imzo (doimiy vaqtda solishtirish), eskirish muddati (auth_date), kelajakdagi sana, sarlavha uzunligi.
Token faqat .env da; xato xabarlarida va loglarda yo'q.
"""
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl

from fastapi import Header

from .config import settings
from .errors import AppError

MAX_HEADER = 4096


@dataclass(frozen=True)
class TgUser:
    id: int
    first_name: str = ""
    username: str | None = None


class InvalidInitData(ValueError):
    pass


def validate_init_data(init_data: str, bot_token: str, max_age: int, now: float | None = None) -> TgUser:
    if not bot_token:
        raise InvalidInitData("bot tokeni sozlanmagan")
    if not init_data or len(init_data) > MAX_HEADER:
        raise InvalidInitData("bo'sh yoki juda uzun")
    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    got_hash = pairs.pop("hash", None)
    if not got_hash:
        raise InvalidInitData("hash yo'q")
    check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    want = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(want, got_hash):
        raise InvalidInitData("imzo noto'g'ri")
    try:
        auth_date = int(pairs["auth_date"])
        user = json.loads(pairs["user"])
        uid = int(user["id"])
    except (KeyError, ValueError, TypeError):
        raise InvalidInitData("auth_date/user yo'q yoki noto'g'ri") from None
    t = time.time() if now is None else now
    if auth_date > t + 60 or t - auth_date > max_age:
        raise InvalidInitData("muddati o'tgan")
    return TgUser(id=uid, first_name=str(user.get("first_name", ""))[:64], username=user.get("username"))


def tg_user(authorization: str | None = Header(default=None), x_dev_user_id: str | None = Header(default=None)) -> TgUser:
    """FastAPI dependency: haqiqiy hamkor yoki 401."""
    if settings.miniapp_dev_auth and x_dev_user_id and x_dev_user_id.isdigit():  # FAQAT dev
        return TgUser(id=int(x_dev_user_id), first_name="dev")
    unauth = AppError(401, "UNAUTHORIZED", "Kirish uchun Telegram ilovasidan oching.")
    if not authorization or not authorization.startswith("tma "):
        raise unauth
    try:
        return validate_init_data(authorization[4:], settings.telegram_bot_token, settings.miniapp_auth_max_age_seconds)
    except InvalidInitData:
        raise unauth from None
