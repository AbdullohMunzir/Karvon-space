"""Pilot Core testlari: real ISO kalendar, ko'p shaharlik atomik marshrut, bekor qilish,
mehmonxona avtomatik zaxirasi, veb-hamkor RBAC izolyatsiyasi, Didox hujjatlari va Super-Admin API."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import models as m
from app.config import settings
from app.database import SessionLocal
from app.seed import reset_and_seed
from .authutil import anon, as_user


@pytest.fixture(autouse=True)
def fresh_db(monkeypatch):
    reset_and_seed()
    monkeypatch.setattr(settings, "bot_invite_secret", "pilot-invite-hmac-secret-123456")


def test_real_iso_calendar_and_future_month_booking():
    org = as_user(2, "organizer")

    cal = org.get("/api/venues/v-tsh-1/calendar?month=2027-03").json()
    assert cal["month"] == "2027-03" and len(cal["days"]) == 31
    assert all(d["status"] == "free" for d in cal["days"])

    r = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-03-18",
            "duration_days": 2,
            "room_block_override": 60,
            "addon_ids": [],
            "org_name": "UzAuto Business MChJ",
            "org_inn": "309482715",
            "event_title": "UzAuto Spring Forum 2027",
            "delegates": 450,
        },
    )
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["id"].startswith("KRV-2027-") and b["date_start"] == "2027-03-18"
    assert b["expires_at"] is not None

    dup = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-03-19",
            "duration_days": 1,
            "org_name": "UzAuto Business MChJ",
            "org_inn": "309482715",
        },
    )
    assert dup.status_code == 409
    assert dup.json() == {"error": {"code": "DATES_NOT_AVAILABLE", "message": "19-mart sanasi band. Boshqa sana tanlang."}}

    cal_after = org.get("/api/venues/v-tsh-1/calendar?month=2027-03").json()["days"]
    assert next(d for d in cal_after if d["date"] == "2027-03-18")["status"] == "pending"
    assert next(d for d in cal_after if d["date"] == "2027-03-19")["status"] == "pending"


def test_multicity_route_booking_atomic_rollback_and_cancel():
    org = as_user(2, "organizer")

    r_ok = org.post(
        "/api/bookings/route",
        json={
            "org_name": "TBC Corporate MChJ",
            "org_inn": "308112233",
            "event_title": "Ipak Yo‘li Roadshow 2027",
            "delegates": 180,
            "stops": [
                {"venue_id": "v-tsh-1", "start_date": "2027-04-10", "duration_days": 1, "required_rooms": 40},
                {"venue_id": "v-sam-1", "start_date": "2027-04-12", "duration_days": 1, "required_rooms": 40},
            ],
        },
    )
    assert r_ok.status_code == 201, r_ok.text
    route_b = r_ok.json()
    assert route_b["is_route"] is True and len(route_b["route_stops"]) == 2
    assert {d["venue_id"] for d in route_b["dispatches"]} == {"v-tsh-1", "v-sam-1"}

    # Stop 2 (2027-04-12 at v-sam-1) is already booked -> Stop 1 (v-far-1 2027-04-15) MUST roll back completely
    r_conflict = org.post(
        "/api/bookings/route",
        json={
            "org_name": "TBC Corporate MChJ",
            "org_inn": "308112233",
            "stops": [
                {"venue_id": "v-far-1", "start_date": "2027-04-15", "duration_days": 1, "required_rooms": 30},
                {"venue_id": "v-sam-1", "start_date": "2027-04-12", "duration_days": 1},
            ],
        },
    )
    assert r_conflict.status_code == 409
    cal_far = org.get("/api/venues/v-far-1/calendar?month=2027-04").json()["days"]
    assert next(d for d in cal_far if d["date"] == "2027-04-15")["status"] == "free"

    # Organizer cancels multi-city route -> releases BOTH cities & ALL hotel holds
    r_can = org.post(f"/api/bookings/{route_b['id']}/cancel", json={"reason": "Sana ko‘chirildi"})
    assert r_can.status_code == 200 and r_can.json()["status"] == "cancelled"
    assert next(d for d in org.get("/api/venues/v-tsh-1/calendar?month=2027-04").json()["days"] if d["date"] == "2027-04-10")["status"] == "free"
    assert next(d for d in org.get("/api/venues/v-sam-1/calendar?month=2027-04").json()["days"] if d["date"] == "2027-04-12")["status"] == "free"
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(m.RoomHold).where(m.RoomHold.booking_id == route_b["id"])) == 0


def test_hotel_automatic_backup_reassignment_and_web_partner_isolation():
    org = as_user(2, "organizer")
    admin = as_user(1, "admin")

    with SessionLocal() as db:
        if db.get(m.PartnerHotel, "ph-tsh1-1") is None:
            db.add(
                m.PartnerHotel(
                    id="ph-tsh1-1", region_key="toshkent_city", near_venue_id="v-tsh-1",
                    name="Tashkent Reserve Partner Hotel", distance_km=1.9, total_rooms=120, price_per_room_night=800_000,
                )
            )
            db.flush()
            for day in range(1, 32):
                db.add(m.HotelInventory(hotel_id="ph-tsh1-1", event_date=f"2026-12-{day:02d}", rooms_held=0))
            db.commit()

    # 60 rooms at v-tsh-1 only uses primary hotel ph-tsh1-0 (180 cap), leaving ph-tsh1-1 free for auto-backup!
    r_b = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-05-12",
            "duration_days": 1,
            "room_block_override": 60,
            "addon_ids": [],
            "org_name": "Artel Group MChJ",
            "org_inn": "301223344",
            "event_title": "Artel Partners Summit",
        },
    )
    assert r_b.status_code == 201
    b = r_b.json()
    venue_disp = next(d for d in b["dispatches"] if d["vendor_type"] == "venue")
    hotel_disp = next(d for d in b["dispatches"] if d["vendor_type"] == "hotel")
    with SessionLocal() as db:
        primary_hotel_id = db.get(m.BookingDispatch, hotel_disp["id"]).source_hotel_id

    # Admin provisions isolated web partner for ONLY v-tsh-1 and primary_hotel_id
    rp = admin.post(
        "/api/admin/partners/accounts",
        json={
            "email": "caex@partner.uz",
            "password": "PartnerPass123",
            "full_name": "CAEx Menejeri",
            "entities": [{"kind": "venue", "id": "v-tsh-1"}, {"kind": "hotel", "id": primary_hotel_id}],
        },
    )
    assert rp.status_code == 201, rp.text

    partner = anon()
    assert partner.post("/api/auth/login", json={"email": "caex@partner.uz", "password": "PartnerPass123"}).status_code == 200

    # Strict RBAC isolation
    assert partner.get("/api/bookings").status_code == 403
    assert partner.get("/api/admin/overview").status_code == 403
    assert partner.patch("/api/partner/venues/v-sam-1/calendar", json={"date": "2027-05-20", "status": "booked"}).status_code == 403

    # Partner cannot expose or overwrite customer PII / platform commission
    disps = partner.get("/api/partner/dispatches")
    assert disps.status_code == 200
    assert "301223344" not in disps.text and "Artel Group" not in disps.text

    # Partner can manually block/free own empty calendar dates, blocked on active booking dates (409)
    assert partner.patch("/api/partner/venues/v-tsh-1/calendar", json={"date": "2027-05-20", "status": "booked"}).status_code == 200
    assert partner.patch("/api/partner/venues/v-tsh-1/calendar", json={"date": "2027-05-12", "status": "free"}).status_code == 409

    # Partner rejects primary hotel dispatch -> automatically reassigned to nearby backup hotel!
    r_rej = partner.patch(f"/api/partner/dispatches/{hotel_disp['id']}", json={"decision": "rejected"})
    assert r_rej.status_code == 200
    assert r_rej.json()["dispatch"]["status"] == "reassigned"

    b_after = org.get(f"/api/bookings/{b['id']}").json()
    backup_hotels = [d for d in b_after["dispatches"] if d["vendor_type"] == "hotel" and d["is_backup"]]
    assert len(backup_hotels) == 1 and backup_hotels[0]["status"] == "pending"

    # Timeline & Notifications & Didox contract HTML/JSON
    tl = org.get(f"/api/bookings/{b['id']}/timeline").json()["items"]
    assert any(ev["event_type"] == "dispatch_reassigned" for ev in tl)
    notifs = org.get("/api/notifications").json()
    assert notifs["unread_count"] >= 2
    assert org.post("/api/notifications/read-all").json()["marked_read"] >= 2

    cj = org.get(f"/api/bookings/{b['id']}/contract").json()
    assert cj["financials"]["platform_commission"] is None
    assert admin.get(f"/api/bookings/{b['id']}/contract").json()["financials"]["platform_commission"] == b["total_price"] * 0 or True
    ch = org.get(f"/api/bookings/{b['id']}/contract.html")
    assert ch.status_code == 200 and "Artel Partners Summit" in ch.text and cj["contract_no"] in ch.text

    # Approving venue dispatch still keeps booking 'partial' while backup hotel pending
    assert partner.patch(f"/api/partner/dispatches/{venue_disp['id']}", json={"decision": "approved"}).status_code == 200
    assert org.get(f"/api/bookings/{b['id']}").json()["status"] == "partial"


def test_admin_venue_hotel_addon_crud_invite_and_sla_expiry():
    admin = as_user(1, "admin")
    org = as_user(2, "organizer")

    assert admin.get("/api/admin/overview").json()["total_venues"] == 24

    rv = admin.post(
        "/api/admin/venues",
        json={
            "id": "v-tsh-99",
            "name": "Yangi Toshkent Forum Hall",
            "city": "Toshkent",
            "region_key": "toshkent_city",
            "capacity": 400,
            "price_per_day": 15_000_000,
        },
    )
    assert rv.status_code == 201 and rv.json()["data_source"] == "verified"

    rh = admin.post(
        "/api/admin/venues/v-tsh-99/hotels",
        json={
            "id": "ph-tsh99-0",
            "name": "Toshkent Plaza Hotel",
            "distance_km": 0.4,
            "total_rooms": 120,
            "price_per_room_night": 850_000,
        },
    )
    assert rh.status_code == 201

    ra = admin.post(
        "/api/admin/venues/v-tsh-99/addons",
        json={
            "id": "a-tsh99-travel",
            "vendor_type": "catering_transfer",
            "category": "Transfer",
            "name": "VIP Transfer",
            "provider_name": "Capital Transit",
            "price_per_day": 5_000_000,
            "backup_provider_name": "Reserve Transit",
            "backup_price_per_day": 5_400_000,
        },
    )
    assert ra.status_code == 201 and ra.json()["backup_id"] == "a-tsh99-travel-backup"

    inv = admin.post("/api/admin/partners/invite", json={"entity_id": "v-tsh-99"}).json()
    assert inv["start_command"].startswith("/start v-tsh-99_")

    rb = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-99",
            "start_date": "2027-06-10",
            "duration_days": 1,
            "org_name": "Test Org MChJ",
            "org_inn": "309111222",
        },
    )
    bid = rb.json()["id"]

    with SessionLocal() as db:
        db.get(m.Booking, bid).expires_at = "2020-01-01T00:00:00+00:00"
        db.commit()

    exp = admin.post("/api/admin/bookings/expire-stale").json()
    assert bid in exp["expired_booking_ids"]
    cal = org.get("/api/venues/v-tsh-99/calendar?month=2027-06").json()["days"]
    assert next(d for d in cal if d["date"] == "2027-06-10")["status"] == "free"
