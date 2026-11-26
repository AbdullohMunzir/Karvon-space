"""Pydantic javob va so'rov shartnomalari (00-hujjat + Pilot Core kengaytmalari). Maydonlar snake_case."""
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class VenueListItem(BaseModel):
    id: str
    name: str
    city: str
    region_key: str
    arch_type: str
    arch_label: str
    capacity: int
    expo_sqm: int
    max_kw: int
    base_rooms: int
    city_pool_rooms: int
    price_per_day: int
    next_free_day: int | None
    formats: list[str]
    data_source: str
    featured: bool = False


class VenueListResponse(BaseModel):
    total_regions: int
    total_venues: int
    total_rooms: int
    items: list[VenueListItem]


class AddonOut(BaseModel):
    id: str
    vendor_type: str
    category: str
    name: str
    provider_name: str
    price_per_day: int


class PartnerHotelOut(BaseModel):
    id: str
    name: str
    distance_km: float
    total_rooms: int
    price_per_room_night: int


class VenueDetail(VenueListItem):
    address: str | None
    specs: dict
    booked_days: list[int]
    pending_days: list[int]
    addons: list[AddonOut]
    partner_hotels: list[PartnerHotelOut]


# ---- Real Kalendar ----
class CalendarDayOut(BaseModel):
    date: str
    day: int
    status: Literal["free", "pending", "booked"]
    booking_id: str | None
    manual_block: bool


class VenueCalendarMonthOut(BaseModel):
    venue_id: str
    venue_name: str
    month: str
    price_per_day: int
    days: list[CalendarDayOut]


class CalendarDatePatch(BaseModel):
    date: str = Field(max_length=10)
    status: Literal["free", "booked"]


class CalendarDatePatchOut(BaseModel):
    venue_id: str
    date: str
    day: int
    status: Literal["free", "booked"]
    manual_block: bool


# ---- Split Room Block ----
class RoomBlockRequest(BaseModel):
    venue_id: str = Field(max_length=40)
    required_rooms: int = Field(ge=1, le=5000)
    nights: int = Field(ge=1, le=30)
    start_day: int | None = Field(default=None, ge=1, le=31)
    start_date: str | None = Field(default=None, max_length=10)


class RoomAllocation(BaseModel):
    hotel_id: str
    hotel_name: str
    rooms: int
    distance_km: float
    price_per_room_night: int
    subtotal: int


class RoomBlockResponse(BaseModel):
    required_rooms: int
    covered_rooms: int
    is_split: bool
    shortage: int
    allocations: list[RoomAllocation]
    total_room_block_cost: int
    nights: int
    availability_checked: bool
    warning: str | None
    availability_note: str


# ---- Ekspo SaaS ----
class ExpoRequest(BaseModel):
    venue_id: str = Field(max_length=40)
    std_booths_3x3: int = Field(ge=0, le=2000)
    vip_booths_6x3: int = Field(ge=0, le=2000)
    setup_days: int = Field(default=0, ge=0, le=2)


class ExpoResponse(BaseModel):
    std_booths_3x3: int
    vip_booths_6x3: int
    setup_days: int
    net_sqm: int
    used_sqm: int
    sqm_limit: int
    sqm_percent: float
    used_kw: float
    kw_limit: int
    kw_percent: float
    booth_cost: int
    setup_cost: int
    expo_cost: int
    is_valid: bool
    violations: list[str]
    message: str | None


# ---- Korporativ marshrut ----
EVENT_FORMATS = ("Konferensiya & Forum", "Ko‘rgazma & Ekspo", "Korporativ Sayohat & Retret")


class RouteRequest(BaseModel):
    regions: list[str] = Field(min_length=1, max_length=14)
    event_format: str = "Konferensiya & Forum"
    min_cap: int = Field(default=0, ge=0, le=100_000)
    delegates: int = Field(ge=1, le=100_000)
    start_day: int = Field(default=16, ge=1, le=31)
    duration_days: int = Field(default=1, ge=1, le=14)
    rooms_needed: int = Field(default=0, ge=0, le=5000)
    std_booths_3x3: int = Field(default=0, ge=0, le=2000)
    vip_booths_6x3: int = Field(default=0, ge=0, le=2000)
    preferred_venue_id: str | None = Field(default=None, max_length=40)


class RouteStop(BaseModel):
    step: int
    from_region_key: str
    from_name: str
    region_key: str
    region_name: str
    venue_id: str
    venue_name: str
    city: str
    leg_km: int
    travel_hours: float
    day: int | None
    end_day: int | None
    duration_days: int
    setup_days: int
    is_available: bool
    hall_cost: int
    room_block: RoomBlockResponse | None
    expo: ExpoResponse | None
    services_cost: int
    stop_total: int
    warnings: list[str]


class RouteResponse(BaseModel):
    stops: list[RouteStop]
    total_km: int
    delegates: int
    delegate_nights: int
    start_day: int | None
    end_day: int | None
    all_stops_available: bool
    subtotal: int
    vat_amount: int
    total_with_vat: int
    is_estimate: bool
    distance_note: str
    tax_note: str


# ---- Bron (Yakka + Ko'p shaharlik marshrut) ----
class ExpoConfig(BaseModel):
    std_booths_3x3: int = Field(default=0, ge=0, le=2000)
    vip_booths_6x3: int = Field(default=0, ge=0, le=2000)
    setup_days: int = Field(default=0, ge=0, le=2)


class VolunteersConfig(BaseModel):
    count: int = Field(default=0, ge=0, le=500)


class PolygraphyConfig(BaseModel):
    banner_count: int = Field(default=0, ge=0, le=100)
    rollup_count: int = Field(default=0, ge=0, le=500)
    x_stand_count: int = Field(default=0, ge=0, le=500)
    delegate_pack_count: int = Field(default=0, ge=0, le=50_000)


class EventExtrasUnitPrices(BaseModel):
    volunteer_per_day: int
    banner: int
    rollup: int
    x_stand: int
    delegate_pack: int


class EventExtrasQuoteRequest(BaseModel):
    venue_id: str = Field(max_length=40)
    duration_days: int = Field(default=1, ge=1, le=30)
    expo_booths_count: int = Field(default=0, ge=0, le=4000)
    volunteers_count: int = Field(default=0, ge=0, le=500)
    banner_count: int = Field(default=0, ge=0, le=100)
    rollup_count: int = Field(default=0, ge=0, le=500)
    x_stand_count: int = Field(default=0, ge=0, le=500)
    delegate_pack_count: int = Field(default=0, ge=0, le=50_000)


class EventExtrasQuoteResponse(BaseModel):
    recommended_volunteers: int
    recommended_delegate_packs: int
    volunteers_count: int
    banner_count: int
    rollup_count: int
    x_stand_count: int
    delegate_pack_count: int
    volunteers_cost: int
    polygraphy_cost: int
    total_extras_cost: int
    unit_prices: EventExtrasUnitPrices
    volunteers_summary: str | None
    polygraphy_summary: str | None


_TIME_SLOT_RE = re.compile(r"^(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})$")


def _normalize_time_slot(v: str | None) -> str | None:
    if v is None:
        return None
    raw = v.strip()
    if not raw:
        return None
    m_ts = _TIME_SLOT_RE.fullmatch(raw)
    if not m_ts:
        raise ValueError("Vaqt oralig‘i HH:MM–HH:MM ko‘rinishida bo‘lishi kerak (masalan, 09:00–18:00).")
    h1, m1, h2, m2 = (int(x) for x in m_ts.groups())
    if not (0 <= h1 <= 23 and 0 <= h2 <= 23 and 0 <= m1 <= 59 and 0 <= m2 <= 59):
        raise ValueError("Soat 00–23, daqiqa 00–59 oralig‘ida bo‘lishi kerak.")
    if (h2, m2) <= (h1, m1):
        raise ValueError("Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.")
    return f"{h1:02d}:{m1:02d}–{h2:02d}:{m2:02d}"


class BookingDraft(BaseModel):
    """Tashkilotchi tanlovlari (real start_date YYYY-MM-DD yoki eski start_day 1..31)."""
    venue_id: str = Field(max_length=40)
    space_id: str | None = Field(default=None, max_length=64)
    start_day: int | None = Field(default=None, ge=1, le=31)
    start_date: str | None = Field(default=None, max_length=10)
    duration_days: int = Field(default=1, ge=1, le=30)
    time_slot: str | None = Field(default=None, max_length=40)
    with_host: bool = False
    addon_ids: list[str] = Field(default_factory=list, max_length=30)
    room_block_override: int | None = Field(default=None, ge=0, le=5000)
    expo_config: ExpoConfig | None = None
    volunteers_config: VolunteersConfig | None = None
    polygraphy_config: PolygraphyConfig | None = None
    apply_pricing_rules: bool = False
    cancellation_terms: Literal["flexible_30d", "moderate_14d", "strict"] = "flexible_30d"

    @field_validator("time_slot")
    @classmethod
    def validate_time_slot(cls, v: str | None) -> str | None:
        return _normalize_time_slot(v)


class BookingCreate(BookingDraft):
    org_name: str = Field(max_length=200)
    org_inn: str = Field(max_length=40)
    event_title: str | None = Field(default=None, max_length=200)
    delegates: int = Field(default=0, ge=0, le=100_000)
    hold_type: Literal["standard", "soft_hold"] = "standard"


class RouteBookingStop(BaseModel):
    venue_id: str = Field(max_length=40)
    start_date: str | None = Field(default=None, max_length=10)
    start_day: int | None = Field(default=None, ge=1, le=31)
    duration_days: int = Field(default=1, ge=1, le=14)
    required_rooms: int = Field(default=0, ge=0, le=5000)
    addon_ids: list[str] = Field(default_factory=list, max_length=30)
    expo_config: ExpoConfig | None = None


class RouteBookingCreate(BaseModel):
    org_name: str = Field(max_length=200)
    org_inn: str = Field(max_length=40)
    event_title: str | None = Field(default=None, max_length=200)
    delegates: int = Field(default=0, ge=0, le=100_000)
    stops: list[RouteBookingStop] = Field(min_length=2, max_length=8)


class BookingCancelRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


class DispatchOut(BaseModel):
    id: str
    venue_id: str | None = None
    vendor_type: str
    vendor_name: str
    payload_summary: str
    amount: int
    status: str
    reassigned_to_id: str | None
    is_backup: bool


class BookingOut(BaseModel):
    id: str
    venue_id: str | None
    venue_name: str | None
    event_title: str | None = None
    delegates: int = 0
    org_name: str
    org_inn: str
    date_start: str
    duration_days: int
    time_slot: str | None = None
    with_host: bool = False
    volunteers_count: int = 0
    polygraphy_config: PolygraphyConfig | None = None
    setup_days: int
    is_route: bool = False
    route_stops: list[dict] | None = None
    subtotal: int
    vat_amount: int
    total_price: int
    platform_commission: int | None
    contract_hash: str
    status: str
    hold_type: str = "standard"
    space_id: str | None = None
    pricing_rule_note: str | None = None
    cancellation_terms: str = "flexible_30d"
    created_at: str
    expires_at: str | None = None
    cancelled_at: str | None = None
    cancel_reason: str | None = None
    dispatches: list[DispatchOut]


class BookingBreakdown(BaseModel):
    hall_cost: int
    addons_cost: int
    room_block_cost: int
    expo_cost: int


class BookingCreated(BookingOut):
    breakdown: BookingBreakdown
    volunteers_cost: int = 0
    polygraphy_cost: int = 0
    skipped_addon_ids: list[str]
    room_block: RoomBlockResponse | None
    tax_note: str
    contract_note: str


class BookingListResponse(BaseModel):
    items: list[BookingOut]


class BookingEventOut(BaseModel):
    id: int
    booking_id: str
    actor_type: str
    actor_label: str
    event_type: str
    title: str
    detail: str
    tone: str
    created_at: str


class BookingTimelineResponse(BaseModel):
    items: list[BookingEventOut]


# ---- Bildirishnomalar ----
class NotificationOut(BaseModel):
    id: int
    booking_id: str | None
    title: str
    body: str
    tone: str
    is_read: bool
    created_at: str


class NotificationList(BaseModel):
    unread_count: int
    items: list[NotificationOut]


# ---- Hamkor qarori ----
class DecisionRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    actor_chat_id: int = Field(ge=-(2**63), le=2**63 - 1)


class DemoDecisionRequest(BaseModel):
    decision: Literal["approved", "rejected"]


class DecisionResult(BaseModel):
    changed: bool
    message: str
    dispatch: DispatchOut
    booking: BookingOut
    reassigned_dispatch_id: str | None


# ---- AI Brief Parser ----
class BriefRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class ParsedBrief(BaseModel):
    regions: list[str]
    preferred_venue_id: str | None
    start_day: int | None
    duration_days: int | None
    delegates: int | None
    rooms_needed: int | None
    event_format: str | None
    std_booths_3x3: int | None
    vip_booths_6x3: int | None
    needs_translation: bool
    needs_transfer: bool
    needs_catering: bool
    parsed_by: Literal["llm", "fallback"]
    confidence: float
    missing_fields: list[str]
    warnings: list[str]


# ---- Hamkor (Telegram Mini App + Veb Hamkor) ----
class PartnerEntity(BaseModel):
    kind: Literal["venue", "hotel", "addon"]
    id: str
    name: str


class PartnerMe(BaseModel):
    user_id: int
    first_name: str
    auth_mode: Literal["telegram", "web"] = "telegram"
    entities: list[PartnerEntity]


class PartnerDispatch(BaseModel):
    """Hamkor FAQAT o'z qismini ko'radi: jami summa, komissiya, mijoz nomi/STIR va boshqa hamkorlar yo'q."""
    id: str
    booking_id: str
    booking_status: str
    venue_name: str
    vendor_type: str
    vendor_name: str
    payload_summary: str
    amount: int
    status: str
    is_backup: bool


class PartnerDispatchList(BaseModel):
    items: list[PartnerDispatch]


class PartnerDecision(BaseModel):
    decision: Literal["approved", "rejected"]


class PartnerDecisionResult(BaseModel):
    changed: bool
    message: str
    dispatch: PartnerDispatch


# ---- Hududlar (xarita) ----
class RegionOut(BaseModel):
    key: str
    name: str
    lat: float
    lon: float
    map_x: float | None
    map_y: float | None
    polygon_svg: str | None
    label: dict


class RegionList(BaseModel):
    view_box: str
    items: list[RegionOut]


# ---- Kirish va Profil ----
class RegisterRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)
    full_name: str = Field(min_length=2, max_length=120)
    org_name: str | None = Field(default=None, max_length=200)
    org_inn: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=40)


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    org_name: str | None = Field(default=None, max_length=200)
    org_inn: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=40)


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: Literal["organizer", "partner", "admin"]


class UserProfileOut(UserOut):
    org_name: str | None = None
    org_inn: str | None = None
    phone: str | None = None


class PreviewLine(BaseModel):
    vendor_type: str
    vendor_name: str
    summary: str
    amount: int


class BookingPreview(BaseModel):
    venue_name: str
    date_start: str
    duration_days: int
    time_slot: str | None = None
    with_host: bool = False
    setup_days: int
    breakdown: BookingBreakdown
    volunteers_cost: int = 0
    polygraphy_cost: int = 0
    volunteers_count: int = 0
    polygraphy_config: PolygraphyConfig | None = None
    subtotal: int
    vat_amount: int
    total_price: int
    tax_note: str
    lines: list[PreviewLine]
    skipped_addon_ids: list[str]
    room_block: RoomBlockResponse | None
    expo: ExpoResponse | None
    can_submit: bool
    blockers: list[str]


# ---- Hujjatlar va Didox Shartnoma ----
class DocumentItem(BaseModel):
    booking_id: str
    contract_no: str
    event_title: str
    venue_name: str
    org_name: str
    org_inn: str
    date_start: str
    duration_days: int
    subtotal: int
    vat_amount: int
    total_price: int
    platform_commission: int | None
    contract_hash: str
    booking_status: str
    ready_for_eimzo: bool
    created_at: str


class DocumentList(BaseModel):
    items: list[DocumentItem]


# ---- Administrator API ----
class AdminOverviewOut(BaseModel):
    total_bookings: int
    approved_bookings: int
    pending_bookings: int
    pending_dispatches: int
    approved_gmv: int
    approved_commission_revenue: int
    total_venues: int
    verified_venues: int
    demo_venues: int
    total_organizers: int
    total_partner_accounts: int


class AdminVenueCreate(BaseModel):
    id: str = Field(min_length=3, max_length=40)
    name: str = Field(min_length=3, max_length=200)
    city: str = Field(min_length=2, max_length=80)
    region_key: str = Field(max_length=40)
    address: str | None = Field(default=None, max_length=240)
    arch_type: Literal["congress", "expo", "hotel", "resort"] = "congress"
    arch_label: str = Field(default="Kongress Markazi", max_length=80)
    capacity: int = Field(ge=10, le=50_000)
    expo_sqm: int = Field(default=0, ge=0, le=100_000)
    max_kw: int = Field(default=100, ge=0, le=50_000)
    base_rooms: int = Field(default=0, ge=0, le=5_000)
    price_per_day: int = Field(ge=100_000)
    formats: list[str] = Field(default_factory=lambda: ["Konferensiya & Forum"])
    specs: dict = Field(default_factory=dict)
    data_source: Literal["demo", "verified"] = "verified"


class AdminVenuePatch(BaseModel):
    name: str | None = Field(default=None, min_length=3, max_length=200)
    address: str | None = Field(default=None, max_length=240)
    capacity: int | None = Field(default=None, ge=10, le=50_000)
    expo_sqm: int | None = Field(default=None, ge=0, le=100_000)
    max_kw: int | None = Field(default=None, ge=0, le=50_000)
    base_rooms: int | None = Field(default=None, ge=0, le=5_000)
    price_per_day: int | None = Field(default=None, ge=100_000)
    formats: list[str] | None = None
    specs: dict | None = None
    data_source: Literal["demo", "verified"] | None = None
    featured: bool | None = None
    telegram_chat_id: int | None = None


class AdminHotelCreate(BaseModel):
    id: str = Field(min_length=3, max_length=40)
    name: str = Field(min_length=2, max_length=200)
    distance_km: float = Field(ge=0.0, le=50.0)
    total_rooms: int = Field(ge=1, le=5_000)
    price_per_room_night: int = Field(ge=50_000)
    data_source: Literal["demo", "verified"] = "verified"
    telegram_chat_id: int | None = None


class AdminHotelPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    total_rooms: int | None = Field(default=None, ge=1, le=5_000)
    price_per_room_night: int | None = Field(default=None, ge=50_000)
    data_source: Literal["demo", "verified"] | None = None
    telegram_chat_id: int | None = None


class AdminAddonCreate(BaseModel):
    id: str = Field(min_length=3, max_length=40)
    vendor_type: Literal["hotel", "expo_av", "catering", "transport", "catering_transfer"]
    category: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=200)
    provider_name: str = Field(min_length=2, max_length=200)
    price_per_day: int = Field(ge=50_000)
    backup_provider_name: str | None = Field(default=None, max_length=200)
    backup_price_per_day: int | None = Field(default=None, ge=50_000)
    data_source: Literal["demo", "verified"] = "verified"
    telegram_chat_id: int | None = None


class AdminAddonPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    provider_name: str | None = Field(default=None, min_length=2, max_length=200)
    price_per_day: int | None = Field(default=None, ge=50_000)
    data_source: Literal["demo", "verified"] | None = None
    telegram_chat_id: int | None = None


class PartnerEntityRef(BaseModel):
    kind: Literal["venue", "hotel", "addon"]
    id: str = Field(max_length=64)


class AdminPartnerAccountCreate(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    entities: list[PartnerEntityRef] = Field(min_length=1, max_length=20)


class AdminPartnerAccountOut(BaseModel):
    user: UserOut
    entities: list[PartnerEntity]


class AdminInviteRequest(BaseModel):
    entity_id: str = Field(max_length=64)


class AdminInviteResponse(BaseModel):
    entity_id: str
    entity_kind: Literal["venue", "hotel", "addon"]
    entity_name: str
    payload: str
    start_command: str


class ExpireStaleResponse(BaseModel):
    expired_count: int
    expired_booking_ids: list[str]


# ---- Commercial V1.0 (Spaces, Pricing Rules, Proposals/CFO, Counter-Offers, Org Roles, Change Orders, Rooming) ----
class VenueSpaceCreate(BaseModel):
    id: str = Field(min_length=3, max_length=64)
    parent_space_id: str | None = Field(default=None, max_length=64)
    name: str = Field(min_length=2, max_length=160)
    space_kind: Literal["hall", "sub_hall", "breakout", "pavilion", "outdoor"] = "hall"
    theater_cap: int = Field(default=0, ge=0, le=50_000)
    classroom_cap: int = Field(default=0, ge=0, le=50_000)
    u_shape_cap: int = Field(default=0, ge=0, le=50_000)
    banquet_cap: int = Field(default=0, ge=0, le=50_000)
    cocktail_cap: int = Field(default=0, ge=0, le=50_000)
    area_sqm: int = Field(default=0, ge=0, le=100_000)
    ceiling_height_m: float = Field(default=4.5, ge=2.0, le=40.0)
    max_kw: int = Field(default=50, ge=0, le=50_000)
    freight_door_cm: str = Field(default="220x240", max_length=40)
    wifi_mbps: int = Field(default=300, ge=0, le=100_000)
    parking_spots: int = Field(default=50, ge=0, le=10_000)
    halal_certified: bool = True
    price_per_day: int = Field(ge=0)
    half_day_price: int = Field(default=0, ge=0)
    minimum_spend_fb: int = Field(default=0, ge=0)


class VenuePricingRuleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    rule_type: Literal["seasonal", "multi_day_discount", "hot_date", "minimum_spend", "night_setup"]
    date_from: str | None = Field(default=None, max_length=10)
    date_to: str | None = Field(default=None, max_length=10)
    min_days: int = Field(default=1, ge=1, le=30)
    multiplier: float = Field(default=1.0, gt=0.0, le=5.0)
    fixed_override: int | None = Field(default=None, ge=0)
    minimum_spend_amount: int = Field(default=0, ge=0)


class ProposalOptionIn(BaseModel):
    label: str = Field(min_length=1, max_length=80)
    venue_id: str = Field(max_length=40)
    space_id: str | None = Field(default=None, max_length=64)
    start_date: str | None = Field(default=None, max_length=10)
    start_day: int | None = Field(default=None, ge=1, le=31)
    duration_days: int = Field(default=1, ge=1, le=30)
    required_rooms: int = Field(default=0, ge=0, le=5000)
    addon_ids: list[str] = Field(default_factory=list, max_length=30)
    expo_config: ExpoConfig | None = None
    apply_pricing_rules: bool = True
    cancellation_terms: Literal["flexible_30d", "moderate_14d", "strict"] = "flexible_30d"


class ProposalCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    org_name: str = Field(min_length=2, max_length=200)
    org_inn: str = Field(min_length=9, max_length=20)
    event_format: str = Field(default="Konferensiya & Forum", max_length=60)
    delegates: int = Field(default=100, ge=1, le=100_000)
    options: list[ProposalOptionIn] = Field(min_length=1, max_length=4)


class PublicProposalDecide(BaseModel):
    decision: Literal["approved", "changes_requested"]
    selected_option_id: int | None = None
    cfo_name: str = Field(min_length=2, max_length=120)
    note: str = Field(default="", max_length=400)


class ProposalConvertRequest(BaseModel):
    option_id: int | None = None
    hold_type: Literal["standard", "soft_hold"] = "standard"


class CounterOfferCreate(BaseModel):
    proposed_date_start: str | None = Field(default=None, max_length=10)
    proposed_space_name: str | None = Field(default=None, max_length=160)
    proposed_amount: int = Field(gt=0)
    note: str = Field(default="", max_length=400)


class CounterOfferRespond(BaseModel):
    action: Literal["accept", "decline"]


class OrgMemberCreate(BaseModel):
    org_inn: str = Field(min_length=9, max_length=20)
    org_name: str = Field(min_length=2, max_length=200)
    email: str = Field(min_length=3, max_length=254)
    org_role: Literal["planner", "legal", "cfo", "accountant", "agency_admin"]
    approval_limit: int = Field(default=0, ge=0)
    is_agency: bool = False
    agency_markup_pct: float = Field(default=0.0, ge=0.0, le=50.0)


class ChangeOrderCreate(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    extra_rooms: int = Field(default=0, ge=0, le=2000)
    extra_addon_amount: int = Field(default=0, ge=0)


class ChangeOrderResolve(BaseModel):
    decision: Literal["approved", "rejected"]


class RoomingGuestIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    passport_masked: str = Field(default="", max_length=40)
    room_type: Literal["single", "twin", "vip"] = "single"
    dietary: Literal["standard", "halal", "vegetarian"] = "standard"
    check_in: str | None = Field(default=None, max_length=10)
    check_out: str | None = Field(default=None, max_length=10)


class RoomingListUpload(BaseModel):
    guests: list[RoomingGuestIn] = Field(min_length=1, max_length=500)
