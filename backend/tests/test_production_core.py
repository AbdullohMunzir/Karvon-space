"""Production Core testlari: B2B Invoice/Payment/Payme Webhook/Partner Payout (8%),
Media magic-bytes himoyasi, Hamkor Self-Onboarding, Logout-all, Parol tiklash/almashtirish, SLA & /api/ready."""
import hashlib
import hmac
import json
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app import models as m
from app.config import settings
from app.database import SessionLocal
from app.seed import reset_and_seed
from app.services.scheduler import sla_scheduler
from .authutil import anon, as_user

WEBHOOK_SECRET = "payme-prod-hmac-secret-999"


@pytest.fixture(autouse=True)
def fresh_prod(monkeypatch):
    reset_and_seed()
    monkeypatch.setattr(settings, "bot_invite_secret", "prod-invite-secret-123456")
    monkeypatch.setattr(settings, "payment_webhook_secret", WEBHOOK_SECRET)


def test_readiness_probe_and_scheduler_sweep():
    assert anon().get("/api/ready").json()["db"] == "ok"

    org = as_user(2, "organizer")
    bid = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-07-05",
            "duration_days": 1,
            "org_name": "SLA Checker MChJ",
            "org_inn": "307998877",
        },
    ).json()["id"]

    with SessionLocal() as db:
        db.get(m.Booking, bid).expires_at = "2020-01-01T00:00:00+00:00"
        db.commit()

    assert sla_scheduler._sweep_once() == 1
    assert org.get(f"/api/bookings/{bid}").json()["status"] == "expired"


def test_onboarding_media_security_and_full_b2b_finance_ledger():
    # 1. Public partner application
    r_app = anon().post(
        "/api/partner-applications",
        json={
            "applicant_name": "Dilshod Karimov",
            "email": "sales@registonhall.uz",
            "phone": "+998901112233",
            "company_name": "Registon Grand MChJ",
            "org_inn": "305554433",
            "entity_kind": "venue",
            "region_key": "samarqand",
            "city": "Samarqand",
            "entity_name": "Registon Grand Congress Hall",
            "capacity": 650,
            "base_rooms": 140,
            "price_per_day": 22_000_000,
        },
    )
    assert r_app.status_code == 201
    app_id = r_app.json()["id"]

    # 2. Admin approves application in 1 click -> verified venue + isolated web partner + invite cmd
    admin = as_user(1, "admin")
    rev = admin.post(
        f"/api/admin/partner-applications/{app_id}/review",
        json={"decision": "approved", "review_note": "STIR tasdiqlandi", "create_web_account": True},
    )
    assert rev.status_code == 200
    d_rev = rev.json()
    vid = d_rev["created_entity_id"]
    pw = d_rev["temp_password"]
    assert vid == "v-sam-p1" and pw and d_rev["telegram_start_command"].startswith(f"/start {vid}_")

    # 3. Venue Media upload security: reject HTML XSS disguised as JPG, allow PNG magic bytes
    bad_media = admin.post(
        f"/api/venues/{vid}/media",
        files={"file": ("evil.jpg", b"<script>alert(1)</script>", "image/jpeg")},
        data={"kind": "photo", "title": "XSS"},
    )
    assert bad_media.status_code == 422 and bad_media.json()["error"]["code"] == "UNSUPPORTED_MEDIA"

    bad_pdf_photo = admin.post(
        f"/api/venues/{vid}/media",
        files={"file": ("plan.pdf", b"%PDF-1.4\n...", "application/pdf")},
        data={"kind": "photo"},
    )
    assert bad_pdf_photo.status_code == 422

    # Organizer cannot upload venue media
    org = as_user(2, "organizer")
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    assert (
        org.post(
            f"/api/venues/{vid}/media",
            files={"file": ("hall.png", png_bytes, "image/png")},
            data={"kind": "photo"},
        ).status_code
        == 401
    )

    # Owning web partner CAN upload & delete media
    partner = anon()
    assert partner.post("/api/auth/login", json={"email": "sales@registonhall.uz", "password": pw}).status_code == 200
    up = partner.post(
        f"/api/venues/{vid}/media",
        files={"file": ("hall.png", png_bytes, "image/png")},
        data={"kind": "photo", "title": "Asosiy zal", "is_cover": "true"},
    )
    assert up.status_code == 201
    media = up.json()
    assert anon().get(media["url"]).status_code == 200
    assert len(anon().get(f"/api/venues/{vid}/media").json()["items"]) == 1

    # 4. Booking + Partner Approval -> Auto Invoice -> Bank Partial + Payme Webhook + Idempotent Replay -> 8% PartnerPayout!
    booking = org.post(
        "/api/bookings",
        json={
            "venue_id": vid,
            "start_date": "2027-08-14",
            "duration_days": 1,
            "org_name": "TBC Corporate MChJ",
            "org_inn": "308112233",
            "event_title": "TBC Summit 2027",
            "delegates": 300,
        },
    ).json()
    disp_id = booking["dispatches"][0]["id"]
    assert partner.patch(f"/api/partner/dispatches/{disp_id}", json={"decision": "approved"}).status_code == 200

    inv = next(i for i in org.get("/api/invoices").json()["items"] if i["booking_id"] == booking["id"])
    assert inv["status"] == "issued" and inv["total_amount"] == 24_640_000  # 22M + 12% VAT

    half1 = inv["total_amount"] // 2
    half2 = inv["total_amount"] - half1
    rp1 = admin.post(
        f"/api/admin/invoices/{inv['id']}/payments",
        json={"provider": "bank_transfer", "external_ref": "BANK-TT-001", "amount": half1, "note": "50% avans"},
    )
    assert rp1.status_code == 200 and rp1.json()["invoice"]["status"] == "partially_paid"

    # Overpayment must be blocked (409)
    assert (
        admin.post(
            f"/api/admin/invoices/{inv['id']}/payments",
            json={"provider": "bank_transfer", "external_ref": "BANK-OVER", "amount": half2 + 1},
        ).status_code
        == 409
    )

    # Bad HMAC signature -> 401
    wh_body = json.dumps({"invoice_id": inv["id"], "external_ref": "PAYME-TX-77", "amount": half2}).encode()
    assert anon().post("/api/payments/webhook/payme", content=wh_body, headers={"x-karvon-signature": "bad"}).status_code == 401

    # Valid HMAC webhook completes payment & creates PartnerPayout (8% commission)
    sig = hmac.new(WEBHOOK_SECRET.encode(), wh_body, hashlib.sha256).hexdigest()
    ok_wh = anon().post("/api/payments/webhook/payme", content=wh_body, headers={"x-karvon-signature": sig})
    assert ok_wh.status_code == 200 and ok_wh.json()["invoice"]["status"] == "paid" and ok_wh.json()["payouts_created"] == 1

    # Duplicate webhook replay is idempotent
    rep = anon().post("/api/payments/webhook/payme", content=wh_body, headers={"x-karvon-signature": sig})
    assert rep.status_code == 200 and rep.json()["idempotent_replay"] is True

    # Partner sees own payout (0% pilot commission -> 100% net)
    my_po = partner.get("/api/partner/payouts").json()["items"]
    assert len(my_po) == 1
    assert (my_po[0]["gross_amount"], my_po[0]["commission_amount"], my_po[0]["net_amount"]) == (22_000_000, 0, 22_000_000)

    # Admin settles payout & checks cashflow
    assert admin.patch(f"/api/admin/payouts/{my_po[0]['id']}/mark-paid", json={"payment_ref": "PO-101"}).json()["status"] == "paid"
    cf = admin.get("/api/admin/cashflow").json()
    assert cf["collected_total"] == inv["total_amount"] and cf["partner_payouts_paid"] == 22_000_000
    assert partner.delete(f"/api/venues/{vid}/media/{media['id']}").status_code == 204


def test_logout_all_change_password_and_single_use_reset_password():
    org = anon()
    assert org.post("/api/auth/login", json={"email": "org@test.uz", "password": "Parol12345"}).status_code == 200
    stale_cookie = org.cookies.get("karvon_session")

    # Change password refreshes caller cookie & bumps token_version -> old cookie dies!
    ch = org.post("/api/auth/change-password", json={"current_password": "Parol12345", "new_password": "NewOrgPass123"})
    assert ch.status_code == 200
    assert org.get("/api/auth/me").status_code == 200

    replay = anon()
    replay.cookies.set("karvon_session", stale_cookie)
    assert replay.get("/api/auth/me").status_code == 401

    # Logout-all revokes even the fresh cookie
    assert org.post("/api/auth/logout-all").status_code == 204
    assert org.get("/api/auth/me").status_code == 401

    # Forgot password + single-use SHA-256 token reset
    assert anon().post("/api/auth/forgot-password", json={"email": "missing@test.uz"}).status_code == 200
    raw = "prod-single-use-reset-token-0123456789"
    with SessionLocal() as db:
        u = db.scalar(select(m.User).where(m.User.email == "org@test.uz"))
        db.add(
            m.PasswordResetToken(
                user_id=u.id,
                token_hash=hashlib.sha256(raw.encode()).hexdigest(),
                expires_at="2099-01-01T00:00:00+00:00",
                created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            )
        )
        db.commit()

    assert anon().post("/api/auth/reset-password", json={"token": raw, "new_password": "FinalReset99"}).status_code == 200
    assert anon().post("/api/auth/reset-password", json={"token": raw, "new_password": "SecondTry99"}).status_code == 400
    assert anon().post("/api/auth/login", json={"email": "org@test.uz", "password": "FinalReset99"}).status_code == 200
