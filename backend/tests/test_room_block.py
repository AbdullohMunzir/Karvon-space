"""3-qadam testlari (Split Room Block)."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app import models as m
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from .botfakes import add_split_hotels_and_backups


@pytest.fixture()
def client():
    reset_and_seed()  # har testdan oldin toza baza
    return TestClient(app)


def post(client, **kw):
    body = {"venue_id": "v-far-1", "required_rooms": 180, "nights": 2, **kw}
    return client.post("/api/quote/room-block", json=body)


def test_reference_case_110_45_25(client):
    add_split_hotels_and_backups(include_backups=False)
    r = post(client).json()
    assert [(a["hotel_id"], a["rooms"]) for a in r["allocations"]] == [("ph-far-0", 110), ("ph-far-1", 45), ("ph-far-2", 25)]
    assert [a["subtotal"] for a in r["allocations"]] == [99_000_000, 36_000_000, 19_000_000]
    assert r["total_room_block_cost"] == 154_000_000
    assert (r["covered_rooms"], r["shortage"], r["is_split"], r["warning"]) == (180, 0, True, None)
    assert r["availability_checked"] is False and r["availability_note"]


def test_no_split_when_primary_is_enough(client):
    r = post(client, required_rooms=90).json()
    assert r["is_split"] is False and [a["rooms"] for a in r["allocations"]] == [90]


def test_caex_300_rooms_covered_by_single_hotel(client):
    r = post(client, venue_id="v-tsh-1", required_rooms=240).json()
    assert [(a["hotel_id"], a["rooms"]) for a in r["allocations"]] == [("ph-tsh1-0", 240)]
    assert r["is_split"] is False


def test_shortage_returns_warning(client):
    r = post(client, required_rooms=1500).json()
    assert (r["covered_rooms"], r["shortage"]) == (1360, 140)
    assert "140" in r["warning"]


def test_inventory_for_dates_changes_allocation(client):
    add_split_hotels_and_backups(include_backups=False)
    with SessionLocal() as db:  # ph-far-1 da 17-dekabrda 20 xona boshqa bronda
        db.execute(update(m.HotelInventory).where(m.HotelInventory.hotel_id == "ph-far-1",
                   m.HotelInventory.event_date == "2026-12-17").values(rooms_held=20))
        db.commit()
    r = post(client, start_day=16).json()
    assert r["availability_checked"] is True
    assert [(a["hotel_id"], a["rooms"]) for a in r["allocations"]] == [("ph-far-0", 110), ("ph-far-1", 25), ("ph-far-2", 45)]
    assert r["covered_rooms"] == 180 and r["shortage"] == 0
    # boshqa sanada (20-dek) o'zgarish yo'q
    assert [a["rooms"] for a in post(client, start_day=20).json()["allocations"]] == [110, 45, 25]


def test_fully_held_hotel_is_skipped(client):
    add_split_hotels_and_backups(include_backups=False)
    with SessionLocal() as db:
        db.execute(update(m.HotelInventory).where(m.HotelInventory.hotel_id == "ph-far-0").values(rooms_held=110))
        db.commit()
    r = post(client, required_rooms=100, start_day=10).json()
    assert [(a["hotel_id"], a["rooms"]) for a in r["allocations"]] == [("ph-far-1", 45), ("ph-far-2", 55)]


def test_primary_hotel_matches_venue_base_rooms_for_all_venues(client):
    with SessionLocal() as db:
        for v in db.scalars(select(m.Venue).where(m.Venue.featured == 1)):
            first = db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.near_venue_id == v.id)
                               .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)).first()
            assert first is not None and first.total_rooms == v.base_rooms, v.id


def test_amounts_are_integers_and_server_computed(client):
    r = post(client).json()
    assert all(isinstance(a["subtotal"], int) for a in r["allocations"]) and isinstance(r["total_room_block_cost"], int)
    # mijoz yuborgan narx e'tiborga olinmaydi
    r2 = client.post("/api/quote/room-block", json={"venue_id": "v-far-1", "required_rooms": 180, "nights": 2,
                     "price_per_room_night": 1, "total_room_block_cost": 1}).json()
    assert r2["total_room_block_cost"] == 162_000_000


@pytest.mark.parametrize("body", [
    {"venue_id": "v-far-1", "required_rooms": 0, "nights": 2},
    {"venue_id": "v-far-1", "required_rooms": 10, "nights": 0},
    {"venue_id": "v-far-1", "required_rooms": 10_000, "nights": 1},
    {"venue_id": "v-far-1", "required_rooms": 10, "nights": 1, "start_day": 32},
    {"required_rooms": 10, "nights": 1},
])
def test_validation_errors(client, body):
    r = client.post("/api/quote/room-block", json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_unknown_venue_404(client):
    r = post(client, venue_id="v-yoq-9")
    assert r.status_code == 404 and r.json()["error"]["code"] == "VENUE_NOT_FOUND"


def test_nights_past_month_end_rejected(client):
    r = post(client, start_day=31, nights=2)
    assert r.status_code == 422 and "dekabr" in r.json()["error"]["message"]
