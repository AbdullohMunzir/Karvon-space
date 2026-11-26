"""B2B Moliya dvigateli: Hisob-faktura (Invoice), Idempotent To'lovlar (Payment) va Hamkor Hisob-kitobi (PartnerPayout).

Asosiy kafolatlar:
- `external_ref` bo'yicha 100% idempotentlik: Payme/Click/bank qayta yuborilsa ham ikki marta yozilmaydi.
- `SELECT ... FOR UPDATE` qulfi: parallel to'lovlarda ortiqcha to'lov (`OVERPAYMENT`) va poyga sharoiti imkonsiz.
- Hisob-faktura to'liq to'langach (`status='paid'`), barcha tasdiqlangan faol dispatchlar uchun avtomatik
  `PartnerPayout` yaratiladi: `commission = round(gross * 0.08)`, `net = gross - commission`.
"""
import hashlib
import hmac
import threading
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .. import events, models as m
from ..config import settings
from ..database import engine
from ..errors import AppError
from . import audit_svc
from .pricing import commission

_sqlite_payment_lock = threading.RLock()


def _next_invoice_number(db: Session) -> int:
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    stmt = (
        update(m.Counter)
        .where(m.Counter.name == "invoice_no")
        .values(value=m.Counter.value + 1)
        .returning(m.Counter.value)
    )
    if dialect == "postgresql":
        with engine.begin() as conn:
            conn.execute(pg_insert(m.Counter).values(name="invoice_no", value=100).on_conflict_do_nothing(index_elements=["name"]))
            return conn.execute(stmt).scalar_one()
    if dialect == "sqlite":
        db.execute(sqlite_insert(m.Counter).values(name="invoice_no", value=100).on_conflict_do_nothing(index_elements=["name"]))
        return db.execute(stmt).scalar_one()
    if db.get(m.Counter, "invoice_no") is None:
        db.add(m.Counter(name="invoice_no", value=100))
        db.flush()
    return db.execute(stmt).scalar_one()


def _invoice_out(inv: m.Invoice, payments: list[m.Payment]) -> dict:
    return dict(
        id=inv.id,
        booking_id=inv.booking_id,
        org_name=inv.org_name,
        org_inn=inv.org_inn,
        subtotal=inv.subtotal,
        vat_amount=inv.vat_amount,
        total_amount=inv.total_amount,
        paid_amount=inv.paid_amount,
        balance_due=inv.total_amount - inv.paid_amount,
        status=inv.status,
        due_at=inv.due_at,
        paid_at=inv.paid_at,
        created_at=inv.created_at,
        payments=[
            dict(
                id=p.id,
                invoice_id=p.invoice_id,
                provider=p.provider,
                external_ref=p.external_ref,
                amount=p.amount,
                status=p.status,
                note=p.note,
                created_at=p.created_at,
            )
            for p in payments
        ],
    )


def _payout_out(po: m.PartnerPayout) -> dict:
    return dict(
        id=po.id,
        booking_id=po.booking_id,
        dispatch_id=po.dispatch_id,
        vendor_type=po.vendor_type,
        vendor_name=po.vendor_name,
        gross_amount=po.gross_amount,
        commission_rate=po.commission_rate,
        commission_amount=po.commission_amount,
        net_amount=po.net_amount,
        status=po.status,
        payment_ref=po.payment_ref,
        paid_at=po.paid_at,
        created_at=po.created_at,
    )


def ensure_invoice_in_tx(db: Session, booking: m.Booking, due_days: int = 5) -> m.Invoice:
    """Tranzaksiya ichida bron uchun idempotent Invoice yaratadi (bor bo'lsa qaytaradi)."""
    existing = db.scalar(select(m.Invoice).where(m.Invoice.booking_id == booking.id))
    if existing is not None:
        return existing
    if booking.status in ("rejected", "cancelled", "expired"):
        raise AppError(409, "BOOKING_CLOSED", "Yopilgan bron uchun hisob-faktura chiqarib bo‘lmaydi.")

    now_dt = datetime.now(timezone.utc)
    num = _next_invoice_number(db)
    inv_id = f"INV-{now_dt.year}-{num:04d}"
    inv = m.Invoice(
        id=inv_id,
        booking_id=booking.id,
        user_id=booking.user_id,
        org_name=booking.org_name,
        org_inn=booking.org_inn,
        subtotal=booking.subtotal,
        vat_amount=booking.vat_amount,
        total_amount=booking.total_price,
        paid_amount=0,
        status="issued",
        due_at=(now_dt + timedelta(days=due_days)).isoformat(timespec="seconds"),
        created_at=now_dt.isoformat(timespec="seconds"),
    )
    db.add(inv)
    db.flush()
    ensure_milestones_in_tx(db, inv, booking)
    audit_svc.log_booking_event(
        db,
        booking.id,
        actor_type="system",
        actor_label="KARVON Billing",
        event_type="invoice_issued",
        title=f"Hisob-faktura #{inv_id} shakllantirildi",
        detail=f"To‘lov summasi: {booking.total_price:,} so‘m (12% QQS bilan)",
        tone="terracotta",
    )
    return inv


def ensure_milestones_in_tx(db: Session, inv: m.Invoice, booking: m.Booking) -> list[m.PaymentMilestone]:
    """Hisob-faktura uchun standart B2B bosqichli to'lov rejasini (30% / 50% / 20%) yaratadi."""
    existing = list(
        db.scalars(
            select(m.PaymentMilestone)
            .where(m.PaymentMilestone.invoice_id == inv.id)
            .order_by(m.PaymentMilestone.seq)
        )
    )
    if existing:
        return existing

    now_dt = datetime.now(timezone.utc)
    try:
        ev_d = date.fromisoformat(str(booking.date_start)[:10])
        ev_dt = datetime(ev_d.year, ev_d.month, ev_d.day, tzinfo=timezone.utc)
    except Exception:
        ev_dt = now_dt + timedelta(days=20)

    a1 = round(inv.total_amount * 0.30)
    a2 = round(inv.total_amount * 0.50)
    a3 = max(0, inv.total_amount - a1 - a2)
    specs = [
        (1, "Bron depoziti (30%)", 30, a1, (now_dt + timedelta(days=2)).isoformat(timespec="seconds")),
        (2, "Tadbirdan 14 kun oldin (50%)", 50, a2, max(now_dt + timedelta(days=3), ev_dt - timedelta(days=14)).isoformat(timespec="seconds")),
        (3, "Yakuniy dalolatnoma (20%)", 20, a3, (ev_dt + timedelta(days=booking.duration_days + 3)).isoformat(timespec="seconds")),
    ]
    rows: list[m.PaymentMilestone] = []
    for seq, lbl, pct, amt, due in specs:
        row = m.PaymentMilestone(
            invoice_id=inv.id,
            seq=seq,
            label=lbl,
            percent=pct,
            amount=amt,
            due_at=due,
            status="pending",
        )
        db.add(row)
        rows.append(row)
    db.flush()
    return rows


def _sync_milestones_in_tx(db: Session, inv: m.Invoice, now_iso: str) -> None:
    rows = list(
        db.scalars(
            select(m.PaymentMilestone)
            .where(m.PaymentMilestone.invoice_id == inv.id)
            .order_by(m.PaymentMilestone.seq)
        )
    )
    cum = 0
    for ms in rows:
        cum += ms.amount
        if ms.status != "waived":
            if inv.paid_amount >= cum and ms.amount > 0:
                if ms.status != "paid":
                    ms.status = "paid"
                    ms.paid_at = now_iso
            elif ms.status == "paid":
                ms.status = "pending"
                ms.paid_at = None


def adjust_invoice_for_change_order_in_tx(
    db: Session,
    booking: m.Booking,
    delta_sub: int,
    delta_vat: int,
    delta_total: int,
    title: str,
) -> m.Invoice | None:
    """Bron uchun ochiq invoice bo'lsa qo'shimcha kelishuv summasini atomik qo'shadi."""
    inv = db.execute(
        select(m.Invoice).where(m.Invoice.booking_id == booking.id).with_for_update()
    ).scalar_one_or_none()
    if inv is None or inv.status in ("cancelled", "refunded"):
        return inv
    inv.subtotal += delta_sub
    inv.vat_amount += delta_vat
    inv.total_amount += delta_total
    if inv.paid_amount < inv.total_amount and inv.status == "paid":
        inv.status = "partially_paid"
        inv.paid_at = None

    last_seq = int(
        db.scalar(select(func.coalesce(func.max(m.PaymentMilestone.seq), 0)).where(m.PaymentMilestone.invoice_id == inv.id))
        or 0
    )
    db.add(
        m.PaymentMilestone(
            invoice_id=inv.id,
            seq=last_seq + 1,
            label=f"Qo‘shimcha kelishuv: {title}"[:80],
            percent=0,
            amount=max(0, delta_total),
            due_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat(timespec="seconds"),
            status="pending",
        )
    )
    db.flush()
    return inv


def list_invoice_milestones(db: Session, invoice_id: str, user: m.User) -> list[dict]:
    get_invoice(db, invoice_id, user)  # egalik va mavjudlik tekshiruvi
    rows = db.scalars(
        select(m.PaymentMilestone)
        .where(m.PaymentMilestone.invoice_id == invoice_id)
        .order_by(m.PaymentMilestone.seq)
    )
    return [
        dict(
            id=r.id,
            invoice_id=r.invoice_id,
            seq=r.seq,
            label=r.label,
            percent=r.percent,
            amount=r.amount,
            due_at=r.due_at,
            status=r.status,
            paid_at=r.paid_at,
        )
        for r in rows
    ]


def issue_invoice_for_booking(db: Session, booking_id: str, user: m.User) -> dict:
    q = select(m.Booking).where(m.Booking.id == booking_id)
    if user.role != "admin":
        q = q.where(m.Booking.user_id == user.id)
    booking = db.scalar(q)
    if booking is None:
        raise AppError(404, "BOOKING_NOT_FOUND", "Bron topilmadi.")
    inv = ensure_invoice_in_tx(db, booking)
    db.commit()
    payments = list(db.scalars(select(m.Payment).where(m.Payment.invoice_id == inv.id).order_by(m.Payment.id)))
    return _invoice_out(inv, payments)


def _generate_partner_payouts_in_tx(db: Session, booking: m.Booking) -> list[m.PartnerPayout]:
    """To'lov yakunlangach har bir faol hamkor dispatchi uchun sof to'lov (gross - 8% komissiya) yaratadi."""
    disps = list(
        db.scalars(
            select(m.BookingDispatch).where(
                m.BookingDispatch.booking_id == booking.id,
                m.BookingDispatch.status.in_(["approved", "pending"]),
            )
        )
    )
    existing_ids = set(
        db.scalars(select(m.PartnerPayout.dispatch_id).where(m.PartnerPayout.booking_id == booking.id))
    )
    now_iso = audit_svc.utc_now()
    created: list[m.PartnerPayout] = []
    for d in disps:
        if d.id in existing_ids:
            continue
        comm = commission(d.amount)
        net = max(0, d.amount - comm)
        po = m.PartnerPayout(
            booking_id=booking.id,
            dispatch_id=d.id,
            vendor_type=d.vendor_type,
            vendor_name=d.vendor_name,
            gross_amount=d.amount,
            commission_rate=settings.platform_commission_rate,
            commission_amount=comm,
            net_amount=net,
            status="pending",
            created_at=now_iso,
        )
        db.add(po)
        created.append(po)
    db.flush()
    return created


def record_payment(
    db: Session,
    invoice_id: str,
    *,
    provider: str,
    external_ref: str,
    amount: int,
    recorded_by_user_id: int | None = None,
    note: str = "",
) -> dict:
    """Atomik va idempotent to'lov qabul qilish (bank o'tkazmasi, Payme, Click, Uzum)."""
    if db.bind is not None and db.bind.dialect.name == "sqlite":
        with _sqlite_payment_lock:
            return _record_payment_tx(
                db,
                invoice_id,
                provider=provider,
                external_ref=external_ref,
                amount=amount,
                recorded_by_user_id=recorded_by_user_id,
                note=note,
            )
    return _record_payment_tx(
        db,
        invoice_id,
        provider=provider,
        external_ref=external_ref,
        amount=amount,
        recorded_by_user_id=recorded_by_user_id,
        note=note,
    )


def _record_payment_tx(
    db: Session,
    invoice_id: str,
    *,
    provider: str,
    external_ref: str,
    amount: int,
    recorded_by_user_id: int | None = None,
    note: str = "",
) -> dict:
    clean_ref = external_ref.strip()
    if len(clean_ref) < 3:
        raise AppError(422, "INVALID_REF", "To‘lov tranzaksiya raqami (`external_ref`) kamida 3 belgi bo‘lishi kerak.")
    if amount <= 0:
        raise AppError(422, "INVALID_AMOUNT", "To‘lov summasi 0 dan katta bo‘lishi shart.")

    # 1. Idempotency check — bir xil external_ref ikki marta yozilmaydi!
    dup = db.scalar(select(m.Payment).where(m.Payment.external_ref == clean_ref))
    if dup is not None:
        inv = db.get(m.Invoice, dup.invoice_id)
        payments = list(db.scalars(select(m.Payment).where(m.Payment.invoice_id == inv.id).order_by(m.Payment.id)))
        return {"idempotent_replay": True, "invoice": _invoice_out(inv, payments), "payouts_created": 0}

    payouts_created = 0
    booking_id = ""
    inv_status = ""
    try:
        inv = db.execute(select(m.Invoice).where(m.Invoice.id == invoice_id).with_for_update()).scalar_one_or_none()
        if inv is None:
            raise AppError(404, "INVOICE_NOT_FOUND", "Hisob-faktura topilmadi.")
        if inv.status in ("cancelled", "refunded"):
            raise AppError(409, "INVOICE_CLOSED", "Bekor qilingan hisob-fakturaga to‘lov kiritib bo‘lmaydi.")
        if inv.paid_amount + amount > inv.total_amount:
            raise AppError(
                409,
                "OVERPAYMENT",
                f"To‘lov qoldiq summadan ({inv.total_amount - inv.paid_amount:,} so‘m) oshib ketdi.",
            )

        now_iso = audit_svc.utc_now()
        p = m.Payment(
            invoice_id=inv.id,
            provider=provider,
            external_ref=clean_ref,
            amount=amount,
            status="succeeded",
            recorded_by_user_id=recorded_by_user_id,
            note=note.strip()[:300],
            created_at=now_iso,
        )
        db.add(p)
        inv.paid_amount += amount
        if inv.paid_amount == inv.total_amount:
            inv.status = "paid"
            inv.paid_at = now_iso
        else:
            inv.status = "partially_paid"
        _sync_milestones_in_tx(db, inv, now_iso)

        booking = db.get(m.Booking, inv.booking_id)
        booking_id = inv.booking_id
        inv_status = inv.status
        if inv.status == "paid" and booking is not None:
            created = _generate_partner_payouts_in_tx(db, booking)
            payouts_created = len(created)

        audit_svc.log_booking_event(
            db,
            inv.booking_id,
            actor_type="admin" if recorded_by_user_id else "system",
            actor_label=provider.upper(),
            event_type="payment_received",
            title=f"To‘lov qabul qilindi: {amount:,} so‘m ({provider})",
            detail=f"Invoice #{inv.id} · Ref: {clean_ref} · Holat: {inv.status}",
            tone="emerald",
        )
        audit_svc.notify_user(
            db,
            inv.user_id,
            booking_id=inv.booking_id,
            title=f"To‘lov tasdiqlandi (#{inv.id})",
            body=f"{amount:,} so‘m qabul qilindi. Hisob holati: {inv.status}.",
            tone="emerald",
        )
        db.commit()
        payments = list(db.scalars(select(m.Payment).where(m.Payment.invoice_id == inv.id).order_by(m.Payment.id)))
        out = _invoice_out(inv, payments)
    except Exception:
        db.rollback()
        raise

    events.publish({"type": "invoice_updated", "booking_id": booking_id, "invoice_id": invoice_id, "status": inv_status})
    return {"idempotent_replay": False, "invoice": out, "payouts_created": payouts_created}


def verify_webhook_signature(raw_body: bytes, signature: str | None) -> None:
    if not settings.payment_webhook_secret:
        raise AppError(503, "WEBHOOK_NOT_CONFIGURED", "PAYMENT_WEBHOOK_SECRET .env da sozlanmagan.")
    expected = hmac.new(settings.payment_webhook_secret.encode(), raw_body, hashlib.sha256).hexdigest()
    if not signature or not hmac.compare_digest(signature.strip().lower(), expected.lower()):
        raise AppError(401, "INVALID_SIGNATURE", "Webhook HMAC imzosi noto‘g‘ri.")


def list_invoices(db: Session, user: m.User) -> list[dict]:
    q = select(m.Invoice).order_by(m.Invoice.created_at.desc(), m.Invoice.id.desc())
    if user.role != "admin":
        q = q.where(m.Invoice.user_id == user.id)
    invs = list(db.scalars(q))
    inv_ids = [i.id for i in invs]
    by_inv: dict[str, list[m.Payment]] = {}
    if inv_ids:
        for p in db.scalars(select(m.Payment).where(m.Payment.invoice_id.in_(inv_ids)).order_by(m.Payment.id)):
            by_inv.setdefault(p.invoice_id, []).append(p)
    return [_invoice_out(i, by_inv.get(i.id, [])) for i in invs]


def get_invoice(db: Session, invoice_id: str, user: m.User) -> dict:
    q = select(m.Invoice).where(m.Invoice.id == invoice_id)
    if user.role != "admin":
        q = q.where(m.Invoice.user_id == user.id)
    inv = db.scalar(q)
    if inv is None:
        raise AppError(404, "INVOICE_NOT_FOUND", "Hisob-faktura topilmadi.")
    payments = list(db.scalars(select(m.Payment).where(m.Payment.invoice_id == inv.id).order_by(m.Payment.id)))
    return _invoice_out(inv, payments)


def list_partner_payouts_for_dispatches(db: Session, dispatch_ids: list[str]) -> list[dict]:
    if not dispatch_ids:
        return []
    rows = db.scalars(
        select(m.PartnerPayout)
        .where(m.PartnerPayout.dispatch_id.in_(dispatch_ids))
        .order_by(m.PartnerPayout.id.desc())
    )
    return [_payout_out(r) for r in rows]


def list_all_payouts(db: Session, status: str | None = None) -> list[dict]:
    q = select(m.PartnerPayout).order_by(m.PartnerPayout.id.desc())
    if status:
        q = q.where(m.PartnerPayout.status == status)
    return [_payout_out(r) for r in db.scalars(q)]


def settle_payout(db: Session, payout_id: int, payment_ref: str) -> dict:
    po = db.get(m.PartnerPayout, payout_id)
    if po is None:
        raise AppError(404, "PAYOUT_NOT_FOUND", "Hamkor hisob-kitob yozuvi topilmadi.")
    if po.status == "paid":
        return _payout_out(po)
    po.status = "paid"
    po.payment_ref = payment_ref.strip()[:128]
    po.paid_at = audit_svc.utc_now()
    db.commit()
    return _payout_out(po)


def cashflow_summary(db: Session) -> dict:
    invoiced = int(
        db.scalar(
            select(func.coalesce(func.sum(m.Invoice.total_amount), 0)).where(m.Invoice.status != "cancelled")
        )
        or 0
    )
    collected = int(
        db.scalar(
            select(func.coalesce(func.sum(m.Invoice.paid_amount), 0)).where(m.Invoice.status != "cancelled")
        )
        or 0
    )
    payouts_pending = int(
        db.scalar(
            select(func.coalesce(func.sum(m.PartnerPayout.net_amount), 0)).where(
                m.PartnerPayout.status.in_(["pending", "scheduled"])
            )
        )
        or 0
    )
    payouts_paid = int(
        db.scalar(
            select(func.coalesce(func.sum(m.PartnerPayout.net_amount), 0)).where(m.PartnerPayout.status == "paid")
        )
        or 0
    )
    comm_earned = int(
        db.scalar(select(func.coalesce(func.sum(m.PartnerPayout.commission_amount), 0))) or 0
    )
    return {
        "invoiced_total": invoiced,
        "collected_total": collected,
        "outstanding_receivables": max(0, invoiced - collected),
        "partner_payouts_pending": payouts_pending,
        "partner_payouts_paid": payouts_paid,
        "net_commission_earned": comm_earned,
    }
