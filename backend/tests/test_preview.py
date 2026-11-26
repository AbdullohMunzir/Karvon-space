"""Smeta ko'rish (preview): bron bilan bir xil narx, hech narsa band qilmaydi, to'siqlarni ro'yxat qiladi."""
import pytest
from sqlalchemy import func, select

from app import events, models as m
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from .authutil import anon, as_user
from .botfakes import DEMO, add_split_hotels_and_backups

DRAFT = {k: v for k, v in DEMO.items() if k not in ("org_name", "org_inn")}


@pytest.fixture()
def admin():
    from fastapi.testclient import TestClient
    reset_and_seed()
    return TestClient(app)


def counts():
    with SessionLocal() as db:
        return (db.scalar(select(func.count()).select_from(m.Booking)), db.scalar(select(func.count()).select_from(m.RoomHold)),
                db.scalar(select(func.count()).select_from(m.VenueCalendar).where(m.VenueCalendar.status != "free")),
                db.scalar(select(func.sum(m.HotelInventory.rooms_held))))


def test_preview_matches_the_real_booking_exactly(admin):
    p = admin.post("/api/bookings/preview", json=DRAFT).json()
    assert (p["subtotal"], p["vat_amount"], p["total_price"]) == (227_850_000, 27_342_000, 255_192_000)
    assert p["breakdown"] == {"hall_cost": 37_000_000, "addons_cost": 6_800_000, "room_block_cost": 162_000_000, "expo_cost": 22_050_000}
    assert p["can_submit"] is True and p["blockers"] == [] and "taxminiy" in p["tax_note"]
    assert sum(x["amount"] for x in p["lines"]) == p["subtotal"]
    assert [x["vendor_type"] for x in p["lines"]] == ["venue", "hotel", "expo_av", "transport"]
    assert p["date_start"] == "2026-12-16" and p["setup_days"] == 1 and p["venue_name"].startswith("Farg")
    b = admin.post("/api/bookings", json=DEMO).json()                 # xuddi shu tanlov bilan haqiqiy bron
    assert (b["subtotal"], b["vat_amount"], b["total_price"]) == (p["subtotal"], p["vat_amount"], p["total_price"])
    assert [d["amount"] for d in b["dispatches"]] == [x["amount"] for x in p["lines"]]
    assert [d["vendor_name"] for d in b["dispatches"]] == [x["vendor_name"] for x in p["lines"]]


def test_preview_reserves_nothing_publishes_nothing_and_burns_no_booking_number(admin):
    before, got = counts(), []
    events.subscribe(got.append)
    try:
        for _ in range(3):
            assert admin.post("/api/bookings/preview", json=DRAFT).status_code == 200
    finally:
        events.unsubscribe(got.append)
    assert counts() == before and got == []
    assert admin.post("/api/bookings", json=DEMO).json()["id"] == "KRV-2026-842"       # raqam sarflanmagan


def test_preview_reports_blockers_instead_of_failing(admin):
    admin.post("/api/bookings", json=DEMO)
    full_1200 = admin.post("/api/bookings/preview", json={**DRAFT, "start_day": 24, "room_block_override": 1200}).json()["subtotal"]
    r = admin.post("/api/bookings/preview", json={**DRAFT, "room_block_override": 1200})   # xuddi shu sanalar + 1200 xona
    d = r.json()
    assert r.status_code == 200 and d["can_submit"] is False and d["blockers"][0] == "15-dekabr sanasi band. Boshqa sana tanlang."
    # shu sanalarda mehmonxona xonalari ham band (birinchi bron 180 xonani ushlab turibdi: 1360-180=1180 -> 20 yetishmaydi)
    assert any("ta xona yetishmaydi" in b for b in d["blockers"]) and d["room_block"]["shortage"] == 20
    assert 0 < d["subtotal"] < full_1200                                                  # narx baribir ko'rsatiladi (mavjud xonalar bo'yicha)
    rooms = admin.post("/api/bookings/preview", json={**DRAFT, "start_day": 24, "room_block_override": 1420, "expo_config": None}).json()
    assert rooms["can_submit"] is False and any("ta xona yetishmaydi" in b for b in rooms["blockers"]) and rooms["room_block"]["shortage"] == 60
    expo = admin.post("/api/bookings/preview", json={**DRAFT, "start_day": 24, "room_block_override": None,
                                                     "expo_config": {"std_booths_3x3": 200, "vip_booths_6x3": 0, "setup_days": 1}}).json()
    assert expo["can_submit"] is False and any("limiti oshdi" in b for b in expo["blockers"]) and expo["expo"]["is_valid"] is False


def test_preview_input_errors_are_still_errors(admin):
    assert admin.post("/api/bookings/preview", json={**DRAFT, "venue_id": "v-yoq"}).status_code == 404
    assert admin.post("/api/bookings/preview", json={**DRAFT, "addon_ids": ["a-yoq"]}).json()["error"]["code"] == "VALIDATION_ERROR"
    assert admin.post("/api/bookings/preview", json={**DRAFT, "start_day": 31, "duration_days": 2}).status_code == 422
    assert admin.post("/api/bookings/preview", json={**DRAFT, "start_day": 0}).status_code == 422


def test_preview_ignores_client_prices_and_hides_double_counted_addons(admin):
    add_split_hotels_and_backups()
    p = admin.post("/api/bookings/preview", json={**DRAFT, "subtotal": 1, "price_per_day": 1, "total_price": 1,
                                                  "addon_ids": ["a-far-rooms", "a-far-expo", "a-far-travel"]}).json()
    assert p["subtotal"] == 219_850_000 and sorted(p["skipped_addon_ids"]) == ["a-far-expo", "a-far-rooms"]


def test_preview_requires_login_and_never_shows_commission():
    reset_and_seed()
    assert anon().post("/api/bookings/preview", json=DRAFT).status_code == 401
    r = as_user(2).post("/api/bookings/preview", json=DRAFT)
    assert r.status_code == 200 and "commission" not in r.text


def test_commission_visible_to_admin_only():
    reset_and_seed()
    org, admin = as_user(2), as_user(1, "admin")
    created = org.post("/api/bookings", json=DEMO).json()
    assert created["platform_commission"] is None and "dispatches" in created
    bid = created["id"]
    assert org.get(f"/api/bookings/{bid}").json()["platform_commission"] is None
    assert org.get("/api/bookings").json()["items"][0]["platform_commission"] is None
    assert admin.get(f"/api/bookings/{bid}").json()["platform_commission"] == 0
    assert admin.get("/api/bookings").json()["items"][0]["platform_commission"] == 0
