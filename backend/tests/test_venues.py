"""2-qadam testlari. PostgreSQL ishlab turishi kerak: pytest -q"""
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.seed import DATA_FILE, reset_and_seed

DATA = json.loads(Path(DATA_FILE).read_text(encoding="utf-8"))
VENUES = {v["id"]: v for v in DATA["venues"]}
INITIAL_BUSY: dict[str, set[int]] = {}
for _b in DATA["initialBookings"]:
    INITIAL_BUSY.setdefault(_b["venueId"], set()).update(range(_b["day"] - _b["setupDays"], _b["day"] + _b["durationDays"]))


def proto_next_free(v, from_day=10):
    """Boshlang'ich real bronlardan keyingi birinchi bo'sh kun."""
    taken = set(v["bookedDays"]) | set(v["pendingDays"]) | INITIAL_BUSY.get(v["id"], set())
    for d in list(range(from_day, 32)) + list(range(1, from_day)):
        if d not in taken:
            return d
    return None


@pytest.fixture(scope="module")
def client():
    reset_and_seed()
    return TestClient(app)


def test_list_all_and_totals(client):
    r = client.get("/api/venues").json()
    assert (r["total_regions"], r["total_venues"], r["total_rooms"]) == (3, 24, 4725)
    assert len(r["items"]) == 24


def test_next_free_day_matches_prototype(client):
    for it in client.get("/api/venues").json()["items"]:
        assert it["next_free_day"] == proto_next_free(VENUES[it["id"]]), it["id"]


def test_region_filter(client):
    items = client.get("/api/venues", params={"region": "fargona"}).json()["items"]
    assert len(items) == 8 and items[0]["id"] == "v-far-1"
    assert items[0]["city_pool_rooms"] == 1360


def test_min_cap_filter(client):
    got = {i["id"] for i in client.get("/api/venues", params={"min_cap": 700}).json()["items"]}
    assert got == {k for k, v in VENUES.items() if v["capacity"] >= 700}


def test_day_filter_excludes_booked_and_pending(client):
    for day in (12, 13, 18):
        got = {i["id"] for i in client.get("/api/venues", params={"day": day}).json()["items"]}
        want = {
            k for k, v in VENUES.items()
            if day not in v["bookedDays"] and day not in v["pendingDays"] and day not in INITIAL_BUSY.get(k, set())
        }
        assert got == want, day


def test_format_filter(client):
    fmt = "Korporativ Sayohat & Retret"
    got = {i["id"] for i in client.get("/api/venues", params={"format": fmt}).json()["items"]}
    assert got == {k for k, v in VENUES.items() if fmt in v["formats"]} and got


def test_search_is_case_insensitive_and_escapes_wildcards(client):
    ids = {i["id"] for i in client.get("/api/venues", params={"q": "SAMARQAND"}).json()["items"]}
    assert "v-sam-1" in ids
    assert client.get("/api/venues", params={"q": "%"}).json()["items"] == []


def test_invalid_day_uses_uniform_error_format(client):
    r = client.get("/api/venues", params={"day": 32})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert r.json()["error"]["message"]


def test_detail_far1(client):
    r = client.get("/api/venues/v-far-1")
    assert r.status_code == 200
    d = r.json()
    assert d["booked_days"] == [] and d["pending_days"] == []
    assert d["featured"] is True
    assert [h["total_rooms"] for h in d["partner_hotels"]] == [220, 220, 180, 140, 160, 120, 130, 190]
    assert [h["distance_km"] for h in d["partner_hotels"]] == [0.0, 1.4, 1.8, 2.2, 2.6, 3.0, 3.5, 3.9]
    assert len(d["addons"]) == 2  # 1 ta keytering + 1 ta transport; zaxira xizmatlar chiqmaydi
    assert d["price_per_day"] == 18_500_000 and d["data_source"] == "demo"


def test_multi_month_calendar_returns_open_future_month(client):
    cal = client.get("/api/venues/v-far-1/calendar", params={"month": "2027-02"}).json()
    assert cal["month"] == "2027-02" and len(cal["days"]) == 28
    assert all(day["status"] == "free" for day in cal["days"])


def test_detail_sam1_pending_day(client):
    assert client.get("/api/venues/v-sam-1").json()["pending_days"] == [12]


def test_detail_not_found(client):
    r = client.get("/api/venues/v-yoq-9")
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "VENUE_NOT_FOUND", "message": "Maydon topilmadi. Katalogdan boshqa maydonni tanlang."}}


def test_no_backup_or_secret_fields_leak(client):
    body = client.get("/api/venues/v-far-1").text
    assert "Zaxira" not in body and "telegram_chat_id" not in body and "is_backup" not in body


def test_regions_for_map(client):
    d = client.get("/api/regions").json()
    assert d["view_box"] == "0 0 760 440" and len(d["items"]) == 14
    far = next(r for r in d["items"] if r["key"] == "fargona")
    assert far["name"] == "Farg‘ona" and far["polygon_svg"].startswith("M ") and far["map_x"] == 625 and far["map_y"] == 265
    assert {"lx", "ly", "px", "py", "hc"} <= set(far["label"]) and far["label"]["hc"] == "uz-fa"
    assert all(r["polygon_svg"] for r in d["items"])
