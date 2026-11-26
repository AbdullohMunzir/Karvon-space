"""Hamkor bo'lish arizasi (Self-Onboarding) va Maydon Media yuklash (rasm / PDF sxema) API'si."""
import json
import re
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..ai.ratelimit import RateLimiter
from ..auth import COOKIE, csrf_guard, partner_actor, partner_owned_entities, require_admin, user_from_token
from ..bot import linking
from ..database import get_db
from ..errors import AppError
from ..security import hash_password, normalize_email, valid_email
from ..services import audit_svc, media_svc

router = APIRouter(prefix="/api")
apply_by_ip = RateLimiter(lambda: 5)


class PartnerApplicationCreate(BaseModel):
    applicant_name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=254)
    phone: str = Field(min_length=7, max_length=40)
    company_name: str = Field(min_length=2, max_length=200)
    org_inn: str = Field(max_length=20)
    entity_kind: Literal["venue", "hotel", "addon"]
    region_key: str = Field(max_length=40)
    city: str = Field(min_length=2, max_length=80)
    entity_name: str = Field(min_length=2, max_length=200)
    capacity: int = Field(default=0, ge=0, le=50_000)
    base_rooms: int = Field(default=0, ge=0, le=5_000)
    price_per_day: int = Field(default=0, ge=0)
    notes: str = Field(default="", max_length=1000)


class ApplicationReviewRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    review_note: str = Field(default="", max_length=300)
    create_web_account: bool = True
    entity_id_override: str | None = Field(default=None, max_length=40)


def _app_out(row: m.PartnerApplication) -> dict:
    return dict(
        id=row.id,
        applicant_name=row.applicant_name,
        email=row.email,
        phone=row.phone,
        company_name=row.company_name,
        org_inn=row.org_inn,
        entity_kind=row.entity_kind,
        region_key=row.region_key,
        city=row.city,
        entity_name=row.entity_name,
        capacity=row.capacity,
        base_rooms=row.base_rooms,
        price_per_day=row.price_per_day,
        notes=row.notes,
        status=row.status,
        review_note=row.review_note,
        created_entity_id=row.created_entity_id,
        created_at=row.created_at,
        reviewed_at=row.reviewed_at,
    )


# ---- Ommaviy: Hamkor bo'lish arizasi ----
@router.post("/partner-applications", status_code=201)
def submit_partner_application(body: PartnerApplicationCreate, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "unknown"
    if not apply_by_ip.allow(ip):
        raise AppError(429, "RATE_LIMITED", "Arizalar soni cheklangan. Birozdan keyin urinib ko‘ring.")
    email = normalize_email(body.email)
    if not valid_email(email):
        raise AppError(422, "INVALID_EMAIL", "Email manzili noto‘g‘ri.")
    if not re.fullmatch(r"[0-9]{9}", body.org_inn.strip()):
        raise AppError(422, "INVALID_INN", "STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.")
    if db.get(m.Region, body.region_key) is None:
        raise AppError(422, "INVALID_REGION", f"Hudud topilmadi: {body.region_key}")

    row = m.PartnerApplication(
        applicant_name=body.applicant_name.strip(),
        email=email,
        phone=body.phone.strip(),
        company_name=body.company_name.strip(),
        org_inn=body.org_inn.strip(),
        entity_kind=body.entity_kind,
        region_key=body.region_key,
        city=body.city.strip(),
        entity_name=body.entity_name.strip(),
        capacity=body.capacity,
        base_rooms=body.base_rooms,
        price_per_day=body.price_per_day,
        notes=body.notes.strip(),
        status="pending",
        created_at=audit_svc.utc_now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _app_out(row)


# ---- Admin: Arizalarni ko'rish va 1-bosishda hamkorni faollashtirish ----
@router.get("/admin/partner-applications")
def list_partner_applications(
    status: Literal["pending", "approved", "rejected"] | None = Query(None),
    db: Session = Depends(get_db),
    _admin: m.User = Depends(require_admin),
):
    q = select(m.PartnerApplication).order_by(m.PartnerApplication.id.desc())
    if status:
        q = q.where(m.PartnerApplication.status == status)
    return {"items": [_app_out(r) for r in db.scalars(q)]}


@router.post("/admin/partner-applications/{app_id}/review")
def review_partner_application(
    app_id: int,
    body: ApplicationReviewRequest,
    db: Session = Depends(get_db),
    admin: m.User = Depends(require_admin),
):
    row = db.get(m.PartnerApplication, app_id)
    if row is None:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Ariza topilmadi.")
    if row.status != "pending":
        raise AppError(409, "APPLICATION_ALREADY_REVIEWED", "Bu ariza bo‘yicha qaror allaqachon qabul qilingan.")

    now_iso = audit_svc.utc_now()
    row.status = body.decision
    row.reviewed_by_user_id = admin.id
    row.review_note = body.review_note.strip() or None
    row.reviewed_at = now_iso

    created_entity_id: str | None = None
    temp_password: str | None = None
    telegram_start_command: str | None = None

    if body.decision == "approved":
        if row.entity_kind == "venue":
            eid = (body.entity_id_override or "").strip()
            if not eid:
                eid = f"v-{row.region_key[:3]}-p{row.id}"
                while db.get(m.Venue, eid) is not None:
                    eid = f"v-{row.region_key[:3]}-p{row.id}-{secrets.token_hex(2)}"
            if db.get(m.Venue, eid) is None:
                db.add(
                    m.Venue(
                        id=eid,
                        name=row.entity_name,
                        city=row.city,
                        region_key=row.region_key,
                        arch_type="congress",
                        arch_label="Tasdiqlangan Hamkor Maydon",
                        capacity=max(50, row.capacity or 200),
                        expo_sqm=0,
                        max_kw=120,
                        base_rooms=row.base_rooms,
                        price_per_day=max(1_000_000, row.price_per_day or 10_000_000),
                        formats_json=json.dumps(["Konferensiya & Forum"], ensure_ascii=False),
                        specs_json=json.dumps({}, ensure_ascii=False),
                        data_source="verified",
                    )
                )
            created_entity_id = eid
        elif body.entity_id_override:
            created_entity_id = body.entity_id_override.strip()

        row.created_entity_id = created_entity_id
        db.flush()

        if body.create_web_account and created_entity_id:
            existing_user = db.scalar(select(m.User).where(m.User.email == row.email))
            if existing_user is None:
                temp_password = f"Krv{secrets.token_hex(4)}9!"
                partner_user = m.User(
                    email=row.email,
                    password_hash=hash_password(temp_password),
                    full_name=row.applicant_name,
                    role="partner",
                    org_name=row.company_name,
                    org_inn=row.org_inn,
                    phone=row.phone,
                    token_version=1,
                    is_active=1,
                    created_at=now_iso,
                )
                db.add(partner_user)
                db.flush()
            else:
                partner_user = existing_user
            exists_mem = db.scalar(
                select(m.PartnerMembership).where(
                    m.PartnerMembership.user_id == partner_user.id,
                    m.PartnerMembership.entity_kind == row.entity_kind,
                    m.PartnerMembership.entity_id == created_entity_id,
                )
            )
            if exists_mem is None:
                db.add(
                    m.PartnerMembership(
                        user_id=partner_user.id,
                        entity_kind=row.entity_kind,
                        entity_id=created_entity_id,
                        created_at=now_iso,
                    )
                )

        if created_entity_id:
            try:
                telegram_start_command = f"/start {linking.invite_payload(created_entity_id)}"
            except RuntimeError:
                telegram_start_command = None

    db.commit()
    db.refresh(row)
    return {
        "application": _app_out(row),
        "created_entity_id": created_entity_id,
        "temp_password": temp_password,
        "telegram_start_command": telegram_start_command,
    }


# ---- Maydon Mediasi (Ommaviy ko'rish + Admin yoki Egalik qiluvchi Hamkor yuklashi) ----
def _assert_can_manage_venue_media(request: Request, db: Session, venue_id: str) -> None:
    csrf_guard(request)
    user = user_from_token(db, request.cookies.get(COOKIE))
    if user is not None and user.role == "admin":
        return
    actor = partner_actor(request, db)
    owned = partner_owned_entities(db, actor)
    if not any(e["kind"] == "venue" and e["id"] == venue_id for e in owned):
        raise AppError(403, "FORBIDDEN", "Bu maydon rasmlarini boshqarish huquqingiz yo‘q.")


@router.get("/venues/{venue_id}/media")
def get_venue_media(venue_id: str, db: Session = Depends(get_db)):
    return {"items": media_svc.list_venue_media(db, venue_id)}


@router.post("/venues/{venue_id}/media", status_code=201)
async def upload_venue_media(
    venue_id: str,
    request: Request,
    file: UploadFile = File(...),
    kind: Literal["photo", "floorplan", "brochure"] = Form("photo"),
    title: str = Form(""),
    is_cover: bool = Form(False),
    db: Session = Depends(get_db),
):
    _assert_can_manage_venue_media(request, db, venue_id)
    data = await file.read()
    return media_svc.save_venue_media(
        db,
        venue_id,
        data=data,
        declared_content_type=file.content_type,
        kind=kind,
        title=title,
        is_cover=is_cover,
    )


@router.delete("/venues/{venue_id}/media/{media_id}", status_code=204)
def remove_venue_media(venue_id: str, media_id: int, request: Request, db: Session = Depends(get_db)):
    _assert_can_manage_venue_media(request, db, venue_id)
    media_svc.delete_venue_media(db, venue_id, media_id)
