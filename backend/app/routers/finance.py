"""B2B Moliya endpointlari: Hisob-faktura, Idempotent Bank/Payme/Click to'lovlari va Hamkor hisob-kitoblari."""
import json
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import PartnerActor, partner_actor, require_admin, require_organizer_or_admin
from ..database import get_db
from ..errors import AppError
from ..services import finance_svc
from .partner import _owned_dispatch_query

router = APIRouter(prefix="/api")


class RecordPaymentRequest(BaseModel):
    provider: Literal["bank_transfer", "payme", "click", "uzum"] = "bank_transfer"
    external_ref: str = Field(min_length=3, max_length=128)
    amount: int = Field(gt=0)
    note: str = Field(default="", max_length=300)


class SettlePayoutRequest(BaseModel):
    payment_ref: str = Field(min_length=3, max_length=128)


class WebhookPaymentPayload(BaseModel):
    invoice_id: str = Field(max_length=40)
    external_ref: str = Field(min_length=3, max_length=128)
    amount: int = Field(gt=0)
    note: str = Field(default="", max_length=300)


# ---- Tashkilotchi / Admin: Hisob-fakturalar ----
@router.get("/invoices")
def list_invoices(db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return {"items": finance_svc.list_invoices(db, user)}


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: str, db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return finance_svc.get_invoice(db, invoice_id, user)


@router.post("/invoices/for-booking/{booking_id}", status_code=201)
def issue_invoice(booking_id: str, db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return finance_svc.issue_invoice_for_booking(db, booking_id, user)


# ---- Admin: Bank o'tkazmasi qayd etish, Hamkor payout'lari va Cashflow ----
@router.post("/admin/invoices/{invoice_id}/payments")
def admin_record_payment(
    invoice_id: str,
    body: RecordPaymentRequest,
    db: Session = Depends(get_db),
    admin: m.User = Depends(require_admin),
):
    return finance_svc.record_payment(
        db,
        invoice_id,
        provider=body.provider,
        external_ref=body.external_ref,
        amount=body.amount,
        recorded_by_user_id=admin.id,
        note=body.note,
    )


@router.get("/admin/payouts")
def admin_list_payouts(
    status: Literal["pending", "scheduled", "paid"] | None = Query(None),
    db: Session = Depends(get_db),
    _admin: m.User = Depends(require_admin),
):
    return {"items": finance_svc.list_all_payouts(db, status=status)}


@router.patch("/admin/payouts/{payout_id}/mark-paid")
def admin_settle_payout(
    payout_id: int,
    body: SettlePayoutRequest,
    db: Session = Depends(get_db),
    _admin: m.User = Depends(require_admin),
):
    return finance_svc.settle_payout(db, payout_id, body.payment_ref)


@router.get("/admin/cashflow")
def admin_cashflow(db: Session = Depends(get_db), _admin: m.User = Depends(require_admin)):
    return finance_svc.cashflow_summary(db)


# ---- Hamkor: FAQAT o'z dispatchlarining sof to'lovlari (narx izolyatsiyasi bilan) ----
@router.get("/partner/payouts")
def partner_my_payouts(actor: PartnerActor = Depends(partner_actor), db: Session = Depends(get_db)):
    owned_disps = list(db.scalars(_owned_dispatch_query(db, actor)))
    return {"items": finance_svc.list_partner_payouts_for_dispatches(db, [d.id for d in owned_disps])}


# ---- Tashqi to'lov tizimi Webhook (Payme / Click / Uzum) — HMAC-SHA256 + Idempotent ----
@router.post("/payments/webhook/{provider}")
async def payment_provider_webhook(
    provider: Literal["payme", "click", "uzum"],
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    finance_svc.verify_webhook_signature(raw_body, request.headers.get("x-karvon-signature"))
    try:
        payload = WebhookPaymentPayload.model_validate(json.loads(raw_body.decode("utf-8")))
    except Exception:
        raise AppError(422, "VALIDATION_ERROR", "Webhook JSON tuzilmasi noto‘g‘ri.") from None
    return finance_svc.record_payment(
        db,
        payload.invoice_id,
        provider=provider,
        external_ref=payload.external_ref,
        amount=payload.amount,
        recorded_by_user_id=None,
        note=payload.note or f"{provider} webhook",
    )
