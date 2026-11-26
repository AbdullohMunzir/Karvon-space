"""Parol va sessiya tokeni. Ochiq parol saqlanmaydi (argon2id); token imzolangan JWT (HS256)."""
import re
import time
from functools import lru_cache

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from .config import settings

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$")


@lru_cache(maxsize=2)
def _hasher(fast: bool) -> PasswordHasher:
    return PasswordHasher(time_cost=1, memory_cost=8, parallelism=1) if fast else PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher(settings.auth_fast_hash).hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher(settings.auth_fast_hash).verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def dummy_verify(password: str) -> None:
    """Foydalanuvchi topilmaganda ham bir xil vaqt sarflanadi (email mavjudligi vaqt orqali sezilmaydi)."""
    verify_password(_dummy_hash(settings.auth_fast_hash), password)


@lru_cache(maxsize=2)
def _dummy_hash(fast: bool) -> str:
    return _hasher(fast).hash("karvon-dummy-password")


def normalize_email(email: str) -> str:
    return email.strip().lower()


def valid_email(email: str) -> bool:
    return len(email) <= 254 and bool(EMAIL_RE.match(email))


def password_problem(password: str, email: str = "") -> str | None:
    """Parol siyosati: 10-128 belgi, harf va raqam, email'ga teng emas."""
    if not 10 <= len(password) <= 128 or not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Parol kamida 10 belgidan iborat bo‘lib, harf va raqam bo‘lishi kerak."
    if email and password.lower() == email.lower():
        return "Parol email bilan bir xil bo‘lmasligi kerak."
    return None


def require_secret() -> None:
    if len(settings.auth_secret) < 32:
        raise RuntimeError("AUTH_SECRET .env da berilmagan yoki 32 belgidan qisqa (python -c \"import secrets;print(secrets.token_urlsafe(48))\")")


def make_token(user_id: int, role: str, token_version: int = 1) -> str:
    now = int(time.time())
    return jwt.encode(
        {
            "sub": str(user_id),
            "role": role,
            "tv": int(token_version),
            "iat": now,
            "exp": now + settings.auth_session_hours * 3600,
        },
        settings.auth_secret,
        algorithm="HS256",
    )


def read_token_claims(token: str) -> tuple[int, int | None] | None:
    """To'g'ri va muddati o'tmagan bo'lsa (user_id, token_version), aks holda None."""
    try:
        payload = jwt.decode(token, settings.auth_secret, algorithms=["HS256"], options={"require": ["exp", "sub"]})
        tv = payload.get("tv")
        return int(payload["sub"]), (int(tv) if tv is not None else None)
    except (jwt.PyJWTError, ValueError, KeyError):
        return None


def read_token(token: str) -> int | None:
    claims = read_token_claims(token)
    return claims[0] if claims else None
