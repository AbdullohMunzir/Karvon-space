"""Kirish va qat'iy 3-rolli RBAC bog'liqliklari:
- `organizer`: faqat mijoz kabineti (bron yaratish, o'z bronlari, o'z Didox hujjatlari)
- `partner`: faqat o'z obyekti (Telegram Mini App `tma initData` YOKI veb `partner` sessiyasi + PartnerMembership)
- `admin`: to'liq KARVON operatsion boshqaruv
"""
from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m
from .config import settings
from .database import get_db
from .errors import AppError
from .miniapp_auth import InvalidInitData, validate_init_data
from .security import read_token_claims

COOKIE = "karvon_session"
CSRF_HEADER = "x-karvon-csrf"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def csrf_guard(request: Request) -> None:
    """O'zgartiruvchi so'rovlarda maxsus sarlavha shart: begona sayt uni CORS preflight'siz qo'sha olmaydi."""
    if request.method not in SAFE_METHODS and request.headers.get(CSRF_HEADER) != "1":
        raise AppError(403, "CSRF", "So‘rov manbasi tasdiqlanmadi. Sahifani yangilab qayta urinib ko‘ring.")


def user_from_token(db: Session, token: str | None) -> m.User | None:
    claims = read_token_claims(token) if token else None
    if claims is None:
        return None
    uid, tv = claims
    user = db.get(m.User, uid)
    if not user or not user.is_active:
        return None
    if tv is not None and tv != (user.token_version or 1):
        return None  # logout-all yoki parol o'zgartirilgan: eski sessiyalar darhol bekor!
    return user


def demo_user(db: Session) -> m.User | None:
    """Agar DEMO_AUTO_LOGIN_EMAIL yoqilgan bo'lsa, loginsiz tashrifchiga ko'rsatilgan demo hisobni qaytaradi."""
    email = settings.demo_auto_login_email.strip().lower()
    if not email:
        return None
    return db.scalar(select(m.User).where(m.User.email == email, m.User.is_active == 1))


def current_user(request: Request, db: Session = Depends(get_db)) -> m.User:
    csrf_guard(request)
    user = user_from_token(db, request.cookies.get(COOKIE))
    if user is None:
        user = demo_user(db)
    if user is None:
        raise AppError(401, "UNAUTHORIZED", "Kirish talab qilinadi. Tizimga kiring.")
    return user


def require_organizer_or_admin(user: m.User = Depends(current_user)) -> m.User:
    """Veb hamkorlar (role='partner') tashkilotchi bron yo'llariga kira olmaydi (403)."""
    if user.role not in ("organizer", "admin"):
        raise AppError(403, "FORBIDDEN", "Bu bo‘lim faqat tashkilotchilar uchun mo‘ljallangan.")
    return user


def require_admin(user: m.User = Depends(current_user)) -> m.User:
    if user.role != "admin":
        raise AppError(403, "FORBIDDEN", "Bu amal uchun ruxsatingiz yo‘q.")
    return user


@dataclass(frozen=True)
class PartnerActor:
    """Telegram Mini App YOKI veb-hamkor sessiyasi uchun yagona qat'iy izolyatsiyalangan identifikator."""
    auth_mode: str              # "telegram" | "web"
    actor_id: int               # Telegram chat_id yoki User.id
    display_name: str
    telegram_chat_id: int | None = None
    web_user: m.User | None = None


def partner_actor(request: Request, db: Session = Depends(get_db)) -> PartnerActor:
    """1) `Authorization: tma <initData>` (yoki dev `X-Dev-User-Id`) -> Telegram Mini App hamkori.
       2) Aks holda `karvon_session` cookie (FAQAT role == 'partner') -> Veb-hamkor (CSRF tekshiruvi bilan).
       Eslatma: boshqa rollar (organizer/admin) yoki noto'g'ri Authorization doim 401 UNAUTHORIZED qaytaradi."""
    auth = request.headers.get("authorization")
    if auth is not None:
        if not auth.startswith("tma "):
            raise AppError(401, "UNAUTHORIZED", "Hamkor sifatida tizimga kiring.")
        try:
            tg = validate_init_data(auth[4:].strip(), settings.telegram_bot_token, settings.miniapp_auth_max_age_seconds)
        except InvalidInitData as e:
            raise AppError(401, "UNAUTHORIZED", str(e)) from None
        return PartnerActor("telegram", tg.id, tg.first_name, telegram_chat_id=tg.id)

    dev_hdr = request.headers.get("x-dev-user-id")
    if dev_hdr is not None:
        if not settings.miniapp_dev_auth or not dev_hdr.lstrip("-").isdigit():
            raise AppError(401, "UNAUTHORIZED", "Hamkor sifatida tizimga kiring.")
        uid = int(dev_hdr)
        return PartnerActor("telegram", uid, f"Dev#{uid}", telegram_chat_id=uid)

    token = request.cookies.get(COOKIE)
    if token:
        user = user_from_token(db, token)
        if user is not None and user.role == "partner":
            csrf_guard(request)
            return PartnerActor("web", user.id, user.full_name, web_user=user)

    raise AppError(401, "UNAUTHORIZED", "Hamkor sifatida tizimga kiring (Telegram Mini App yoki Hamkor hisobi).")


def partner_owned_entities(db: Session, actor: PartnerActor) -> list[dict]:
    """Hamkorga tegishli barcha obyektlar (kind, id, name)."""
    ents: list[dict] = []
    if actor.auth_mode == "telegram" and actor.telegram_chat_id is not None:
        for kind, model, label in (
            ("venue", m.Venue, "name"),
            ("hotel", m.PartnerHotel, "name"),
            ("addon", m.Addon, "provider_name"),
        ):
            for e in db.scalars(select(model).where(model.telegram_chat_id == actor.telegram_chat_id).order_by(model.id)):
                ents.append(dict(kind=kind, id=e.id, name=getattr(e, label)))
        return ents

    if actor.auth_mode == "web" and actor.web_user is not None:
        memberships = list(
            db.scalars(
                select(m.PartnerMembership)
                .where(m.PartnerMembership.user_id == actor.web_user.id)
                .order_by(m.PartnerMembership.entity_kind, m.PartnerMembership.entity_id)
            )
        )
        models_map = {"venue": (m.Venue, "name"), "hotel": (m.PartnerHotel, "name"), "addon": (m.Addon, "provider_name")}
        for mem in memberships:
            mod, label = models_map[mem.entity_kind]
            ent = db.get(mod, mem.entity_id)
            if ent is not None:
                ents.append(dict(kind=mem.entity_kind, id=ent.id, name=getattr(ent, label)))
    return ents
