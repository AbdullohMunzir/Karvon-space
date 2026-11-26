"""6-qadam testlari (tranzaksiyali bron)."""
import re
import threading

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from app import models as m
from app.database import SessionLocal
from app.errors import AppError
from app.main import app
from app.schemas import BookingCreate
from app.seed import reset_and_seed
from app.services import booking_svc
from .botfakes import add_split_hotels_and_backups


@pytest.fixture()
def client():
    reset_and_seed()
    return TestClient(app)


DEMO = {
    "venue_id": "v-far-1", "org_name": "Silk Road Consulting Group MChJ", "org_inn": "309482715",
    "start_day": 16, "duration_days": 2, "addon_ids": ["a-far-travel"], "room_block_override": 180,
    "expo_config": {"std_booths_3x3": 20, "vip_booths_6x3": 4, "setup_days": 1},
}


def book(client, **kw):
    return client.post("/api/bookings", json={**DEMO, **kw})


def cal(venue="v-far-1"):
    with SessionLocal() as db:
        return {int(c.event_date[-2:]): (c.status, c.booking_id)
                for c in db.scalars(select(m.VenueCalendar).where(m.VenueCalendar.venue_id == venue))}


def count(model):
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(model))


def held(hotel, day):
    with SessionLocal() as db:
        return db.scalar(select(m.HotelInventory.rooms_held).where(
            m.HotelInventory.hotel_id == hotel, m.HotelInventory.event_date == f"2026-12-{day:02d}"))


def test_demo_booking_end_to_end(client):
    r = book(client)
    assert r.status_code == 201
    b = r.json()
    assert b["id"] == "KRV-2026-842" and b["status"] == "pending" and b["date_start"] == "2026-12-16"
    assert b["breakdown"] == {"hall_cost": 37_000_000, "addons_cost": 6_800_000, "room_block_cost": 162_000_000, "expo_cost": 22_050_000}
    assert b["subtotal"] == 227_850_000 and b["vat_amount"] == 27_342_000 and b["total_price"] == 255_192_000
    assert b["platform_commission"] == 0 and b["setup_days"] == 1
    assert re.fullmatch(r"sha256:[0-9a-f]{64}", b["contract_hash"])
    assert "imzolanmagan" in b["contract_note"] and "taxminiy" in b["tax_note"]
    # har bir so'm bitta hamkorga tegishli
    assert sum(d["amount"] for d in b["dispatches"]) == b["subtotal"]
    assert [d["vendor_type"] for d in b["dispatches"]] == ["venue", "hotel", "expo_av", "transport"]
    assert all(d["status"] == "pending" for d in b["dispatches"])
    # kalendar: montaj kuni (15) + 16, 17 pending, boshqalar o'zgarmagan
    c = cal()
    assert [c[d] for d in (15, 16, 17)] == [("pending", b["id"])] * 3 and c[18] == ("free", None)
    # xonalar ushlab turilgan
    assert (held("ph-far-0", 16), held("ph-far-0", 17), held("ph-far-0", 18)) == (180, 180, 0)
    assert count(m.RoomHold) == 2


def test_second_booking_on_same_dates_gets_409_and_leaves_no_trace(client):
    book(client)
    before = (count(m.Booking), count(m.BookingDispatch), count(m.RoomHold), cal(), held("ph-far-0", 16))
    r = book(client, expo_config=None, room_block_override=None, addon_ids=[])
    assert r.status_code == 409
    assert r.json() == {"error": {"code": "DATES_NOT_AVAILABLE", "message": "16-dekabr sanasi band. Boshqa sana tanlang."}}
    assert before == (count(m.Booking), count(m.BookingDispatch), count(m.RoomHold), cal(), held("ph-far-0", 16))


def test_setup_day_conflicts_too(client):
    book(client)  # 15 (montaj), 16, 17
    r = book(client, start_day=14, duration_days=2, expo_config=None, room_block_override=None, addon_ids=[])
    assert r.status_code == 409 and "15-dekabr" in r.json()["error"]["message"]  # 15 montaj kuni band
    r = book(client, start_day=18, duration_days=1, expo_config={"std_booths_3x3": 1, "setup_days": 1}, room_block_override=None, addon_ids=[])
    assert r.status_code == 409 and "17-dekabr" in r.json()["error"]["message"]  # 18 ning montaj kuni = 17


def test_rooms_shortage_is_409_and_rolls_back(client):
    r = book(client, room_block_override=1500)
    assert r.status_code == 409 and r.json()["error"]["code"] == "ROOMS_NOT_AVAILABLE"
    assert count(m.Booking) == 2 and cal()[16] == ("free", None)


def test_stale_room_allocation_rolls_everything_back(client, monkeypatch):
    """Hisoblash va ushlab turish orasida boshqa bron xonani olib qo'ygan holat (poyga)."""
    add_split_hotels_and_backups(include_backups=False)
    with SessionLocal() as db:
        db.execute(update(m.HotelInventory).where(m.HotelInventory.hotel_id == "ph-far-1",
                   m.HotelInventory.event_date == "2026-12-16").values(rooms_held=40))
        db.commit()
    stale = dict(required_rooms=45, covered_rooms=45, is_split=False, shortage=0, nights=2, availability_checked=True,
                 warning=None, availability_note="", total_room_block_cost=36_000_000,
                 allocations=[dict(hotel_id="ph-far-1", hotel_name="Asia Fergana Partner Hotel", rooms=45, distance_km=1.4,
                                   price_per_room_night=400_000, subtotal=36_000_000)])
    monkeypatch.setattr(booking_svc.room_block, "compute", lambda *a, **k: stale)
    r = book(client, room_block_override=45, expo_config=None, addon_ids=[])
    assert r.status_code == 409 and r.json()["error"]["code"] == "ROOMS_NOT_AVAILABLE"
    assert count(m.Booking) == 2 and count(m.RoomHold) == 0
    assert cal()[16] == ("free", None) and held("ph-far-1", 16) == 40 and held("ph-far-1", 17) == 0


def test_parallel_requests_for_same_dates_only_one_wins(client):
    results, barrier = [], threading.Barrier(8)

    def worker():
        req = BookingCreate(**{**DEMO, "expo_config": None, "addon_ids": [], "room_block_override": None})
        with SessionLocal() as db:
            barrier.wait()
            try:
                results.append(("ok", booking_svc.create_booking(db, req)["id"]))
            except AppError as e:
                results.append((e.code, None))

    ts = [threading.Thread(target=worker) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert sorted(r[0] for r in results) == ["DATES_NOT_AVAILABLE"] * 7 + ["ok"]
    winner = next(r[1] for r in results if r[0] == "ok")
    assert cal()[16] == ("pending", winner) and cal()[17] == ("pending", winner) and count(m.Booking) == 3


def test_parallel_bookings_get_unique_ids(client):
    jobs = [
        (v, d)
        for v in ["v-tsh-1", "v-sam-1", "v-far-1"]
        for d in sorted(k for k, (st, _) in cal(v).items() if st == "free" and k >= 16)[:4:2]
    ]
    out, barrier = [], threading.Barrier(len(jobs))

    def worker(v, day):
        req = BookingCreate(venue_id=v, org_name="Test MChJ", org_inn="123456789", start_day=day, duration_days=1)
        with SessionLocal() as db:
            barrier.wait()
            out.append(booking_svc.create_booking(db, req)["id"])

    ts = [threading.Thread(target=worker, args=(v, d)) for v, d in jobs]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert len(out) == 6 and len(set(out)) == 6 and count(m.Booking) == 8


@pytest.mark.parametrize("inn", ["30948271", "3094827155", "30948271a", "٣٠٩٤٨٢٧١٥", " 309482715", ""])
def test_invalid_inn(client, inn):
    r = book(client, org_inn=inn)
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_INN" and count(m.Booking) == 2


@pytest.mark.parametrize("name", ["ab", "  a  ", ""])
def test_invalid_org_name(client, name):
    assert book(client, org_name=name).json()["error"]["code"] == "INVALID_ORG_NAME"


def test_expo_over_limit_is_422_without_side_effects(client):
    r = book(client, expo_config={"std_booths_3x3": 200, "vip_booths_6x3": 0, "setup_days": 1})
    assert r.status_code == 422 and r.json()["error"]["code"] == "EXPO_LIMIT_EXCEEDED"
    assert "m²" in r.json()["error"]["message"] and count(m.Booking) == 2 and cal()[16] == ("free", None)


@pytest.mark.parametrize("kw,code,status", [
    ({"venue_id": "v-yoq-9"}, "VENUE_NOT_FOUND", 404),
    ({"addon_ids": ["a-yoq"]}, "VALIDATION_ERROR", 422),
    ({"addon_ids": ["a-sam-travel"]}, "VALIDATION_ERROR", 422),          # boshqa maydon xizmati
    ({"addon_ids": ["a-far-travel-backup"]}, "VALIDATION_ERROR", 422),   # zaxira xizmat tanlanmaydi
    ({"start_day": 31, "duration_days": 2}, "VALIDATION_ERROR", 422),
    ({"start_day": 1, "expo_config": {"std_booths_3x3": 1, "setup_days": 1}}, "VALIDATION_ERROR", 422),
    ({"start_day": 0}, "VALIDATION_ERROR", 422),
    ({"duration_days": 0}, "VALIDATION_ERROR", 422),
])
def test_input_errors(client, kw, code, status):
    if kw == {"addon_ids": ["a-far-travel-backup"]}:
        add_split_hotels_and_backups()
    r = book(client, **kw)
    assert r.status_code == status and r.json()["error"]["code"] == code and count(m.Booking) == 2


def test_double_count_protection(client):
    add_split_hotels_and_backups()
    b = book(client, addon_ids=["a-far-rooms", "a-far-expo", "a-far-travel"]).json()
    assert sorted(b["skipped_addon_ids"]) == ["a-far-expo", "a-far-rooms"]
    assert b["breakdown"]["addons_cost"] == 6_800_000  # faqat transport
    # xona bloki/ekspo bo'lmasa, o'sha xizmatlar hisoblanadi
    reset_and_seed()
    add_split_hotels_and_backups()
    b2 = book(client, room_block_override=None, expo_config=None, addon_ids=["a-far-rooms", "a-far-expo"]).json()
    assert b2["skipped_addon_ids"] == [] and b2["breakdown"]["addons_cost"] == (19_500_000 + 12_000_000) * 2
    assert sorted(d["vendor_type"] for d in b2["dispatches"]) == ["expo_av", "hotel", "venue"]


def test_client_supplied_prices_are_ignored(client):
    b = book(client, subtotal=1, vat_amount=1, total_price=1, platform_commission=1, price_per_day=1).json()
    assert b["subtotal"] == 227_850_000 and b["total_price"] == 255_192_000


def test_catering_and_transport_create_separate_partner_dispatches(client):
    r = client.post(
        "/api/bookings",
        json={
            "venue_id": "v-far-1",
            "org_name": "Silk Road Consulting Group MChJ",
            "org_inn": "309482715",
            "start_date": "2027-05-10",
            "duration_days": 2,
            "time_slot": "09:00-18:00",
            "with_host": True,
            "addon_ids": ["a-far-catering", "a-far-travel"],
        },
    )
    assert r.status_code == 201
    b = r.json()
    by_type = {d["vendor_type"]: d for d in b["dispatches"]}
    assert set(by_type) == {"venue", "catering", "transport"}
    assert by_type["catering"]["vendor_name"] == "Vodiy Keytering Servis"
    assert by_type["catering"]["amount"] == 4_500_000 * 2
    assert "Host bilan" not in by_type["catering"]["payload_summary"]
    assert by_type["transport"]["vendor_name"] == "Fergana Trans Fleet"
    assert by_type["transport"]["amount"] == 3_400_000 * 2
    assert "Host bilan" in by_type["transport"]["payload_summary"]


def test_dispatches_leak_no_other_vendor_prices_or_totals(client):
    b = book(client).json()
    secrets = [str(b["total_price"]), str(b["subtotal"]), "komissiya"]
    if b["platform_commission"]:
        secrets.append(str(b["platform_commission"]))
    for d in b["dispatches"]:
        assert not any(s in d["payload_summary"] for s in secrets)
        others = [str(x["amount"]) for x in b["dispatches"] if x["id"] != d["id"]]
        assert not any(o in d["payload_summary"] for o in others)
    assert "telegram_chat_id" not in client.get("/api/bookings").text


def test_list_bookings_newest_first_with_seeded(client):
    book(client)
    ids = [b["id"] for b in client.get("/api/bookings").json()["items"]]
    assert ids == ["KRV-2026-842", "KRV-2026-841", "KRV-2026-830"]
    new = client.get("/api/bookings").json()["items"][0]
    assert len(new["dispatches"]) == 4 and all(isinstance(d["amount"], int) for d in new["dispatches"])


def test_conflict_does_not_consume_a_booking_number(client):
    assert book(client).json()["id"] == "KRV-2026-842"
    assert book(client).status_code == 409                      # raqam sarflanmaydi
    r = book(client, start_day=24, expo_config=None, room_block_override=None, addon_ids=[])
    assert r.json()["id"] == "KRV-2026-843"


def test_events_are_published_only_after_commit(client):
    from app import events
    got = []
    events.subscribe(got.append)
    try:
        assert book(client, start_day=24, expo_config=None, room_block_override=None, addon_ids=[]).status_code == 201
        assert [e["type"] for e in got] == ["booking_created", "calendar_updated"]
        assert got[1] == {"type": "calendar_updated", "venue_id": "v-far-1", "days": [24, 25], "status": "pending"}
        got.clear()
        assert book(client, start_day=24).status_code == 409  # muvaffaqiyatsiz bronda hodisa yo'q
        assert got == []
    finally:
        events.unsubscribe(got.append)


def test_time_slot_persists_into_preview_dispatches_and_contract(client):
    prev = client.post(
        "/api/bookings/preview",
        json={
            "venue_id": "v-far-1",
            "start_day": 24,
            "duration_days": 1,
            "time_slot": "09:00-13:00",
            "addon_ids": ["a-far-travel"],
        },
    )
    assert prev.status_code == 200
    pd = prev.json()
    assert pd["time_slot"] == "09:00–13:00"
    assert "09:00–13:00" in pd["lines"][0]["summary"]
    assert "09:00–13:00" in pd["lines"][1]["summary"]

    res = book(
        client,
        start_day=24,
        duration_days=1,
        expo_config=None,
        room_block_override=None,
        addon_ids=["a-far-travel"],
        time_slot="09:00-13:00",
    )
    assert res.status_code == 201
    b = res.json()
    assert b["time_slot"] == "09:00–13:00"
    assert "09:00–13:00" in b["dispatches"][0]["payload_summary"]
    assert "09:00–13:00" in b["dispatches"][1]["payload_summary"]

    html_res = client.get(f"/api/bookings/{b['id']}/contract.html")
    assert html_res.status_code == 200
    assert "09:00–13:00" in html_res.text

    bad = client.post("/api/bookings/preview", json={"venue_id": "v-far-1", "start_day": 24, "duration_days": 1, "time_slot": "18:00-09:00"})
    assert bad.status_code == 422


def test_with_host_and_future_month_booking(client):
    prev = client.post(
        "/api/bookings/preview",
        json={
            "venue_id": "v-far-1",
            "start_date": "2027-02-15",
            "duration_days": 2,
            "time_slot": "09:00-18:00",
            "with_host": True,
            "addon_ids": ["a-far-travel"],
        },
    )
    assert prev.status_code == 200
    pd = prev.json()
    assert pd["date_start"] == "2027-02-15" and pd["with_host"] is True
    assert "Host bilan" in pd["lines"][0]["summary"]
    assert "Host bilan" in pd["lines"][1]["summary"]

    created = client.post(
        "/api/bookings",
        json={
            "venue_id": "v-far-1",
            "org_name": "Silk Road Consulting Group MChJ",
            "org_inn": "309482715",
            "start_date": "2027-02-15",
            "duration_days": 2,
            "time_slot": "09:00-18:00",
            "with_host": True,
            "addon_ids": ["a-far-travel"],
        },
    )
    assert created.status_code == 201
    b = created.json()
    assert b["with_host"] is True and b["date_start"] == "2027-02-15"
    assert "Host bilan" in b["dispatches"][1]["payload_summary"]
    html_res = client.get(f"/api/bookings/{b['id']}/contract.html")
    assert "Host hamrohligi bilan" in html_res.text
    assert "0% (platforma daromadi" in html_res.text

    # Future month booking must not bleed into December booked/pending day numbers!
    v_far = client.get("/api/venues/v-far-1").json()
    assert 15 not in v_far["pending_days"] and 16 not in v_far["pending_days"]


def test_volunteers_and_polygraphy_quote_booking_and_dispatches(client):
    q = client.post(
        "/api/quote/extras",
        json={
            "venue_id": "v-far-1",
            "duration_days": 2,
            "expo_booths_count": 10,
            "volunteers_count": 8,
            "banner_count": 1,
            "rollup_count": 4,
            "x_stand_count": 2,
            "delegate_pack_count": 100,
        },
    )
    assert q.status_code == 200
    qd = q.json()
    assert qd["recommended_volunteers"] == 12
    assert qd["volunteers_cost"] == 8 * 2 * 350_000
    # 1*1_800_000 + 4*450_000 + 2*220_000 + 100*85_000 = 1_800_000 + 1_800_000 + 440_000 + 8_500_000 = 12_540_000
    assert qd["polygraphy_cost"] == 12_540_000
    assert qd["total_extras_cost"] == 5_600_000 + 12_540_000
    assert "Press-wall banner" in qd["polygraphy_summary"]
    assert "Roll-up" in qd["polygraphy_summary"]
    assert "X-stend (Pauk)" in qd["polygraphy_summary"]
    assert "Delegat to‘plami (Payok)" in qd["polygraphy_summary"]

    payload = {
        "venue_id": "v-far-1",
        "start_date": "2027-03-10",
        "duration_days": 2,
        "time_slot": "09:00-18:00",
        "addon_ids": [],
        "volunteers_config": {"count": 8},
        "polygraphy_config": {
            "banner_count": 1,
            "rollup_count": 4,
            "x_stand_count": 2,
            "delegate_pack_count": 100,
        },
    }
    prev = client.post("/api/bookings/preview", json=payload)
    assert prev.status_code == 200
    pd = prev.json()
    assert pd["volunteers_count"] == 8 and pd["volunteers_cost"] == 5_600_000
    assert pd["polygraphy_cost"] == 12_540_000
    assert pd["polygraphy_config"]["delegate_pack_count"] == 100
    assert [ln["vendor_type"] for ln in pd["lines"]] == ["venue", "volunteers", "polygraphy"]
    assert sum(ln["amount"] for ln in pd["lines"]) == pd["subtotal"]

    created = client.post(
        "/api/bookings",
        json={**payload, "org_name": "Silk Road Consulting Group MChJ", "org_inn": "309482715"},
    )
    assert created.status_code == 201
    b = created.json()
    assert b["volunteers_count"] == 8 and b["volunteers_cost"] == 5_600_000
    assert b["polygraphy_cost"] == 12_540_000
    assert sum(d["amount"] for d in b["dispatches"]) == b["subtotal"]
    by_type = {d["vendor_type"]: d for d in b["dispatches"]}
    assert set(by_type) == {"venue", "volunteers", "polygraphy"}
    assert "8 ta volontyor" in by_type["volunteers"]["payload_summary"]
    assert "09:00–18:00" in by_type["volunteers"]["payload_summary"]
    assert "Payok" in by_type["polygraphy"]["payload_summary"]

    html_res = client.get(f"/api/bookings/{b['id']}/contract.html")
    assert "Karvon Volunteers Agency" in html_res.text
    assert "Karvon Print &amp; Polygraphy Studio" in html_res.text

