"""1-bosqich tekshiruvi: python test_step1.py  (PostgreSQL ishlab turishi kerak)"""
import sys
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.database import SessionLocal
from app.seed import reset_and_seed
from app import models as m

reset_and_seed()
ok = True
def check(name, cond):
    global ok
    print(("PASS" if cond else "FAIL"), name)
    ok &= bool(cond)

def rejects(db, obj):
    db.add(obj)
    try:
        db.commit(); return False
    except IntegrityError:
        db.rollback(); return True

with SessionLocal() as db:
    check("14 hudud", db.query(m.Region).count() == 14)
    check("hamma hududda poligon", db.query(m.Region).filter(m.Region.polygon_svg.is_(None)).count() == 0)
    check("15 maydon", db.query(m.Venue).count() == 15)
    check("mehmonxona fondi jami 4055 xona", db.scalar(select(func.sum(m.PartnerHotel.total_rooms))) == 4055)
    check("v-far-1: 110/45/60", [h.total_rooms for h in db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.near_venue_id == "v-far-1").order_by(m.PartnerHotel.distance_km))] == [110, 45, 60])
    check("v-tsh-1 shahar kvotasi 180+140+120 = 440", db.scalar(select(func.sum(m.PartnerHotel.total_rooms)).where(m.PartnerHotel.near_venue_id == "v-tsh-1")) == 440)
    check("zaxira xizmatlar mavjud (a-far-travel-backup)", (b := db.get(m.Addon, "a-far-travel-backup")) is not None and b.is_backup == 1 and b.price_per_day == 8_200_000)
    check("31 kun x 15 maydon kalendar", db.query(m.VenueCalendar).count() == 15 * 31)
    check("v-far-1 band kunlar", sorted(int(c.event_date[-2:]) for c in db.query(m.VenueCalendar).filter_by(venue_id="v-far-1", status="booked")) == [1, 7, 13, 14, 20, 27, 29])
    check("2 ta pending bron (maydon egasi '2')", db.query(m.Booking).filter(m.Booking.status.in_(["pending", "partial"])).count() == 2)
    check("pending kunlar bronga bog'langan", db.query(m.VenueCalendar).filter_by(status="pending").filter(m.VenueCalendar.booking_id.is_(None)).count() == 0)
    check("12 dispatch", db.query(m.BookingDispatch).count() == 12)
    check("hamma yozuv demo", all(x.data_source == "demo" for x in db.query(m.Venue)))
    check("UNIQUE: bir sanaga 2-yozuv rad etiladi", rejects(db, m.VenueCalendar(venue_id="v-far-1", event_date="2026-12-16", status="pending")))
    check("CHECK: noto'g'ri status rad etiladi", rejects(db, m.VenueCalendar(venue_id="v-far-1", event_date="2026-12-32", status="xxx")))
sys.exit(0 if ok else 1)
