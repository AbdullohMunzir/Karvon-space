"""5-qadam testlari (Korporativ marshrut)."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app import models as m
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from app.services.pricing import vat
from app.services.route_opt import haversine_road_km, travel_hours
from .botfakes import add_split_hotels_and_backups


@pytest.fixture()
def client():
    reset_and_seed()
    return TestClient(app)


SILK = {"regions": ["toshkent_city", "samarqand", "fargona"], "min_cap": 400, "delegates": 120, "start_day": 10}


def route(client, **kw):
    return client.post("/api/routes/optimize", json={**SILK, **kw})


def test_silk_road_matches_prototype_screenshot(client):
    r = route(client).json()
    assert [s["region_key"] for s in r["stops"]] == ["toshkent_city", "fargona", "samarqand"]
    assert [s["leg_km"] for s in r["stops"]] == [0, 277, 494] and r["total_km"] == 771
    assert [s["day"] for s in r["stops"]] == [10, 12, 14]
    assert r["delegate_nights"] == 360 and (r["start_day"], r["end_day"]) == (10, 14)
    assert r["all_stops_available"] is True


def test_travel_hours_follow_document_rule(client):
    assert [s["travel_hours"] for s in route(client).json()["stops"]] == [0.0, 3.6, 6.3]
    assert travel_hours(0) == 0.0 and travel_hours(50) == 1.2  # minimum 1.2 soat


def test_distance_is_marked_as_estimate(client):
    r = route(client).json()
    assert r["is_estimate"] is True and "taxminiy" in r["distance_note"] and "taxminiy" in r["tax_note"]


def test_input_order_does_not_change_route_and_duplicates_dropped(client):
    a = [s["region_key"] for s in route(client, regions=["samarqand", "fargona", "toshkent_city", "samarqand"]).json()["stops"]]
    assert a == ["toshkent_city", "fargona", "samarqand"]


def test_start_city_is_in_city_trip(client):
    r = route(client, regions=["toshkent_city"], delegates=50).json()
    assert r["total_km"] == 0 and r["stops"][0]["leg_km"] == 0 and r["stops"][0]["travel_hours"] == 0


def test_haversine_reference():
    assert haversine_road_km(41.31, 69.28, 39.65, 66.96) == 318


def test_single_city_expo_forum_cost_breakdown(client):
    r = route(client, regions=["fargona"], event_format="Ko‘rgazma & Ekspo", min_cap=0, delegates=300, start_day=16,
              duration_days=2, rooms_needed=180, std_booths_3x3=20).json()
    s = r["stops"][0]
    assert (s["day"], s["end_day"], s["setup_days"], s["duration_days"]) == (16, 17, 1, 2)
    assert s["hall_cost"] == 37_000_000
    assert s["room_block"]["total_room_block_cost"] == 162_000_000 and s["room_block"]["availability_checked"] is True
    assert s["expo"]["expo_cost"] == 18_250_000 and s["expo"]["is_valid"] is True
    assert s["services_cost"] == 7_900_000 * 2           # zaxira (8.2 mln) hisobga kirmaydi
    assert r["subtotal"] == 233_050_000 and r["vat_amount"] == 27_966_000 and r["total_with_vat"] == 261_016_000
    # room-block endpointi bilan bir xil natija
    q = client.post("/api/quote/room-block", json={"venue_id": "v-far-1", "required_rooms": 180, "nights": 2, "start_day": 16}).json()
    assert q == s["room_block"]


def test_skips_booked_days_including_setup(client):
    with SessionLocal() as db:
        db.execute(
            update(m.VenueCalendar)
            .where(m.VenueCalendar.venue_id == "v-far-1", m.VenueCalendar.event_date.in_(["2026-12-13", "2026-12-14"]))
            .values(status="booked")
        )
        db.commit()
    # v-far-1 band: 13, 14. 13-dan boshlab 1 kunlik tadbir -> 15
    assert route(client, regions=["fargona"], min_cap=0, start_day=13).json()["stops"][0]["day"] == 15
    # montaj bilan 14 -> 13..14 band, 15 (14 montaj) band -> 16
    r = route(client, regions=["fargona"], min_cap=0, start_day=14, event_format="Ko‘rgazma & Ekspo", std_booths_3x3=5).json()
    assert r["stops"][0]["day"] == 16 and r["stops"][0]["setup_days"] == 1


def test_no_free_window_is_reported_honestly_not_faked(client):
    r = route(client, regions=["fargona"], min_cap=0, start_day=31, duration_days=2).json()
    s = r["stops"][0]
    assert s["day"] is None and s["is_available"] is False and r["all_stops_available"] is False
    assert r["start_day"] is None and any("bo‘sh oraliq" in w for w in s["warnings"])


def test_preferred_venue_and_capacity_warning(client):
    with SessionLocal() as db:
        db.add(m.Venue(
            id="v-tsh-2", name="Hilton Test zal", city="Toshkent", region_key="toshkent_city",
            address="Test", arch_type="hotel", arch_label="Hotel Ballroom", capacity=900,
            expo_sqm=2200, max_kw=450, base_rooms=0, price_per_day=32_000_000,
            formats_json='["Konferensiya & Forum"]', specs_json="[]", palette_json="[]", featured=0,
        ))
        db.flush()
        for day in range(1, 32):
            db.add(m.VenueCalendar(venue_id="v-tsh-2", event_date=f"2026-12-{day:02d}", status="free"))
        db.commit()
    assert route(client, regions=["toshkent_city"], min_cap=0).json()["stops"][0]["venue_id"] == "v-tsh-1"
    assert route(client, regions=["toshkent_city"], min_cap=0, preferred_venue_id="v-tsh-2").json()["stops"][0]["venue_id"] == "v-tsh-2"
    w = route(client, regions=["toshkent_city"], min_cap=5000).json()["stops"][0]["warnings"]
    assert any("sig‘imi" in x for x in w)


def test_room_inventory_affects_route(client):
    add_split_hotels_and_backups(include_backups=False)
    with SessionLocal() as db:
        db.execute(update(m.HotelInventory).where(m.HotelInventory.hotel_id == "ph-far-1",
                   m.HotelInventory.event_date == "2026-12-16").values(rooms_held=45))
        db.commit()
    s = route(client, regions=["fargona"], min_cap=0, start_day=16, rooms_needed=180).json()["stops"][0]
    assert [a["hotel_id"] for a in s["room_block"]["allocations"]] == ["ph-far-0", "ph-far-2"]
    assert s["room_block"]["shortage"] == 10 and any("10 ta xona" in w for w in s["warnings"])


def test_expo_over_limit_is_warned(client):
    s = route(client, regions=["fargona"], min_cap=0, std_booths_3x3=200).json()["stops"][0]
    assert s["expo"]["is_valid"] is False and any("limiti" in w for w in s["warnings"])


def test_vat_rounds_half_up_integers():
    assert (vat(5), vat(4), vat(125), vat(0)) == (1, 0, 15, 0)


@pytest.mark.parametrize("body", [
    {**SILK, "regions": []},
    {**SILK, "regions": ["yoq_hudud"]},
    {**SILK, "regions": ["navoiy"]},
    {**SILK, "event_format": "Boshqa"},
    {**SILK, "delegates": 0},
    {"regions": ["fargona"]},
])
def test_validation(client, body):
    r = client.post("/api/routes/optimize", json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"
