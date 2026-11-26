"""Boshlang'ich DEMO ma'lumotlar.

Manba: prototip `data.js` (tools/export_data_js.js orqali app/seed_data/prototype_data.json ga o'girilgan).
Prototipda hamma maydon `verified: true` deb yozilgan, lekin bular TASDIQLANGAN HAMKOR EMAS:
bazada hamma yozuv data_source='demo'. Real hamkorlar tasdiqlangach 'verified' qilinadi.

Hujjatda/prototipda yo'q narsalar to'qilmaydi:
- hotel_inventory.rooms_held = 0 (prototipda mehmonxonalarning sana bo'yicha bandligi yo'q)
- zaxira MEHMONXONA yo'q (data.js da faqat expo_av va catering_transfer uchun zaxira bor)
- bookings.created_at: prototipda faqat soat ('15:24'), sana yo'q — o'sha qiymat saqlangan
"""
import calendar
import hashlib
import json
from pathlib import Path

from .config import settings
from .database import Base, SessionLocal, engine
from . import models as m

DATA_FILE = Path(__file__).parent / "seed_data" / "prototype_data.json"
J = lambda x: json.dumps(x, ensure_ascii=False)


def _date(day: int) -> str:
    return f"{settings.demo_year}-{settings.demo_month:02d}-{day:02d}"


def load(db, data: dict) -> None:
    polygons = {p["regionKey"]: p for p in data["regionPolygons"]}
    for key, r in data["regions"].items():
        poly = polygons.get(key)
        db.add(m.Region(
            key=key, name=r["name"], lat=r["lat"], lon=r["lon"], map_x=r["x"], map_y=r["y"],
            polygon_svg=poly["d"] if poly else None,
            map_json=J({"hc": poly["hc"] if poly else None, **{k: r[k] for k in ("lx", "ly", "px", "py")}}),
        ))
    db.flush()

    for v in data["venues"]:
        db.add(m.Venue(
            id=v["id"], name=v["name"], city=v["city"], region_key=v["regionKey"], address=v["address"],
            arch_type=v["archType"], arch_label=v["archLabel"], capacity=v["capacity"],
            expo_sqm=v["zones"]["expoSqm"], max_kw=v["maxKw"], base_rooms=v["zones"]["rooms"],
            price_per_day=v["pricePerDay"], formats_json=J(v["formats"]), specs_json=J(v["specs"]),
            palette_json=J(v["palette"]), featured=int(bool(v.get("featured"))),
        ))
    db.flush()

    for v in data["venues"]:
        for h in v["partnerHotels"]:
            db.add(m.PartnerHotel(
                id=h["id"], region_key=v["regionKey"], near_venue_id=v["id"], name=h["name"],
                distance_km=h["distanceKm"], total_rooms=h["totalRooms"],
                price_per_room_night=h["pricePerRoomNight"],
            ))
        for a in v["addons"]:
            db.add(m.Addon(
                id=a["id"], venue_id=v["id"], vendor_type=a["vendorType"], category=a["category"],
                name=a["name"], provider_name=a["provider"], price_per_day=a["price"],
                is_backup=1 if a.get("isBackup") else 0,
            ))
            if a.get("backupProvider"):  # 00-hujjat 7.1: a-{shahar3}-{tur}-backup
                db.add(m.Addon(
                    id=f"{a['id']}-backup", venue_id=v["id"], vendor_type=a["vendorType"],
                    category=a["category"], name=a["name"], provider_name=a["backupProvider"],
                    price_per_day=a["backupPrice"], is_backup=1,
                ))
    db.flush()

    hotel_lookup = {
        (v["id"], h["name"]): h["id"]
        for v in data["venues"]
        for h in v["partnerHotels"]
    }
    primary_addon = {
        (v["id"], a["vendorType"]): a["id"]
        for v in data["venues"]
        for a in v["addons"]
        if not a.get("isBackup")
    }

    # Boshlang'ich bronlar (maydon egasi panelidagi 'pending' sanagich shulardan)
    cal_booking: dict[tuple[str, int], tuple[str, str]] = {}
    for b in data["initialBookings"]:
        span = range(b["day"] - b["setupDays"], b["day"] + b["durationDays"])
        digest = hashlib.sha256(f"{b['id']}|{b['inn']}|{b['totalPrice']}".encode()).hexdigest()
        db.add(m.Booking(
            id=b["id"], venue_id=b["venueId"], event_title=b.get("eventTitle") or b.get("venueName"),
            delegates=b.get("delegates", 0), org_name=b["organizer"], org_inn=b["inn"],
            date_start=_date(b["day"]), duration_days=b["durationDays"], setup_days=b["setupDays"],
            subtotal=b["subtotal"], vat_amount=b["vatAmount"], total_price=b["totalPrice"],
            platform_commission=b["platformCommission"], contract_hash=f"sha256:{digest}",
            status=b["status"], created_at=b["createdAt"],
        ))
        db.flush()
        cal = "booked" if b["status"] == "approved" else "pending"
        for d in span:
            cal_booking[(b["venueId"], d)] = (cal, b["id"])
        for x in b["dispatches"]:
            db.add(m.BookingDispatch(
                id=x["id"], booking_id=b["id"], venue_id=b["venueId"], vendor_type=x["vendorType"], vendor_name=x["vendorName"],
                payload_summary=x["summary"], amount=x["amount"], status=x["status"],
                source_addon_id=primary_addon.get((b["venueId"], x["vendorType"])) if x["vendorType"] in ("catering", "transport", "catering_transfer", "expo_av") else None,
                source_hotel_id=hotel_lookup.get((b["venueId"], x["vendorName"])) if x["vendorType"] == "hotel" else None,
            ))

    db.flush()
    nums = [int(b["id"].rsplit("-", 1)[1]) for b in data["initialBookings"]]
    db.add(m.Counter(name="booking_no", value=max(nums, default=850)))  # keyingi bron = value + 1
    db.add(m.Counter(name="invoice_no", value=100))

    days = calendar.monthrange(settings.demo_year, settings.demo_month)[1]
    for v in data["venues"]:
        for d in range(1, days + 1):
            status = "booked" if d in v["bookedDays"] else "pending" if d in v["pendingDays"] else "free"
            booking_id = None
            if (v["id"], d) in cal_booking:
                status, booking_id = cal_booking[(v["id"], d)]
            db.add(m.VenueCalendar(venue_id=v["id"], event_date=_date(d), status=status, booking_id=booking_id))
        for h in v["partnerHotels"]:
            for d in range(1, days + 1):
                db.add(m.HotelInventory(hotel_id=h["id"], event_date=_date(d), rooms_held=0))

    # V1.0 Namuna zallar ierarxiyasi (Grand Ballroom -> Ballroom A/B) va moslashuvchan narx qoidalari
    now_seed = "2026-11-23T00:00:00+00:00"
    sample_spaces = [
        ("spc-tsh1-main", "v-tsh-1", None, "Pavilon #1 (Asosiy Ekspo)", "pavilion", 2500, 1200, 300, 1500, 2200, 8000, 12.0, 600, "500x450", 1000, 450, 38_000_000, 22_000_000, 0),
        ("spc-tsh1-conf", "v-tsh-1", None, "Kongress Konferensiya Xolli", "hall", 750, 400, 120, 420, 600, 1800, 6.5, 160, "240x240", 1000, 450, 18_000_000, 11_000_000, 0),
        ("spc-tsh2-grand", "v-tsh-2", None, "Grand Ballroom (To‘liq)", "hall", 1400, 800, 180, 900, 1300, 2200, 7.5, 450, "260x260", 1000, 280, 32_000_000, 19_000_000, 0),
        ("spc-tsh2-ball-a", "v-tsh-2", "spc-tsh2-grand", "Ballroom A (G‘arbiy qism)", "sub_hall", 680, 380, 90, 420, 620, 1100, 7.5, 220, "260x260", 1000, 140, 17_500_000, 10_500_000, 0),
        ("spc-tsh2-ball-b", "v-tsh-2", "spc-tsh2-grand", "Ballroom B (Sharqiy qism)", "sub_hall", 680, 380, 90, 420, 620, 1100, 7.5, 220, "260x260", 1000, 140, 17_500_000, 10_500_000, 0),
        ("spc-sam1-main", "v-sam-1", None, "Silk Road Kongress Plenari", "hall", 950, 520, 140, 600, 850, 2400, 8.2, 240, "300x280", 800, 320, 24_000_000, 14_500_000, 0),
    ]
    venue_ids_present = {v["id"] for v in data["venues"]}
    for (sid, vid, pid, sname, skind, th, cl, u, bq, ck, sqm, ceil_h, kw, door, wifi, park, ppd, hdp, min_fb) in sample_spaces:
        if vid in venue_ids_present:
            db.add(
                m.VenueSpace(
                    id=sid, venue_id=vid, parent_space_id=pid, name=sname, space_kind=skind,
                    theater_cap=th, classroom_cap=cl, u_shape_cap=u, banquet_cap=bq, cocktail_cap=ck,
                    area_sqm=sqm, ceiling_height_m=ceil_h, max_kw=kw, freight_door_cm=door,
                    wifi_mbps=wifi, parking_spots=park, halal_certified=1,
                    price_per_day=ppd, half_day_price=hdp, minimum_spend_fb=min_fb,
                    is_active=1, created_at=now_seed,
                )
            )
    if "v-tsh-1" in venue_ids_present:
        db.add(m.VenuePricingRule(venue_id="v-tsh-1", name="3+ kunlik tadbir chegirmasi", rule_type="multi_day_discount", min_days=3, multiplier=0.90, is_active=1, created_at=now_seed))
    if "v-tsh-2" in venue_ids_present:
        db.add(m.VenuePricingRule(venue_id="v-tsh-2", name="Minimum F&B paketi (120M+)", rule_type="minimum_spend", minimum_spend_amount=120_000_000, is_active=1, created_at=now_seed))
    if "v-sam-1" in venue_ids_present:
        db.add(m.VenuePricingRule(venue_id="v-sam-1", name="Yozgi Hot Dates (-15%)", rule_type="hot_date", date_from="2027-07-01", date_to="2027-08-31", multiplier=0.85, is_active=1, created_at=now_seed))

    for sp_id, vtype, sp_name in (
        ("sp-volunteers-uz", "volunteers", "Karvon Volunteers Agency (Volontyorlar markazi)"),
        ("sp-volunteers-uz-backup", "volunteers", "Tadbir Staff Volunteers Reserve (Zaxira)"),
        ("sp-volunteers-uz-backup-2", "volunteers", "O‘zbekiston Yoshlar Event Volontyorlari (Zaxira)"),
        ("sp-volunteers-uz-backup-3", "volunteers", "Silk Road Forum Hostesses & Guides (Zaxira)"),
        ("sp-volunteers-uz-backup-4", "volunteers", "Tashkent International Event Crew (Zaxira)"),
        ("sp-volunteers-uz-backup-5", "volunteers", "Samarkand Multilingual Protocol Team (Zaxira)"),
        ("sp-volunteers-uz-backup-6", "volunteers", "Vodiy Student Volunteers Union (Zaxira)"),
        ("sp-volunteers-uz-backup-7", "volunteers", "ProEvent Registration & Guest Staff (Zaxira)"),
        ("sp-polygraphy-uz", "polygraphy", "Karvon Print & Polygraphy Studio"),
        ("sp-polygraphy-uz-backup", "polygraphy", "Navro‘z Print & Promo House (Zaxira)"),
        ("sp-polygraphy-uz-backup-2", "polygraphy", "Sharq Publishing & Event Print (Zaxira)"),
        ("sp-polygraphy-uz-backup-3", "polygraphy", "Tashkent Express Badge & Banner (Zaxira)"),
        ("sp-polygraphy-uz-backup-4", "polygraphy", "Registon Design & Print Press (Zaxira)"),
        ("sp-polygraphy-uz-backup-5", "polygraphy", "Vodiy Reklama & Poligrafiya Markazi (Zaxira)"),
        ("sp-polygraphy-uz-backup-6", "polygraphy", "MegaPrint Expo & Roll-Up Factory (Zaxira)"),
        ("sp-polygraphy-uz-backup-7", "polygraphy", "Silk Road Corporate Merch & Print (Zaxira)"),
    ):
        db.add(m.ServicePartner(id=sp_id, vendor_type=vtype, name=sp_name, city="Respublika bo‘ylab", is_active=1, data_source="demo"))


def reset_and_seed() -> None:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        load(db, data)
        db.commit()


def reset_data() -> None:
    """Jonli reset: jadvallarni o'chirmasdan, BITTA tranzaksiyada tozalab qayta yuklaydi (o'qiyotganlar ko'rmaydi
    yarim holatni). Hamkorlarning telegram_chat_id ulanishlari saqlanadi."""
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    Base.metadata.create_all(engine)
    models = (m.Venue, m.PartnerHotel, m.Addon, m.ServicePartner)
    with SessionLocal() as db:
        links = {mod: {r.id: r.telegram_chat_id for r in db.query(mod) if r.telegram_chat_id is not None} for mod in models}
        for table in reversed(Base.metadata.sorted_tables):
            if table.name in ("users", "partner_memberships"):  # hisoblar demo ma'lumot emas: reset ularni o'chirmaydi
                continue
            db.execute(table.delete())
        load(db, data)
        db.flush()
        for mod, ids in links.items():
            for ent_id, chat in ids.items():
                ent = db.get(mod, ent_id)
                if ent is not None:
                    ent.telegram_chat_id = chat
        db.commit()


def _is_empty() -> bool:
    with SessionLocal() as db:
        from sqlalchemy import inspect
        return "venues" not in inspect(engine).get_table_names() or db.query(m.Venue).count() == 0


if __name__ == "__main__":
    import sys

    from .migrate import ensure_schema

    if "--force-reset" in sys.argv:  # XAVFLI: hamma jadvalni o'chiradi (foydalanuvchilar, bronlar, hamkor ulanishlari)
        reset_and_seed()
        print("BAZA TO'LIQ QAYTA YARATILDI (--force-reset)")
    else:
        print(ensure_schema())
        if _is_empty():
            with SessionLocal() as db:
                load(db, json.loads(DATA_FILE.read_text(encoding="utf-8")))
                db.commit()
            print("demo ma'lumot yuklandi")
        else:
            print("baza bo'sh emas: ma'lumotga TEGILMADI (tozalash uchun: POST /api/demo/reset yoki --force-reset)")
    with SessionLocal() as db:
        for model in (m.Region, m.Venue, m.PartnerHotel, m.Addon, m.Booking, m.BookingDispatch, m.VenueCalendar):
            print(f"{model.__tablename__}: {db.query(model).count()}")
