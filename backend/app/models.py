"""KARVON DB modellari. Nomlar 00-Umumiy-Loyiha-Hujjati.md bilan bir xil (snake_case).

Pul: butun son, so'mda. Sana: 'YYYY-MM-DD' matn.
`data_source`: 'demo' | 'verified' — demo ma'lumot real hamkor deb ko'rsatilmasligi uchun.
"""
from sqlalchemy import BigInteger, CheckConstraint, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base

BigInt = BigInteger().with_variant(Integer, "sqlite")


class User(Base):
    """Tashkilotchi, veb-hamkor yoki administrator. Telegram hamkorlari chat_id + Mini App orqali ham kiradi."""
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # har doim kichik harfda saqlanadi
    password_hash: Mapped[str] = mapped_column(String)            # argon2id; ochiq parol hech qachon saqlanmaydi
    full_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(20))
    org_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    org_inn: Mapped[str | None] = mapped_column(String(20), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    token_version: Mapped[int] = mapped_column(Integer, default=1)
    is_active: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[str] = mapped_column(String)
    last_login_at: Mapped[str | None] = mapped_column(String, nullable=True)
    __table_args__ = (CheckConstraint("role IN ('organizer','partner','admin')", name="ck_users_role"),)


class PartnerMembership(Base):
    """Veb-hamkor foydalanuvchisini aniq zal, mehmonxona yoki xizmatga bog'laydi (qat'iy izolyatsiya)."""
    __tablename__ = "partner_memberships"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    entity_kind: Mapped[str] = mapped_column(String(16))  # 'venue' | 'hotel' | 'addon'
    entity_id: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("entity_kind IN ('venue','hotel','addon')", name="ck_partner_memberships_kind"),
        UniqueConstraint("user_id", "entity_kind", "entity_id", name="uq_partner_membership"),
        Index("ix_partner_memberships_user", "user_id"),
        Index("ix_partner_memberships_entity", "entity_kind", "entity_id"),
    )


class Region(Base):
    __tablename__ = "regions"
    key: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    map_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    map_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    polygon_svg: Mapped[str | None] = mapped_column(Text, nullable=True)
    map_json: Mapped[str | None] = mapped_column(Text, nullable=True)


class Venue(Base):
    __tablename__ = "venues"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    city: Mapped[str] = mapped_column(String)
    region_key: Mapped[str] = mapped_column(ForeignKey("regions.key"))
    address: Mapped[str | None] = mapped_column(String, nullable=True)
    arch_type: Mapped[str] = mapped_column(String)
    arch_label: Mapped[str] = mapped_column(String)
    capacity: Mapped[int] = mapped_column(Integer)
    expo_sqm: Mapped[int] = mapped_column(Integer)
    max_kw: Mapped[int] = mapped_column(Integer)
    base_rooms: Mapped[int] = mapped_column(Integer)
    price_per_day: Mapped[int] = mapped_column(BigInt)  # QQSsiz
    formats_json: Mapped[str] = mapped_column(Text, default="[]")
    specs_json: Mapped[str] = mapped_column(Text, default="{}")
    palette_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    featured: Mapped[int] = mapped_column(Integer, default=0)
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    data_source: Mapped[str] = mapped_column(String, default="demo")
    __table_args__ = (
        CheckConstraint("arch_type IN ('congress','expo','hotel','resort')"),
        Index("ix_venues_region_key", "region_key"),
    )


class PartnerHotel(Base):
    __tablename__ = "partner_hotels"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    region_key: Mapped[str] = mapped_column(ForeignKey("regions.key"))
    near_venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    name: Mapped[str] = mapped_column(String)
    distance_km: Mapped[float] = mapped_column(Float)
    total_rooms: Mapped[int] = mapped_column(Integer)
    price_per_room_night: Mapped[int] = mapped_column(BigInt)
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    data_source: Mapped[str] = mapped_column(String, default="demo")
    __table_args__ = (Index("ix_partner_hotels_near_venue", "near_venue_id"),)


class HotelInventory(Base):
    """Sana bo'yicha mehmonxona inventari."""
    __tablename__ = "hotel_inventory"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    hotel_id: Mapped[str] = mapped_column(ForeignKey("partner_hotels.id"))
    event_date: Mapped[str] = mapped_column(String)
    rooms_held: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        UniqueConstraint("hotel_id", "event_date"),
        CheckConstraint("rooms_held >= 0"),
    )


class Addon(Base):
    __tablename__ = "addons"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    vendor_type: Mapped[str] = mapped_column(String)
    category: Mapped[str] = mapped_column(String)
    name: Mapped[str] = mapped_column(String)
    provider_name: Mapped[str] = mapped_column(String)
    price_per_day: Mapped[int] = mapped_column(BigInt)
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    is_backup: Mapped[int] = mapped_column(Integer, default=0)
    data_source: Mapped[str] = mapped_column(String, default="demo")
    __table_args__ = (
        CheckConstraint(
            "vendor_type IN ('hotel','expo_av','catering','transport','catering_transfer')",
            name="ck_addons_vendor_type",
        ),
        Index("ix_addons_venue", "venue_id"),
    )


class Booking(Base):
    __tablename__ = "bookings"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    venue_id: Mapped[str | None] = mapped_column(ForeignKey("venues.id"), nullable=True)
    event_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    delegates: Mapped[int] = mapped_column(Integer, default=0)
    org_name: Mapped[str] = mapped_column(String)
    org_inn: Mapped[str] = mapped_column(String)
    date_start: Mapped[str] = mapped_column(String)
    duration_days: Mapped[int] = mapped_column(Integer, default=1)
    time_slot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    with_host: Mapped[int] = mapped_column(Integer, default=0)
    volunteers_count: Mapped[int] = mapped_column(Integer, default=0)
    polygraphy_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    setup_days: Mapped[int] = mapped_column(Integer, default=0)
    is_route: Mapped[int] = mapped_column(Integer, default=0)
    route_stops_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    subtotal: Mapped[int] = mapped_column(BigInt)
    vat_amount: Mapped[int] = mapped_column(BigInt)
    total_price: Mapped[int] = mapped_column(BigInt)
    platform_commission: Mapped[int] = mapped_column(BigInt)
    contract_hash: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String)
    hold_type: Mapped[str] = mapped_column(String(20), default="standard")  # 'standard' | 'soft_hold'
    space_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    pricing_rule_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    cancellation_terms: Mapped[str] = mapped_column(String(40), default="flexible_30d")
    created_at: Mapped[str] = mapped_column(String)
    expires_at: Mapped[str | None] = mapped_column(String, nullable=True)
    cancelled_at: Mapped[str | None] = mapped_column(String, nullable=True)
    cancel_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','approved','partial','rejected','cancelled','expired')",
            name="ck_bookings_status",
        ),
        Index("ix_bookings_user", "user_id"),
        Index("ix_bookings_status_expires", "status", "expires_at"),
    )


class VenueCalendar(Base):
    __tablename__ = "venue_calendar"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    event_date: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String)
    booking_id: Mapped[str | None] = mapped_column(ForeignKey("bookings.id"), nullable=True)
    __table_args__ = (
        UniqueConstraint("venue_id", "event_date"),
        CheckConstraint("status IN ('free','pending','booked')"),
    )


class BookingDispatch(Base):
    __tablename__ = "booking_dispatches"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    venue_id: Mapped[str | None] = mapped_column(String, nullable=True)
    vendor_type: Mapped[str] = mapped_column(String)
    vendor_name: Mapped[str] = mapped_column(String)
    payload_summary: Mapped[str] = mapped_column(Text)
    amount: Mapped[int] = mapped_column(BigInt)
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    status: Mapped[str] = mapped_column(String)
    reassigned_to_id: Mapped[str | None] = mapped_column(String, nullable=True)
    source_addon_id: Mapped[str | None] = mapped_column(String, nullable=True)
    source_hotel_id: Mapped[str | None] = mapped_column(String, nullable=True)
    is_backup: Mapped[int] = mapped_column(Integer, default=0)
    telegram_message_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    fixed_price: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        CheckConstraint(
            "vendor_type IN ('venue','hotel','catering','transport','catering_transfer','expo_av','volunteers','polygraphy')",
            name="ck_dispatches_vendor_type",
        ),
        CheckConstraint("status IN ('pending','approved','rejected','reassigned')"),
        Index("ix_dispatches_booking", "booking_id"),
        Index("ix_dispatches_chat_status", "telegram_chat_id", "status"),
    )


class RoomHold(Base):
    """Bron band qilgan xonalar (kecha bo'yicha). Bron rad etilganda/bekor bo'lganda aynan shu miqdor qaytariladi."""
    __tablename__ = "room_holds"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    hotel_id: Mapped[str] = mapped_column(ForeignKey("partner_hotels.id"))
    event_date: Mapped[str] = mapped_column(String)
    rooms: Mapped[int] = mapped_column(Integer)
    __table_args__ = (CheckConstraint("rooms > 0"), Index("ix_room_holds_booking", "booking_id"))


class BookingEvent(Base):
    """Bron bo'yicha xronologik audit tarixi (timeline)."""
    __tablename__ = "booking_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    actor_type: Mapped[str] = mapped_column(String(20))  # 'organizer' | 'partner' | 'admin' | 'system'
    actor_label: Mapped[str] = mapped_column(String(140))
    event_type: Mapped[str] = mapped_column(String(48))
    title: Mapped[str] = mapped_column(String(220))
    detail: Mapped[str] = mapped_column(Text, default="")
    tone: Mapped[str] = mapped_column(String(20), default="neutral")
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (Index("ix_booking_events_booking", "booking_id"),)


class Notification(Base):
    """Foydalanuvchi bildirishnomalari (tashkilotchi, hamkor, admin)."""
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    booking_id: Mapped[str | None] = mapped_column(ForeignKey("bookings.id"), nullable=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    tone: Mapped[str] = mapped_column(String(20), default="neutral")
    is_read: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (Index("ix_notifications_user_read", "user_id", "is_read"),)


class Counter(Base):
    """Atomik hisoblagichlar (bron va hisob-faktura raqamlari)."""
    __tablename__ = "counters"
    name: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[int] = mapped_column(Integer)


class Invoice(Base):
    """B2B hisob-faktura (bank o'tkazmasi / Payme / Click / Uzum)."""
    __tablename__ = "invoices"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # INV-2026-001
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"), unique=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    org_name: Mapped[str] = mapped_column(String(200))
    org_inn: Mapped[str] = mapped_column(String(20))
    subtotal: Mapped[int] = mapped_column(BigInt)
    vat_amount: Mapped[int] = mapped_column(BigInt)
    total_amount: Mapped[int] = mapped_column(BigInt)
    paid_amount: Mapped[int] = mapped_column(BigInt, default=0)
    status: Mapped[str] = mapped_column(String(24), default="issued")
    due_at: Mapped[str] = mapped_column(String)
    paid_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint(
            "status IN ('issued','partially_paid','paid','cancelled','refunded')",
            name="ck_invoices_status",
        ),
        CheckConstraint("paid_amount >= 0 AND paid_amount <= total_amount", name="ck_invoices_paid_bounds"),
        Index("ix_invoices_user", "user_id"),
        Index("ix_invoices_status", "status"),
    )


class Payment(Base):
    """Idempotent to'lov yozuvi (`external_ref` noyob — qayta kelgan webhook ikki marta yozilmaydi)."""
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[str] = mapped_column(ForeignKey("invoices.id"))
    provider: Mapped[str] = mapped_column(String(24))  # 'bank_transfer' | 'payme' | 'click' | 'uzum'
    external_ref: Mapped[str] = mapped_column(String(128), unique=True)
    amount: Mapped[int] = mapped_column(BigInt)
    status: Mapped[str] = mapped_column(String(20), default="succeeded")
    recorded_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("provider IN ('bank_transfer','payme','click','uzum')", name="ck_payments_provider"),
        CheckConstraint("status IN ('succeeded','refunded','failed')", name="ck_payments_status"),
        CheckConstraint("amount > 0", name="ck_payments_amount"),
        Index("ix_payments_invoice", "invoice_id"),
    )


class PartnerPayout(Base):
    """Hamkorlarga to'lanadigan ulush (pilot davrida 0% komissiya; keyingi bosqichda sozlanadigan stavka)."""
    __tablename__ = "partner_payouts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    dispatch_id: Mapped[str] = mapped_column(ForeignKey("booking_dispatches.id"), unique=True)
    vendor_type: Mapped[str] = mapped_column(String(24))
    vendor_name: Mapped[str] = mapped_column(String(200))
    gross_amount: Mapped[int] = mapped_column(BigInt)
    commission_rate: Mapped[float] = mapped_column(Float, default=0.0)
    commission_amount: Mapped[int] = mapped_column(BigInt)
    net_amount: Mapped[int] = mapped_column(BigInt)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    payment_ref: Mapped[str | None] = mapped_column(String(128), nullable=True)
    paid_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("status IN ('pending','scheduled','paid')", name="ck_payouts_status"),
        CheckConstraint("gross_amount >= 0 AND commission_amount >= 0 AND net_amount >= 0", name="ck_payouts_amounts"),
        Index("ix_payouts_booking", "booking_id"),
        Index("ix_payouts_status", "status"),
    )


class VenueMedia(Base):
    """Maydon haqiqiy rasmlari, zal sxemalari (PDF/JPG/WEBP) va taqdimot fayllari."""
    __tablename__ = "venue_media"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    kind: Mapped[str] = mapped_column(String(20), default="photo")  # 'photo' | 'floorplan' | 'brochure'
    title: Mapped[str] = mapped_column(String(160), default="")
    file_key: Mapped[str] = mapped_column(String(255), unique=True)
    url: Mapped[str] = mapped_column(String(300))
    content_type: Mapped[str] = mapped_column(String(80))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    is_cover: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("kind IN ('photo','floorplan','brochure')", name="ck_venue_media_kind"),
        Index("ix_venue_media_venue", "venue_id"),
    )


class PartnerApplication(Base):
    """Yangi zal/mehmonxona/DMC ning hamkor bo'lish arizasi (saytdan -> Admin tasdig'i)."""
    __tablename__ = "partner_applications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    applicant_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str] = mapped_column(String(40))
    company_name: Mapped[str] = mapped_column(String(200))
    org_inn: Mapped[str] = mapped_column(String(20))
    entity_kind: Mapped[str] = mapped_column(String(16))  # 'venue' | 'hotel' | 'addon'
    region_key: Mapped[str] = mapped_column(ForeignKey("regions.key"))
    city: Mapped[str] = mapped_column(String(80))
    entity_name: Mapped[str] = mapped_column(String(200))
    capacity: Mapped[int] = mapped_column(Integer, default=0)
    base_rooms: Mapped[int] = mapped_column(Integer, default=0)
    price_per_day: Mapped[int] = mapped_column(BigInt, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")
    reviewed_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    review_note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_entity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    reviewed_at: Mapped[str | None] = mapped_column(String, nullable=True)
    __table_args__ = (
        CheckConstraint("entity_kind IN ('venue','hotel','addon')", name="ck_partner_apps_kind"),
        CheckConstraint("status IN ('pending','approved','rejected')", name="ck_partner_apps_status"),
        Index("ix_partner_apps_status", "status"),
    )


class PasswordResetToken(Base):
    """Bir martalik parol tiklash tokeni (bazada FAQAT SHA-256 xeshi saqlanadi)."""
    __tablename__ = "password_reset_tokens"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[str] = mapped_column(String)
    used_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (Index("ix_reset_tokens_user", "user_id"),)


class VenueSpace(Base):
    """Majmua ichidagi zallar va bo'linadigan seksiyalar (Grand Ballroom -> A/B) hamda texnik pasport."""
    __tablename__ = "venue_spaces"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    parent_space_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(160))
    space_kind: Mapped[str] = mapped_column(String(24), default="hall")  # 'hall'|'sub_hall'|'breakout'|'pavilion'
    theater_cap: Mapped[int] = mapped_column(Integer, default=0)
    classroom_cap: Mapped[int] = mapped_column(Integer, default=0)
    u_shape_cap: Mapped[int] = mapped_column(Integer, default=0)
    banquet_cap: Mapped[int] = mapped_column(Integer, default=0)
    cocktail_cap: Mapped[int] = mapped_column(Integer, default=0)
    area_sqm: Mapped[int] = mapped_column(Integer, default=0)
    ceiling_height_m: Mapped[float] = mapped_column(Float, default=4.5)
    max_kw: Mapped[int] = mapped_column(Integer, default=50)
    freight_door_cm: Mapped[str] = mapped_column(String(40), default="220x240")
    wifi_mbps: Mapped[int] = mapped_column(Integer, default=300)
    parking_spots: Mapped[int] = mapped_column(Integer, default=50)
    halal_certified: Mapped[int] = mapped_column(Integer, default=1)
    price_per_day: Mapped[int] = mapped_column(BigInt)
    half_day_price: Mapped[int] = mapped_column(BigInt, default=0)
    minimum_spend_fb: Mapped[int] = mapped_column(BigInt, default=0)
    is_active: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("space_kind IN ('hall','sub_hall','breakout','pavilion','outdoor')", name="ck_venue_spaces_kind"),
        Index("ix_venue_spaces_venue", "venue_id"),
    )


class VenuePricingRule(Base):
    """Mavsumiy, ko'p kunlik, Hot Date va minimum F&B narx qoidalari."""
    __tablename__ = "venue_pricing_rules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    name: Mapped[str] = mapped_column(String(120))
    rule_type: Mapped[str] = mapped_column(String(32))  # 'seasonal'|'multi_day_discount'|'hot_date'|'minimum_spend'
    date_from: Mapped[str | None] = mapped_column(String(10), nullable=True)
    date_to: Mapped[str | None] = mapped_column(String(10), nullable=True)
    min_days: Mapped[int] = mapped_column(Integer, default=1)
    multiplier: Mapped[float] = mapped_column(Float, default=1.0)
    fixed_override: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    minimum_spend_amount: Mapped[int] = mapped_column(BigInt, default=0)
    is_active: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint(
            "rule_type IN ('seasonal','multi_day_discount','hot_date','minimum_spend','night_setup')",
            name="ck_pricing_rules_type",
        ),
        Index("ix_pricing_rules_venue", "venue_id"),
    )


class Proposal(Base):
    """2-4 ta zal taqqoslash taklifi va ro'yxatdan o'tmagan CFO uchun ulashish havolasi."""
    __tablename__ = "proposals"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    share_token: Mapped[str] = mapped_column(String(64), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    org_name: Mapped[str] = mapped_column(String(200))
    org_inn: Mapped[str] = mapped_column(String(20))
    event_format: Mapped[str] = mapped_column(String(60), default="Konferensiya & Forum")
    delegates: Mapped[int] = mapped_column(Integer, default=100)
    status: Mapped[str] = mapped_column(String(24), default="draft")
    selected_option_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cfo_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    cfo_decision_note: Mapped[str | None] = mapped_column(String(400), nullable=True)
    decided_at: Mapped[str | None] = mapped_column(String, nullable=True)
    converted_booking_id: Mapped[str | None] = mapped_column(String, nullable=True)
    expires_at: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft','shared','approved','changes_requested','converted','expired')",
            name="ck_proposals_status",
        ),
        Index("ix_proposals_user", "user_id"),
    )


class ProposalOption(Base):
    """Taqqoslash taklifidagi alohida maydon varianti (A/B/C/D)."""
    __tablename__ = "proposal_options"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    proposal_id: Mapped[str] = mapped_column(ForeignKey("proposals.id"))
    venue_id: Mapped[str] = mapped_column(ForeignKey("venues.id"))
    space_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    label: Mapped[str] = mapped_column(String(80))
    date_start: Mapped[str] = mapped_column(String(10))
    duration_days: Mapped[int] = mapped_column(Integer, default=1)
    setup_days: Mapped[int] = mapped_column(Integer, default=0)
    required_rooms: Mapped[int] = mapped_column(Integer, default=0)
    subtotal: Mapped[int] = mapped_column(BigInt)
    vat_amount: Mapped[int] = mapped_column(BigInt)
    total_price: Mapped[int] = mapped_column(BigInt)
    per_delegate_cost: Mapped[int] = mapped_column(BigInt, default=0)
    snapshot_json: Mapped[str] = mapped_column(Text, default="{}")
    __table_args__ = (Index("ix_proposal_options_prop", "proposal_id"),)


class DispatchCounterOffer(Base):
    """Hamkor tomonidan berilgan muqobil sana, zal yoki narx qarshi taklifi."""
    __tablename__ = "dispatch_counter_offers"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dispatch_id: Mapped[str] = mapped_column(ForeignKey("booking_dispatches.id"))
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    partner_actor_label: Mapped[str] = mapped_column(String(120))
    proposed_date_start: Mapped[str | None] = mapped_column(String(10), nullable=True)
    proposed_space_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    proposed_amount: Mapped[int] = mapped_column(BigInt)
    note: Mapped[str] = mapped_column(String(400), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")
    created_at: Mapped[str] = mapped_column(String)
    resolved_at: Mapped[str | None] = mapped_column(String, nullable=True)
    __table_args__ = (
        CheckConstraint("status IN ('pending','accepted','declined')", name="ck_counter_offers_status"),
        CheckConstraint("proposed_amount > 0", name="ck_counter_offers_amount"),
        Index("ix_counter_offers_booking", "booking_id"),
        Index("ix_counter_offers_dispatch", "dispatch_id"),
    )


class OrganizationMember(Base):
    """Bitta STIR (INN) ostidagi ko'p rolli korporativ/agentlik a'zolari va tasdiqlash limiti."""
    __tablename__ = "organization_members"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_inn: Mapped[str] = mapped_column(String(20))
    org_name: Mapped[str] = mapped_column(String(200))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    org_role: Mapped[str] = mapped_column(String(24))  # 'planner'|'legal'|'cfo'|'accountant'|'agency_admin'
    approval_limit: Mapped[int] = mapped_column(BigInt, default=0)
    is_agency: Mapped[int] = mapped_column(Integer, default=0)
    agency_markup_pct: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint(
            "org_role IN ('planner','legal','cfo','accountant','agency_admin')",
            name="ck_org_members_role",
        ),
        UniqueConstraint("org_inn", "user_id", name="uq_org_member_user"),
        Index("ix_org_members_inn", "org_inn"),
        Index("ix_org_members_user", "user_id"),
    )


class PaymentMilestone(Base):
    """Bosqichli B2B to'lov jadvali (30% Depozit / 50% Tadbirdan oldin / 20% Yakuniy)."""
    __tablename__ = "payment_milestones"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[str] = mapped_column(ForeignKey("invoices.id"))
    seq: Mapped[int] = mapped_column(Integer)
    label: Mapped[str] = mapped_column(String(80))
    percent: Mapped[int] = mapped_column(Integer)
    amount: Mapped[int] = mapped_column(BigInt)
    due_at: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    paid_at: Mapped[str | None] = mapped_column(String, nullable=True)
    __table_args__ = (
        CheckConstraint("status IN ('pending','paid','waived')", name="ck_milestones_status"),
        CheckConstraint("amount >= 0 AND percent >= 0 AND percent <= 100", name="ck_milestones_bounds"),
        UniqueConstraint("invoice_id", "seq", name="uq_milestone_invoice_seq"),
        Index("ix_milestones_invoice", "invoice_id"),
    )


class BookingChangeOrder(Base):
    """Bron qilingandan keyingi qo'shimcha kelishuv (+xona, +xizmat -> delta hisob-faktura)."""
    __tablename__ = "booking_change_orders"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    requested_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(200))
    extra_rooms: Mapped[int] = mapped_column(Integer, default=0)
    extra_addon_amount: Mapped[int] = mapped_column(BigInt, default=0)
    delta_subtotal: Mapped[int] = mapped_column(BigInt)
    delta_vat: Mapped[int] = mapped_column(BigInt)
    delta_total: Mapped[int] = mapped_column(BigInt)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    created_at: Mapped[str] = mapped_column(String)
    resolved_at: Mapped[str | None] = mapped_column(String, nullable=True)
    __table_args__ = (
        CheckConstraint("status IN ('pending','approved','rejected')", name="ck_change_orders_status"),
        Index("ix_change_orders_booking", "booking_id"),
    )


class RoomingGuest(Base):
    """Delegatlar Rooming List va hamkor mehmonxonalarga avtomatik taqsimlangan manifest."""
    __tablename__ = "rooming_guests"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"))
    hotel_id: Mapped[str | None] = mapped_column(ForeignKey("partner_hotels.id"), nullable=True)
    full_name: Mapped[str] = mapped_column(String(160))
    passport_masked: Mapped[str] = mapped_column(String(40), default="")
    room_type: Mapped[str] = mapped_column(String(20), default="single")  # 'single'|'twin'|'vip'
    dietary: Mapped[str] = mapped_column(String(30), default="standard")  # 'standard'|'halal'|'vegetarian'
    check_in: Mapped[str] = mapped_column(String(10))
    check_out: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[str] = mapped_column(String)
    __table_args__ = (
        CheckConstraint("room_type IN ('single','twin','vip')", name="ck_rooming_type"),
        Index("ix_rooming_booking", "booking_id"),
        Index("ix_rooming_hotel", "hotel_id"),
    )


class ServicePartner(Base):
    """Maxsus tadbir hamkorlari (xususiy volontyorlar markazi, poligrafiya studiyasi)."""
    __tablename__ = "service_partners"
    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    vendor_type: Mapped[str] = mapped_column(String(24))
    name: Mapped[str] = mapped_column(String(160))
    city: Mapped[str] = mapped_column(String(80), default="Toshkent / Respublika")
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInt, nullable=True)
    is_active: Mapped[int] = mapped_column(Integer, default=1)
    data_source: Mapped[str] = mapped_column(String, default="demo")
    __table_args__ = (
        CheckConstraint("vendor_type IN ('volunteers','polygraphy')", name="ck_service_partners_type"),
    )
