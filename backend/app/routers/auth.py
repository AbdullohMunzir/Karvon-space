import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models as m
from ..ai.ratelimit import RateLimiter
from ..auth import COOKIE, csrf_guard, current_user, user_from_token
from ..config import settings
from ..database import get_db
from ..errors import AppError
from ..schemas import LoginRequest, NotificationList, ProfileUpdateRequest, RegisterRequest, UserOut, UserProfileOut
from ..security import (
    dummy_verify,
    hash_password,
    make_token,
    normalize_email,
    password_problem,
    valid_email,
    verify_password,
)
from ..services import audit_svc, notify_provider

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_guard)])
log = logging.getLogger("karvon.auth")

login_by_ip = RateLimiter(lambda: 20)
login_by_email = RateLimiter(lambda: 5)
register_by_ip = RateLimiter(lambda: 10)
reset_by_ip = RateLimiter(lambda: 5)
TOO_MANY = AppError(429, "RATE_LIMITED", "Urinishlar juda ko‘p. Bir daqiqadan keyin qayta urinib ko‘ring.")


class ForgotPasswordRequest(BaseModel):
    email: str = Field(max_length=254)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=10, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)


def _ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _set_cookie(response: Response, user: m.User) -> None:
    response.set_cookie(
        COOKIE,
        make_token(user.id, user.role, user.token_version or 1),
        max_age=settings.auth_session_hours * 3600,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        path="/",
    )


def _clean_optional_inn(inn: str | None) -> str | None:
    if inn is None:
        return None
    stripped = inn.strip()
    if not stripped:
        return None
    if not re.fullmatch(r"[0-9]{9}", stripped):
        raise AppError(422, "INVALID_INN", "STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.")
    return stripped


@router.post("/auth/register", response_model=UserOut, status_code=201)
def register(body: RegisterRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    if not register_by_ip.allow(_ip(request)):
        raise TOO_MANY
    email = normalize_email(body.email)
    if not valid_email(email):
        raise AppError(422, "INVALID_EMAIL", "Email manzili noto‘g‘ri.")
    problem = password_problem(body.password, email)
    if problem:
        raise AppError(422, "WEAK_PASSWORD", problem)
    clean_inn = _clean_optional_inn(body.org_inn)

    user = m.User(
        email=email,
        password_hash=hash_password(body.password),
        full_name=body.full_name.strip(),
        role="organizer",
        org_name=(body.org_name or "").strip() or None,
        org_inn=clean_inn,
        phone=(body.phone or "").strip() or None,
        token_version=1,
        is_active=1,
        created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "EMAIL_TAKEN", "Bu email allaqachon ro‘yxatdan o‘tgan.") from None
    log.info("yangi tashkilotchi ro'yxatdan o'tdi: user_id=%s", user.id)
    _set_cookie(response, user)
    return user


@router.post("/auth/login", response_model=UserOut)
def login(body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = normalize_email(body.email)
    if not (login_by_ip.allow(_ip(request)) and login_by_email.allow(email)):
        raise TOO_MANY
    user = db.scalar(select(m.User).where(m.User.email == email))
    if user is None:
        dummy_verify(body.password)
        ok = False
    else:
        ok = verify_password(user.password_hash, body.password)
    if not ok:
        log.warning("kirish muvaffaqiyatsiz: ip=%s", _ip(request))
        raise AppError(401, "INVALID_CREDENTIALS", "Email yoki parol noto‘g‘ri.")
    if not user.is_active:
        raise AppError(403, "ACCOUNT_DISABLED", "Hisob o‘chirilgan. Administrator bilan bog‘laning.")
    user.last_login_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    db.commit()
    _set_cookie(response, user)
    return user


@router.post("/auth/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/", httponly=True, samesite="lax", secure=settings.auth_cookie_secure)


@router.post("/auth/logout-all", status_code=204)
def logout_all(response: Response, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    """Barcha qurilmalardagi faol sessiyalarni darhol bekor qiladi (token_version++)."""
    user.token_version = (user.token_version or 1) + 1
    db.add(user)
    db.commit()
    response.delete_cookie(COOKIE, path="/", httponly=True, samesite="lax", secure=settings.auth_cookie_secure)


@router.post("/auth/forgot-password")
def forgot_password(body: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    """Email mavjudligini oshkor qilmasdan bir martalik SHA-256 parol tiklash tokenini yaratadi."""
    if not reset_by_ip.allow(_ip(request)):
        raise TOO_MANY
    email = normalize_email(body.email)
    user = db.scalar(select(m.User).where(m.User.email == email, m.User.is_active == 1))
    if user is not None:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
        now_dt = datetime.now(timezone.utc)
        expires_iso = (now_dt + timedelta(minutes=settings.password_reset_ttl_minutes)).isoformat(timespec="seconds")
        db.add(
            m.PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=expires_iso,
                created_at=now_dt.isoformat(timespec="seconds"),
            )
        )
        db.commit()
        notify_provider.send_email(
            user.email,
            "KARVON — Parolni tiklash",
            f"Parolni tiklash kodi ({settings.password_reset_ttl_minutes} daqiqa amal qiladi):\n\n{raw_token}\n",
        )
    return {"message": "Agar ushbu email tizimda ro‘yxatdan o‘tgan bo‘lsa, parolni tiklash ko‘rsatmasi yuborildi."}


@router.post("/auth/reset-password")
def reset_password(body: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    """Bir martalik tokenni tekshirib parolni yangilaydi va barcha eski sessiyalarni bekor qiladi."""
    if not reset_by_ip.allow(_ip(request)):
        raise TOO_MANY
    token_hash = hashlib.sha256(body.token.strip().encode()).hexdigest()
    now_iso = audit_svc.utc_now()
    rec = db.scalar(
        select(m.PasswordResetToken).where(
            m.PasswordResetToken.token_hash == token_hash,
            m.PasswordResetToken.used_at.is_(None),
            m.PasswordResetToken.expires_at > now_iso,
        )
    )
    if rec is None:
        raise AppError(400, "INVALID_RESET_TOKEN", "Parol tiklash kodi noto‘g‘ri yoki muddati tugagan.")
    user = db.get(m.User, rec.user_id)
    if user is None or not user.is_active:
        raise AppError(400, "INVALID_RESET_TOKEN", "Hisob topilmadi yoki faol emas.")
    problem = password_problem(body.new_password, user.email)
    if problem:
        raise AppError(422, "WEAK_PASSWORD", problem)

    user.password_hash = hash_password(body.new_password)
    user.token_version = (user.token_version or 1) + 1
    rec.used_at = now_iso
    db.commit()
    return {"message": "Parol muvaffaqiyatli yangilandi. Yangi parol bilan tizimga kiring."}


@router.get("/auth/me", response_model=UserOut)
def me(request: Request, response: Response, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    if settings.demo_auto_login_email.strip() and user_from_token(db, request.cookies.get(COOKIE)) is None:
        _set_cookie(response, user)
    return user


@router.get("/auth/profile", response_model=UserProfileOut)
def get_profile(user: m.User = Depends(current_user)):
    return user


@router.patch("/auth/me", response_model=UserProfileOut)
def update_profile(body: ProfileUpdateRequest, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    if body.full_name is not None:
        user.full_name = body.full_name.strip()
    if body.org_name is not None:
        user.org_name = body.org_name.strip() or None
    if body.org_inn is not None:
        user.org_inn = _clean_optional_inn(body.org_inn)
    if body.phone is not None:
        user.phone = body.phone.strip() or None
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/auth/change-password")
def change_password(
    body: ChangePasswordRequest,
    response: Response,
    user: m.User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(user.password_hash, body.current_password):
        raise AppError(401, "INVALID_CREDENTIALS", "Amaldagi parol noto‘g‘ri.")
    problem = password_problem(body.new_password, user.email)
    if problem:
        raise AppError(422, "WEAK_PASSWORD", problem)
    user.password_hash = hash_password(body.new_password)
    user.token_version = (user.token_version or 1) + 1
    db.add(user)
    db.commit()
    db.refresh(user)
    _set_cookie(response, user)
    return {"message": "Parol muvaffaqiyatli o‘zgartirildi."}


@router.get("/notifications", response_model=NotificationList)
def list_notifications(
    limit: int = Query(30, ge=1, le=100),
    user: m.User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return audit_svc.list_user_notifications(db, user.id, limit=limit)


@router.post("/notifications/read-all")
def read_all_notifications(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    updated = audit_svc.mark_all_read(db, user.id)
    return {"marked_read": updated}
