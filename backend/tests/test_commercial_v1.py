"""Commercial V1.0 testlari:
- Bo'linadigan sub-zallar (Ballroom A + B parallel, Grand Ballroom bilan 409 ziddiyat)
- Moslashuvchan narx qoidalari (3+ kun -10%, Hot Date -15%, Minimum F&B 0 so'm)
- STIR (INN) reestr tekshiruvi + Korporativ Organization rollari & Planner limiti (48s Soft Hold)
- 2-4 zal Taqqoslash (Proposals) + Ommaviy CFO Share-Link + 1-click bronga aylantirish
- Hamkor Qarshi Taklifi (Counter-Offer) + atomik sana ko'chirish & narx yangilash
- 30/50/20 Bosqichli to'lovlar (PaymentMilestones), Cancellation Quote, Change-Order (+xona -> delta invoice)
- Avtomatik Rooming List taqsimoti + Mehmonxona hamkori qat'iy izolyatsiyasi
"""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select

from app import models as m
from app.auth import PartnerActor
from app.config import settings
from app.database import SessionLocal
from app.seed import reset_and_seed
from .authutil import anon, as_user


@pytest.fixture(autouse=True)
def fresh_v1():
    reset_and_seed()


def _create_partner_user_for_entity(admin, email: str, entity_kind: str, entity_id: str, password: str = "Partner123!"):
    r = admin.post(
        "/api/admin/partners/accounts",
        json={
            "email": email,
            "password": password,
            "full_name": f"Hamkor {entity_id}",
            "entities": [{"kind": entity_kind, "id": entity_id}],
        },
    )
    assert r.status_code == 201, r.text
    client = anon()
    assert client.post("/api/auth/login", json={"email": email, "password": password}).status_code == 200
    return client


def _seed_subspace_test_venue():
    now_seed = "2026-11-23T00:00:00+00:00"
    with SessionLocal() as db:
        if db.get(m.Venue, "v-tsh-2") is None:
            db.add(
                m.Venue(
                    id="v-tsh-2", name="Hilton Tashkent City Ballroom", city="Toshkent", region_key="toshkent_city",
                    address="Islom Karimov ko‘chasi", arch_type="hotel", arch_label="Hotel Ballroom",
                    capacity=900, expo_sqm=2200, max_kw=450, base_rooms=0, price_per_day=32_000_000,
                    formats_json='["Konferensiya & Forum"]', specs_json="[]", palette_json="[]", featured=0,
                )
            )
            db.flush()
            for day in range(1, 32):
                db.add(m.VenueCalendar(venue_id="v-tsh-2", event_date=f"2026-12-{day:02d}", status="free"))
            db.add(
                m.PartnerHotel(
                    id="ph-tsh2-0", region_key="toshkent_city", near_venue_id="v-tsh-2",
                    name="Hilton Partner Rooms", distance_km=0.1, total_rooms=220, price_per_room_night=850_000,
                )
            )
            db.flush()
            for day in range(1, 32):
                db.add(m.HotelInventory(hotel_id="ph-tsh2-0", event_date=f"2026-12-{day:02d}", rooms_held=0))
            db.add_all([
                m.VenueSpace(
                    id="spc-tsh2-grand", venue_id="v-tsh-2", parent_space_id=None, name="Grand Ballroom (To‘liq)",
                    space_kind="hall", theater_cap=1400, classroom_cap=800, u_shape_cap=180, banquet_cap=900,
                    cocktail_cap=1300, area_sqm=2200, ceiling_height_m=7.5, max_kw=450, freight_door_cm="260x260",
                    wifi_mbps=1000, parking_spots=280, halal_certified=1, price_per_day=32_000_000,
                    half_day_price=19_000_000, minimum_spend_fb=0, is_active=1, created_at=now_seed,
                ),
                m.VenueSpace(
                    id="spc-tsh2-ball-a", venue_id="v-tsh-2", parent_space_id="spc-tsh2-grand", name="Ballroom A (G‘arbiy qism)",
                    space_kind="sub_hall", theater_cap=680, classroom_cap=380, u_shape_cap=90, banquet_cap=420,
                    cocktail_cap=620, area_sqm=1100, ceiling_height_m=7.5, max_kw=220, freight_door_cm="260x260",
                    wifi_mbps=1000, parking_spots=140, halal_certified=1, price_per_day=17_500_000,
                    half_day_price=10_500_000, minimum_spend_fb=0, is_active=1, created_at=now_seed,
                ),
                m.VenueSpace(
                    id="spc-tsh2-ball-b", venue_id="v-tsh-2", parent_space_id="spc-tsh2-grand", name="Ballroom B (Sharqiy qism)",
                    space_kind="sub_hall", theater_cap=680, classroom_cap=380, u_shape_cap=90, banquet_cap=420,
                    cocktail_cap=620, area_sqm=1100, ceiling_height_m=7.5, max_kw=220, freight_door_cm="260x260",
                    wifi_mbps=1000, parking_spots=140, halal_certified=1, price_per_day=17_500_000,
                    half_day_price=10_500_000, minimum_spend_fb=0, is_active=1, created_at=now_seed,
                ),
                m.VenuePricingRule(
                    venue_id="v-tsh-2", name="Minimum F&B paketi (120M+)", rule_type="minimum_spend",
                    minimum_spend_amount=120_000_000, is_active=1, created_at=now_seed,
                ),
            ])
            db.commit()


def test_subspaces_concurrent_siblings_and_parent_conflict():
    _seed_subspace_test_venue()
    org = as_user(2, "organizer")
    admin = as_user(1, "admin")

    spaces = anon().get("/api/venues/v-tsh-2/spaces").json()["items"]
    assert len(spaces) == 3
    ids = {s["id"] for s in spaces}
    assert {"spc-tsh2-grand", "spc-tsh2-ball-a", "spc-tsh2-ball-b"} <= ids

    # Sub-hall A band qilinadi -> Sub-hall B ham o'sha kunning o'zida bemalol band bo'ladi!
    b_a = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-2",
            "space_id": "spc-tsh2-ball-a",
            "start_date": "2027-09-10",
            "duration_days": 1,
            "org_name": "Alpha Bank AJ",
            "org_inn": "301112233",
        },
    )
    assert b_a.status_code == 201, b_a.text
    assert b_a.json()["space_id"] == "spc-tsh2-ball-a"
    assert b_a.json()["subtotal"] == 17_500_000

    b_b = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-2",
            "space_id": "spc-tsh2-ball-b",
            "start_date": "2027-09-10",
            "duration_days": 1,
            "org_name": "Beta Telecom MChJ",
            "org_inn": "302223344",
        },
    )
    assert b_b.status_code == 201, b_b.text

    # Lekin ota zal (Grand Ballroom) YOKI to'liq majmua (space_id=None) o'sha kunga 409 bilan to'siladi!
    prev_grand = org.post(
        "/api/bookings/preview",
        json={"venue_id": "v-tsh-2", "space_id": "spc-tsh2-grand", "start_date": "2027-09-10", "duration_days": 1},
    )
    assert prev_grand.status_code == 200 and prev_grand.json()["can_submit"] is False

    conflict_grand = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-2",
            "space_id": "spc-tsh2-grand",
            "start_date": "2027-09-10",
            "duration_days": 1,
            "org_name": "Gamma Group MChJ",
            "org_inn": "303334455",
        },
    )
    assert conflict_grand.status_code == 409 and conflict_grand.json()["error"]["code"] == "DATES_NOT_AVAILABLE"

    conflict_whole = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-2",
            "start_date": "2027-09-10",
            "duration_days": 1,
            "org_name": "Delta Corp MChJ",
            "org_inn": "304445566",
        },
    )
    assert conflict_whole.status_code == 409

    # Admin yangi Breakout room qo'sha oladi; oddiy tashkilotchi 403 oladi
    new_sp = {
        "id": "spc-tsh2-brk-1",
        "parent_space_id": None,
        "name": "Executive Boardroom #1",
        "space_kind": "breakout",
        "u_shape_cap": 30,
        "area_sqm": 90,
        "price_per_day": 4_500_000,
    }
    assert org.post("/api/admin/venues/v-tsh-2/spaces", json=new_sp).status_code == 403
    assert admin.post("/api/admin/venues/v-tsh-2/spaces", json=new_sp).status_code == 201


def test_pricing_rules_multi_day_hot_date_and_minimum_spend():
    _seed_subspace_test_venue()
    org = as_user(2, "organizer")

    # 1. Multi-day (-10%) on CAEx (38M * 3 = 114M -> -10% = 102.6M)
    p1 = org.post(
        "/api/bookings/preview",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-09-01",
            "duration_days": 3,
            "apply_pricing_rules": True,
        },
    ).json()
    assert p1["breakdown"]["hall_cost"] == 102_600_000

    # 2. Yozgi Hot Dates (-15%) on Silk Road Samarkand (24M * 0.85 = 20.4M)
    p2 = org.post(
        "/api/bookings/preview",
        json={
            "venue_id": "v-sam-1",
            "start_date": "2027-07-15",
            "duration_days": 1,
            "apply_pricing_rules": True,
        },
    ).json()
    assert p2["breakdown"]["hall_cost"] == 20_400_000

    # 3. Minimum F&B Spend (120M+ xona/xizmat bo'lsa v-tsh-2 zal ijarasi 0 so'm)
    p3 = org.post(
        "/api/bookings/preview",
        json={
            "venue_id": "v-tsh-2",
            "start_date": "2027-09-20",
            "duration_days": 1,
            "room_block_override": 200,  # 200 * 850k = 170M >= 120M
            "apply_pricing_rules": True,
        },
    ).json()
    assert p3["breakdown"]["hall_cost"] == 0
    assert p3["breakdown"]["room_block_cost"] == 124_000_000


def test_inn_lookup_org_planner_limit_soft_hold_and_proposals_cfo_flow():
    org = as_user(2, "organizer")
    cfo_user = as_user(3, "organizer")

    # 1. STIR auto-lookup
    assert anon().get("/api/registry/inn/309482715").status_code == 401
    assert org.get("/api/registry/inn/000000000").status_code == 422
    inn_info = org.get("/api/registry/inn/309482715").json()
    assert "UzAuto" in inn_info["org_name"] and inn_info["vat_payer"] is True

    # 2. Tashkilot a'zolari va byudjet limiti (User 3 birinchi bo'lib CFO bo'ladi, keyin User 2 ni planner qiladi;
    # planner o'zi boshqalarni o'zgartira olmaydi -> 403)
    assert cfo_user.post(
        "/api/organization/members",
        json={
            "org_inn": "309482715",
            "org_name": "UzAuto MICE Department",
            "email": "org2@test.uz",
            "org_role": "cfo",
            "approval_limit": 0,
        },
    ).status_code == 201
    assert cfo_user.post(
        "/api/organization/members",
        json={
            "org_inn": "309482715",
            "org_name": "UzAuto MICE Department",
            "email": "org@test.uz",
            "org_role": "planner",
            "approval_limit": 50_000_000,
        },
    ).status_code == 201
    assert org.post(
        "/api/organization/members",
        json={
            "org_inn": "309482715",
            "org_name": "UzAuto MICE Department",
            "email": "org@test.uz",
            "org_role": "cfo",
            "approval_limit": 0,
        },
    ).status_code == 403
    assert len(org.get("/api/organization/members").json()["items"]) == 2

    # Planner limitidan oshuvchi bron -> avtomatik 48s Soft Hold + CFO bildirishnoma
    over_limit = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-09-14",
            "duration_days": 2,  # 76M + VAT > 50M
            "org_name": "UzAuto MICE Department",
            "org_inn": "309482715",
        },
    ).json()
    assert over_limit["hold_type"] == "soft_hold"
    exp_dt = datetime.fromisoformat(over_limit["expires_at"])
    crt_dt = datetime.fromisoformat(over_limit["created_at"])
    assert exp_dt - crt_dt == timedelta(hours=48)
    cfo_notifs = cfo_user.get("/api/notifications").json()["items"]
    assert any("Soft Hold" in n["title"] for n in cfo_notifs)

    # 3. Proposal Compare 2-4 zal + Public CFO Approval -> 1-click Booking Conversion
    prop_res = org.post(
        "/api/proposals",
        json={
            "title": "Q4 Dealer Sammiti 2027",
            "org_name": "UzAuto MICE Department",
            "org_inn": "309482715",
            "delegates": 450,
            "options": [
                {
                    "label": "Variant A · Toshkent CAEx",
                    "venue_id": "v-tsh-1",
                    "start_date": "2027-11-05",
                    "duration_days": 2,
                    "required_rooms": 120,
                },
                {
                    "label": "Variant B · Samarqand Silk Road",
                    "venue_id": "v-sam-1",
                    "start_date": "2027-11-10",
                    "duration_days": 2,
                    "required_rooms": 120,
                },
            ],
        },
    )
    assert prop_res.status_code == 201, prop_res.text
    prop = prop_res.json()
    assert len(prop["options"]) == 2
    assert "commission" not in prop_res.text

    shared = org.post(f"/api/proposals/{prop['id']}/share").json()
    token = prop["share_token"]
    assert shared["proposal"]["status"] == "shared"

    # Anonim CFO token orqali ochadi va Variant B ni tasdiqlaydi (komissiya yashirin)
    pub_view = anon().get(f"/api/public/proposals/{token}")
    assert pub_view.status_code == 200 and "commission" not in pub_view.text and "share_token" not in pub_view.text
    opt_b_id = pub_view.json()["options"][1]["id"]

    decided = anon().post(
        f"/api/public/proposals/{token}/decide",
        json={
            "decision": "approved",
            "selected_option_id": opt_b_id,
            "cfo_name": "Azizbek Tursunov (CFO)",
            "note": "Samarqand varianti ma'qullandi",
        },
    )
    assert decided.status_code == 200 and decided.json()["status"] == "approved"

    # 1-bosishda haqiqiy bronga aylantirish (CFO tasdiqlagan taklifdan standart bron yaratiladi)
    conv = org.post(f"/api/proposals/{prop['id']}/convert-booking", json={"hold_type": "standard"})
    assert conv.status_code == 201, conv.text
    assert conv.json()["venue_id"] == "v-sam-1"
    assert conv.json()["date_start"] == "2027-11-10"
    assert org.post(f"/api/proposals/{prop['id']}/convert-booking", json={}).status_code == 409


def test_counter_offer_milestones_change_order_cancellation_and_isolated_rooming_list():
    admin = as_user(1, "admin")
    org = as_user(2, "organizer")

    with SessionLocal() as db:
        ph0 = db.get(m.PartnerHotel, "ph-tsh1-0")
        if ph0 is not None:
            ph0.total_rooms = 180
        if db.get(m.PartnerHotel, "ph-tsh1-1") is None:
            db.add(
                m.PartnerHotel(
                    id="ph-tsh1-1", region_key="toshkent_city", near_venue_id="v-tsh-1",
                    name="Wyndham Tashkent Partner", distance_km=1.9, total_rooms=120, price_per_room_night=800_000,
                )
            )
            db.flush()
            for day in range(1, 32):
                db.add(m.HotelInventory(hotel_id="ph-tsh1-1", event_date=f"2026-12-{day:02d}", rooms_held=0))
        db.commit()

    # Hamkor akkauntlari: CAEx zali + 2 ta Split Hotel (ph-tsh1-0 va ph-tsh1-1)
    p_venue = _create_partner_user_for_entity(admin, "caex_hall@partner.uz", "venue", "v-tsh-1")
    p_hotel1 = _create_partner_user_for_entity(admin, "caex_hotel1@partner.uz", "hotel", "ph-tsh1-0")
    p_hotel2 = _create_partner_user_for_entity(admin, "wyndham@partner.uz", "hotel", "ph-tsh1-1")

    # Bron: CAEx 2027-10-05 (1 kun) + 200 xona (Split: ph-tsh1-0=180 + ph-tsh1-1=20)
    br = org.post(
        "/api/bookings",
        json={
            "venue_id": "v-tsh-1",
            "start_date": "2027-10-05",
            "duration_days": 1,
            "room_block_override": 200,
            "org_name": "Global Tech Uz MChJ",
            "org_inn": "306778899",
            "delegates": 250,
            "cancellation_terms": "flexible_30d",
        },
    )
    assert br.status_code == 201, br.text
    b = br.json()
    bid = b["id"]
    venue_disp = next(d for d in b["dispatches"] if d["vendor_type"] == "venue")
    hotel1_disp = next(d for d in b["dispatches"] if d["vendor_type"] == "hotel")
    hotel2_disp = [d for d in b["dispatches"] if d["vendor_type"] == "hotel"][1]

    # Zal hamkori Qarshi Taklif beradi (yangi sana 2027-10-12 + 30M chegirma narx)
    # Mehmonxona hamkori begona dispatch ga qarshi taklif bera olmaydi -> 404
    assert (
        p_hotel1.post(
            f"/api/partner/dispatches/{venue_disp['id']}/counter-offer",
            json={"proposed_amount": 30_000_000},
        ).status_code
        == 404
    )
    co_resp = p_venue.post(
        f"/api/partner/dispatches/{venue_disp['id']}/counter-offer",
        json={
            "proposed_date_start": "2027-10-12",
            "proposed_space_name": "Pavilon #1 + VIP Lounge",
            "proposed_amount": 30_000_000,
            "note": "5-oktabrda ko‘rgazma montaji bor, 12-oktabrga 30M narxda o‘tamiz",
        },
    )
    assert co_resp.status_code == 201, co_resp.text
    offer_id = co_resp.json()["id"]
    assert len(org.get(f"/api/bookings/{bid}/counter-offers").json()["items"]) == 1

    # Tashkilotchi qarshi taklifni qabul qiladi -> sana ko'chadi, narx tushadi, venue dispatch approved bo'ladi!
    acc = org.post(f"/api/bookings/{bid}/counter-offers/{offer_id}/respond", json={"action": "accept"})
    assert acc.status_code == 200, acc.text
    upd_b = acc.json()["booking"]
    assert upd_b["date_start"] == "2027-10-12"
    assert upd_b["status"] == "partial"

    # Eski sana 2027-10-05 bo'shaganini tekshirish
    cal_oct = anon().get("/api/venues/v-tsh-1/calendar?month=2027-10").json()["days"]
    assert next(d for d in cal_oct if d["day"] == 5)["status"] == "free"
    assert next(d for d in cal_oct if d["day"] == 12)["status"] == "pending"

    # Qolgan 2 ta mehmonxona ham tasdiqlaydi -> Invoice + 30/50/20 PaymentMilestones hosil bo'ladi
    assert p_hotel1.patch(f"/api/partner/dispatches/{hotel1_disp['id']}", json={"decision": "approved"}).status_code == 200
    assert p_hotel2.patch(f"/api/partner/dispatches/{hotel2_disp['id']}", json={"decision": "approved"}).status_code == 200

    inv = next(i for i in org.get("/api/invoices").json()["items"] if i["booking_id"] == bid)
    ms = org.get(f"/api/invoices/{inv['id']}/milestones").json()["items"]
    assert len(ms) == 3 and [m_item["percent"] for m_item in ms] == [30, 50, 20]
    assert sum(m_item["amount"] for m_item in ms) == inv["total_amount"]

    # 1-bosqich (30%) to'langanda -> milestone #1 paid bo'ladi
    pay1 = admin.post(
        f"/api/admin/invoices/{inv['id']}/payments",
        json={"provider": "bank_transfer", "external_ref": "MS-DEP-1", "amount": ms[0]["amount"]},
    )
    assert pay1.status_code == 200
    ms_after = org.get(f"/api/invoices/{inv['id']}/milestones").json()["items"]
    assert [m_item["status"] for m_item in ms_after] == ["paid", "pending", "pending"]

    # Change-Order (+5 ta qo'shimcha xona + 4M AV xizmat) -> Admin tasdiqlaydi -> Invoice yangilanadi!
    chg = org.post(
        f"/api/bookings/{bid}/change-orders",
        json={"title": "Qo‘shimcha 5 ta delegat xonasi + LED ekran", "extra_rooms": 5, "extra_addon_amount": 4_000_000},
    )
    assert chg.status_code == 201, chg.text
    co_id = chg.json()["id"]
    assert org.post(f"/api/admin/change-orders/{co_id}/resolve", json={"decision": "approved"}).status_code == 403
    res_co = admin.post(f"/api/admin/change-orders/{co_id}/resolve", json={"decision": "approved"})
    assert res_co.status_code == 200 and res_co.json()["status"] == "approved"

    inv_upd = org.get(f"/api/invoices/{inv['id']}").json()
    assert inv_upd["total_amount"] == inv["total_amount"] + chg.json()["delta_total"]
    assert len(org.get(f"/api/invoices/{inv['id']}/milestones").json()["items"]) == 4

    # Cancellation quote (35 kun oldin 0%, 20 kun oldin 50%, 5 kun oldin 80%)
    q35 = org.get(f"/api/bookings/{bid}/cancellation-quote?as_of_date=2027-09-01").json()
    q20 = org.get(f"/api/bookings/{bid}/cancellation-quote?as_of_date=2027-09-22").json()
    q5 = org.get(f"/api/bookings/{bid}/cancellation-quote?as_of_date=2027-10-07").json()
    assert q35["cancellation_fee_pct"] == 0 and q20["cancellation_fee_pct"] == 50 and q5["cancellation_fee_pct"] == 80

    # Auto Rooming List Distributor + Qat'iy Mehmonxona Izolyatsiyasi
    guests_payload = [{"full_name": f"Delegat {i}", "room_type": "vip" if i == 1 else "single"} for i in range(1, 5)]
    rm = org.post(f"/api/bookings/{bid}/rooming-list", json={"guests": guests_payload})
    assert rm.status_code == 201 and rm.json()["assigned_count"] == 4
    assert len(org.get(f"/api/bookings/{bid}/rooming-list").json()["items"]) == 4

    # Hotel 1 barcha 4 ta (180 xonalik asosiy mehmonxonaga tushgan) mehmonlarni ko'radi,
    # lekin Hotel 2 (o'sha bookingda xona bo'lsa ham, hech bir mehmon unga tushmagani uchun) 0 ta mehmon ko'radi,
    # va zal hamkori (mehmonxonasi yo'q) 403 FORBIDDEN oladi!
    assert len(p_hotel1.get(f"/api/partner/bookings/{bid}/rooming-list").json()["items"]) == 4
    assert len(p_hotel2.get(f"/api/partner/bookings/{bid}/rooming-list").json()["items"]) == 0
    assert p_venue.get(f"/api/partner/bookings/{bid}/rooming-list").status_code == 403
