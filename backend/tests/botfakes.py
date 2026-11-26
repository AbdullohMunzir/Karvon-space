from types import SimpleNamespace

from sqlalchemy import delete, select

from app import models as m
from app.database import SessionLocal

DEMO = {
    "venue_id": "v-far-1", "org_name": "Silk Road Consulting Group MChJ", "org_inn": "309482715",
    "start_day": 16, "duration_days": 2, "addon_ids": ["a-far-travel"], "room_block_override": 180,
    "expo_config": {"std_booths_3x3": 20, "vip_booths_6x3": 4, "setup_days": 1},
}
# chat_id lar: zal 1001, mehmonxona 1002, transfer 1004
LINKS = {m.Venue: {"v-far-1": 1001}, m.PartnerHotel: {"ph-far-0": 1002}, m.Addon: {"a-far-travel": 1004}}


def link_demo_partners():
    with SessionLocal() as db:
        for model, ids in LINKS.items():
            for i, chat in ids.items():
                obj = db.get(model, i)
                if obj is not None:
                    obj.telegram_chat_id = chat
        db.commit()


def add_split_hotels_and_backups(include_backups: bool = True, link_chats: bool = False):
    """Ko'p mehmonxonali Split Room Block va 1-bosqich zaxira testlari uchun izolyatsiyalangan minimal muhit."""
    with SessionLocal() as db:
        # Minimal 3-mehmonxona / 1-zal / 1-zaxira test stsenariysi uchun qo'shimcha Farg'ona zaxiralarini vaqtincha tozalash
        extra_hids = [f"ph-far-{i}" for i in range(3, 12)]
        db.execute(delete(m.HotelInventory).where(m.HotelInventory.hotel_id.in_(extra_hids)))
        db.execute(delete(m.PartnerHotel).where(m.PartnerHotel.id.in_(extra_hids)))
        extra_vids = [f"v-far-{i}" for i in range(2, 12)]
        db.execute(delete(m.VenueCalendar).where(m.VenueCalendar.venue_id.in_(extra_vids)))
        db.execute(delete(m.Venue).where(m.Venue.id.in_(extra_vids)))
        db.execute(
            delete(m.Addon).where(
                m.Addon.venue_id == "v-far-1",
                m.Addon.id.like("%-backup-%"),
            )
        )
        ph0 = db.get(m.PartnerHotel, "ph-far-0")
        if ph0 is not None:
            ph0.total_rooms = 110
            if link_chats:
                ph0.telegram_chat_id = 1002
        v_far = db.get(m.Venue, "v-far-1")
        if v_far is not None:
            v_far.base_rooms = 110
        extras = [
            ("ph-far-1", "Asia Fergana Partner Hotel", 1.4, 45, 400_000),
            ("ph-far-2", "Grand Fergana Boutique", 2.1, 60, 380_000),
        ]
        for hid, hname, dist, rooms, price in extras:
            existing_h = db.get(m.PartnerHotel, hid)
            if existing_h is None:
                db.add(
                    m.PartnerHotel(
                        id=hid,
                        region_key="fargona",
                        near_venue_id="v-far-1",
                        name=hname,
                        distance_km=dist,
                        total_rooms=rooms,
                        price_per_room_night=price,
                        telegram_chat_id=1002 if link_chats else None,
                    )
                )
                db.flush()
                for day in range(1, 32):
                    db.add(m.HotelInventory(hotel_id=hid, event_date=f"2026-12-{day:02d}", rooms_held=0))
            else:
                existing_h.name = hname
                existing_h.distance_km = dist
                existing_h.total_rooms = rooms
                existing_h.price_per_room_night = price
                if link_chats:
                    existing_h.telegram_chat_id = 1002
        if include_backups:
            backup_addons = [
                ("a-far-rooms", "hotel", "Xonalar bloki", "40 ta xona (Asia Fergana Hotel, 1 kecha)", "Asia Fergana Hotel", 19_500_000, 0, None),
                ("a-far-expo", "expo_av", "Ko‘rgazma stendlari", "25 ta standart modulli stend + elektr/yoritish", "Vodiy Expo Service", 12_000_000, 0, 1003),
                ("a-far-expo-backup", "expo_av", "Ko‘rgazma stendlari", "25 ta standart modulli stend + elektr/yoritish", "Farg‘ona ProAV Reserve (Zaxira)", 12_400_000, 1, 1006),
                ("a-far-travel-backup", "catering_transfer", "Transfer & Keytering", "3 ta biznes mikroavtobus + 2× Kofe-breyk + Marg‘ilon tur", "Farg‘ona Express Logistics (Zaxira)", 8_200_000, 1, 1005),
            ]
            for aid, vt, cat, nm, prov, pr, bkp, chat in backup_addons:
                existing_a = db.get(m.Addon, aid)
                if existing_a is None:
                    db.add(
                        m.Addon(
                            id=aid,
                            venue_id="v-far-1",
                            vendor_type=vt,
                            category=cat,
                            name=nm,
                            provider_name=prov,
                            price_per_day=pr,
                            is_backup=bkp,
                            telegram_chat_id=chat if link_chats else None,
                        )
                    )
                else:
                    existing_a.vendor_type = vt
                    existing_a.category = cat
                    existing_a.name = nm
                    existing_a.provider_name = prov
                    existing_a.price_per_day = pr
                    existing_a.is_backup = bkp
                    if link_chats:
                        existing_a.telegram_chat_id = chat
        db.commit()


class FakeBot:
    def __init__(self):
        self.sent, self.edits, self.fail_chats, self._id = [], [], set(), 100

    async def send_message(self, chat_id, text, reply_markup=None):
        if chat_id in self.fail_chats:
            raise RuntimeError("Forbidden: bot was blocked by the user")
        self._id += 1
        self.sent.append(SimpleNamespace(chat_id=chat_id, text=text, markup=reply_markup, message_id=self._id))
        return SimpleNamespace(message_id=self._id)

    async def edit_message_reply_markup(self, chat_id, message_id, reply_markup=None):
        self.edits.append((chat_id, message_id, reply_markup))

    def to(self, chat):
        return [s for s in self.sent if s.chat_id == chat]


def booking_status(bid):
    with SessionLocal() as db:
        return db.get(m.Booking, bid).status


def stored_message_ids():
    with SessionLocal() as db:
        return {d.id: d.telegram_message_id for d in db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id == "KRV-2026-842"))}


class MenuBot:
    """configure_menu uchun: set_chat_menu_button chaqiruvini yozib oladi."""
    def __init__(self, fail=False):
        self.calls, self.fail = [], fail

    async def set_chat_menu_button(self, menu_button):
        if self.fail:
            raise RuntimeError("telegram down")
        self.calls.append(menu_button)
