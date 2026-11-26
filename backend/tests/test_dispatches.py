"""7-qadam testlari (hamkor qarori, zaxira, bo'shatish)."""
import threading

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import events, models as m
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.seed import reset_and_seed
from app.services import dispatch_svc
from app.services.booking_svc import dispatch_key
from .botfakes import add_split_hotels_and_backups

DEMO = {
    "venue_id": "v-far-1", "org_name": "Silk Road Consulting Group MChJ", "org_inn": "309482715",
    "start_day": 16, "duration_days": 2, "addon_ids": ["a-far-travel"], "room_block_override": 180,
    "expo_config": {"std_booths_3x3": 20, "vip_booths_6x3": 4, "setup_days": 1},
}
# DSP-842-1 zal, -2/-3/-4 mehmonxonalar, -5 ekspo (fixed), -6 transfer
VENUE, H0, H1, H2, EXPO, TRAVEL = (f"DSP-842-{i}" for i in range(1, 7))


@pytest.fixture()
def client():
    reset_and_seed()
    add_split_hotels_and_backups()
    return TestClient(app)


@pytest.fixture()
def evs():
    got = []
    events.subscribe(got.append)
    yield got
    events.unsubscribe(got.append)


def new_booking(client, **kw):
    r = client.post("/api/bookings", json={**DEMO, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def decide(client, dispatch_id, decision, chat=1):
    return client.patch(f"/api/dispatches/{dispatch_id}", json={"decision": decision, "actor_chat_id": chat})


def booking(client, bid):
    return next(b for b in client.get("/api/bookings").json()["items"] if b["id"] == bid)


def cal(day_from=14, day_to=19, venue="v-far-1"):
    with SessionLocal() as db:
        return {int(c.event_date[-2:]): (c.status, c.booking_id) for c in db.scalars(
            select(m.VenueCalendar).where(m.VenueCalendar.venue_id == venue)) if day_from <= int(c.event_date[-2:]) <= day_to}


def held_total():
    with SessionLocal() as db:
        return db.scalar(select(func.coalesce(func.sum(m.HotelInventory.rooms_held), 0)))


def holds():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(m.RoomHold))


def test_partial_then_all_approved_books_the_calendar(client, evs):
    b = new_booking(client)
    evs.clear()
    r = decide(client, VENUE, "approved").json()
    assert r["changed"] and r["booking"]["status"] == "partial" and r["message"] == "1/6 hamkor tasdiqladi."
    assert [e["type"] for e in evs] == ["dispatch_updated", "booking_updated"] and evs[1]["status"] == "partial"
    assert cal()[16][0] == "pending"
    for d in (H0, H1, H2, EXPO):
        assert decide(client, d, "approved").json()["booking"]["status"] == "partial"
    evs.clear()
    last = decide(client, TRAVEL, "approved").json()
    assert last["booking"]["status"] == "approved" and "bron tasdiqlandi" in last["message"]
    assert [cal()[d] for d in (15, 16, 17)] == [("booked", b["id"])] * 3
    assert {"type": "calendar_updated", "venue_id": "v-far-1", "days": [15, 16, 17], "status": "booked"} in evs
    assert holds() == 6 and held_total() == 2 * 180  # xonalar band bo'lib qoladi


def test_non_venue_reject_goes_to_backup_with_list_price(client, evs):
    b = new_booking(client)
    evs.clear()
    r = decide(client, TRAVEL, "rejected").json()
    assert r["reassigned_dispatch_id"] == "DSP-842-7" and "zaxira hamkorga yuborildi" in r["message"]
    assert r["dispatch"]["status"] == "reassigned" and r["dispatch"]["reassigned_to_id"] == "DSP-842-7"
    new = next(d for d in r["booking"]["dispatches"] if d["id"] == "DSP-842-7")
    assert (new["vendor_name"], new["status"], new["is_backup"]) == ("Farg‘ona Express Logistics (Zaxira)", "pending", True)
    assert new["amount"] == 8_200_000 * 2 and "Zaxira hamkor" in new["payload_summary"]
    assert r["booking"]["status"] == "pending"
    assert [e["type"] for e in evs] == ["dispatch_updated", "dispatch_reassigned", "booking_updated"]
    assert evs[1] == {"type": "dispatch_reassigned", "booking_id": b["id"], "from_dispatch_id": TRAVEL, "to_dispatch_id": "DSP-842-7"}
    # eski dispatch endi hisobga kirmaydi: qolganlar + zaxira tasdiqlansa bron approved
    for d in (VENUE, H0, H1, H2, EXPO):
        decide(client, d, "approved")
    assert booking(client, b["id"])["status"] == "partial"
    assert decide(client, "DSP-842-7", "approved").json()["booking"]["status"] == "approved"
    assert cal()[16][0] == "booked"


def test_configured_expo_backup_keeps_configured_amount(client):
    new_booking(client)
    r = decide(client, EXPO, "rejected").json()
    new = next(d for d in r["booking"]["dispatches"] if d["id"] == r["reassigned_dispatch_id"])
    assert new["amount"] == 22_050_000 and new["vendor_name"] == "Farg‘ona ProAV Reserve (Zaxira)"


def test_backup_rejects_too_cancels_booking_and_releases_everything(client, evs):
    b = new_booking(client)
    decide(client, TRAVEL, "rejected")
    evs.clear()
    r = decide(client, "DSP-842-7", "rejected").json()
    assert r["booking"]["status"] == "rejected" and "Zaxira hamkor yo‘q" in r["message"]
    assert all(cal()[d] == ("free", None) for d in (15, 16, 17))
    assert holds() == 0 and held_total() == 0
    assert {"type": "calendar_updated", "venue_id": "v-far-1", "days": [15, 16, 17], "status": "free"} in evs
    # bo'shagan sanalarni boshqa tashkilotchi band qila oladi
    assert client.post("/api/bookings", json={**DEMO, "org_name": "Boshqa MChJ"}).status_code == 201


@pytest.mark.parametrize("victim", [VENUE, H1])
def test_venue_or_hotel_reject_cancels_booking(client, victim):
    new_booking(client)
    decide(client, EXPO, "approved")
    r = decide(client, victim, "rejected").json()
    assert r["booking"]["status"] == "rejected" and r["reassigned_dispatch_id"] is None
    assert all(cal()[d] == ("free", None) for d in (15, 16, 17)) and holds() == 0 and held_total() == 0
    # yopilgan bron bo'yicha keyingi qarorlar o'tmaydi
    for d in (H0, TRAVEL):
        e = decide(client, d, "approved")
        assert e.status_code == 409 and e.json()["error"]["code"] == "BOOKING_CLOSED"


def test_double_click_is_idempotent_and_conflicts_are_409(client, evs):
    new_booking(client)
    assert decide(client, VENUE, "approved").json()["changed"] is True
    evs.clear()
    again = decide(client, VENUE, "approved")
    assert again.status_code == 200 and again.json()["changed"] is False and evs == []
    c = decide(client, VENUE, "rejected")
    assert c.status_code == 409 and c.json()["error"]["code"] == "DISPATCH_ALREADY_DECIDED"
    # zaxiraga o'tkazilgan dispatch: takroriy 'rejected' yangi dispatch yaratmaydi
    decide(client, TRAVEL, "rejected")
    n = len(booking(client, "KRV-2026-842")["dispatches"])
    rep = decide(client, TRAVEL, "rejected").json()
    assert rep["changed"] is False and len(booking(client, "KRV-2026-842")["dispatches"]) == n
    assert decide(client, TRAVEL, "approved").status_code == 409


def test_actor_must_match_linked_partner(client):
    new_booking(client)
    with SessionLocal() as db:
        db.get(m.BookingDispatch, VENUE).telegram_chat_id = 111
        db.commit()
    bad = decide(client, VENUE, "approved", chat=222)
    assert bad.status_code == 403 and bad.json()["error"]["code"] == "FORBIDDEN"
    assert booking(client, "KRV-2026-842")["status"] == "pending"
    assert decide(client, VENUE, "approved", chat=111).status_code == 200


def test_unlinked_partner_blocked_when_dev_flag_off(client, monkeypatch):
    new_booking(client)
    monkeypatch.setattr(settings, "allow_unlinked_decisions", False)
    r = decide(client, VENUE, "approved")
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"


def test_not_found_and_validation(client):
    assert decide(client, "DSP-000-1", "approved").json()["error"]["code"] == "DISPATCH_NOT_FOUND"
    new_booking(client)
    for body in ({"decision": "maybe", "actor_chat_id": 1}, {"decision": "approved"}, {"actor_chat_id": 1}):
        r = client.patch(f"/api/dispatches/{VENUE}", json=body)
        assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_seeded_pending_booking_flows(client):
    # KRV-2026-841 (Samarqand): zal approved, hotel, catering va transport pending
    r = decide(client, "DSP-841-4", "rejected").json()
    assert r["booking"]["status"] == "partial" and r["reassigned_dispatch_id"] == "DSP-841-5"
    new_t = next(d for d in r["booking"]["dispatches"] if d["id"] == "DSP-841-5")
    assert "Zaxira" in new_t["vendor_name"] and new_t["is_backup"] is True

    # Seeddagi mehmonxona (ph-sam-0) rad etilsa ham zaxira mehmonxonaga (ph-sam-1) o'tadi
    r_h = decide(client, "DSP-841-2", "rejected").json()
    assert r_h["booking"]["status"] == "partial" and r_h["reassigned_dispatch_id"] == "DSP-841-6"
    new_h = next(d for d in r_h["booking"]["dispatches"] if d["id"] == "DSP-841-6")
    assert new_h["vendor_name"] == "Savitsky Plaza Partner Hotel" and new_h["is_backup"] is True

    # Zaxira mehmonxona ham rad etsa, bron bekor qilinadi va sana/xonalar bo'shatiladi
    r2 = decide(client, "DSP-841-6", "rejected").json()
    assert r2["booking"]["status"] == "rejected"
    with SessionLocal() as db:
        assert db.scalar(select(m.VenueCalendar.status).where(m.VenueCalendar.venue_id == "v-sam-1",
                         m.VenueCalendar.event_date == "2026-12-12")) == "free"


def test_parallel_approvals_do_not_lose_updates(client):
    new_booking(client)
    ids = [VENUE, H0, H1, H2, EXPO, TRAVEL]
    barrier, errors = threading.Barrier(len(ids)), []

    def worker(d):
        with SessionLocal() as db:
            barrier.wait()
            try:
                dispatch_svc.apply_decision(db, d, "approved", 1)
            except Exception as e:  # noqa: BLE001
                errors.append(e)

    ts = [threading.Thread(target=worker, args=(d,)) for d in ids]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert errors == []
    b = booking(client, "KRV-2026-842")
    assert b["status"] == "approved" and all(d["status"] == "approved" for d in b["dispatches"])
    assert cal()[16][0] == "booked"


def test_parallel_venue_reject_vs_approvals_ends_consistent(client):
    new_booking(client)
    jobs = [(VENUE, "rejected")] + [(d, "approved") for d in (H0, H1, H2, EXPO, TRAVEL)]
    barrier = threading.Barrier(len(jobs))

    def worker(d, dec):
        with SessionLocal() as db:
            barrier.wait()
            try:
                dispatch_svc.apply_decision(db, d, dec, 1)
            except Exception:  # BOOKING_CLOSED kutiladi
                pass

    ts = [threading.Thread(target=worker, args=j) for j in jobs]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert booking(client, "KRV-2026-842")["status"] == "rejected"
    assert all(cal()[d] == ("free", None) for d in (15, 16, 17)) and holds() == 0 and held_total() == 0


def test_dispatch_numeric_ordering():
    ids = ["DSP-842-10", "DSP-842-2", "DSP-842-1"]
    ds = [m.BookingDispatch(id=i) for i in ids]
    assert [d.id for d in sorted(ds, key=dispatch_key)] == ["DSP-842-1", "DSP-842-2", "DSP-842-10"]


def test_listener_failure_does_not_break_flow(client):
    new_booking(client)

    def boom(_):
        raise RuntimeError("x")
    events.subscribe(boom)
    try:
        assert decide(client, VENUE, "approved").status_code == 200
    finally:
        events.unsubscribe(boom)


def test_all_seeded_non_venue_roles_fallback_and_second_reject_cancels():
    reset_and_seed()
    c = TestClient(app)
    b = new_booking(
        c,
        venue_id="v-far-1",
        start_day=20,
        duration_days=1,
        room_block_override=100,
        addon_ids=["a-far-catering", "a-far-travel"],
        expo_config={"std_booths_3x3": 10, "vip_booths_6x3": 0, "setup_days": 0},
        volunteers_config={"count": 10},
        polygraphy_config={"banner_count": 2, "rollup_count": 4, "delegate_pack_count": 100},
    )
    by_type = {d["vendor_type"]: d for d in b["dispatches"]}
    assert set(by_type) == {"venue", "hotel", "expo_av", "catering", "transport", "volunteers", "polygraphy"}

    backup_ids: list[str] = []
    for role, expected_backup in (
        ("hotel", "Asia Fergana Partner Hotel"),
        ("expo_av", "Farg‘ona ProAV Reserve (Zaxira)"),
        ("catering", "Marg‘ilon Milliy Taomlar Keytering (Zaxira)"),
        ("transport", "Farg‘ona Express Logistics (Zaxira)"),
        ("volunteers", "Tadbir Staff Volunteers Reserve (Zaxira)"),
        ("polygraphy", "Navro‘z Print & Promo House (Zaxira)"),
    ):
        res = decide(c, by_type[role]["id"], "rejected").json()
        assert res["booking"]["status"] == "pending"
        new_id = res["reassigned_dispatch_id"]
        assert new_id is not None
        new_disp = next(d for d in res["booking"]["dispatches"] if d["id"] == new_id)
        assert new_disp["vendor_name"] == expected_backup and new_disp["is_backup"] is True
        backup_ids.append(new_id)

    decide(c, by_type["venue"]["id"], "approved")
    for bid in backup_ids[:-1]:
        assert decide(c, bid, "approved").json()["booking"]["status"] == "partial"
    assert decide(c, backup_ids[-1], "approved").json()["booking"]["status"] == "approved"

    # Endi ikkinchi marta zaxira rad etilsa (masalan volontyorlar zaxirasi) bron bekor qilinadi
    b2 = new_booking(
        c,
        venue_id="v-tsh-1",
        start_day=22,
        duration_days=1,
        room_block_override=None,
        addon_ids=[],
        expo_config=None,
        volunteers_config={"count": 6},
    )
    vol_disp = next(d for d in b2["dispatches"] if d["vendor_type"] == "volunteers")
    re1 = decide(c, vol_disp["id"], "rejected").json()
    re2 = decide(c, re1["reassigned_dispatch_id"], "rejected").json()
    assert re2["booking"]["status"] == "rejected" and re2["reassigned_dispatch_id"] is None
