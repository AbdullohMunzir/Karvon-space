export interface VenueListItem {
  id: string;
  name: string;
  city: string;
  region_key: string;
  arch_type: string;
  arch_label: string;
  capacity: number;
  expo_sqm: number;
  max_kw: number;
  base_rooms: number;
  city_pool_rooms: number;
  price_per_day: number;
  next_free_day: number | null;
  formats: string[];
  data_source: string;
  featured?: boolean;
}
export interface VenueListResponse {
  total_regions: number;
  total_venues: number;
  total_rooms: number;
  items: VenueListItem[];
}

export interface Addon {
  id: string;
  vendor_type: string;
  category: string;
  name: string;
  provider_name: string;
  price_per_day: number;
}
export interface PartnerHotel {
  id: string;
  name: string;
  distance_km: number;
  total_rooms: number;
  price_per_room_night: number;
}
export interface VenueDetail extends VenueListItem {
  address: string | null;
  specs: Record<string, string>;
  booked_days: number[];
  pending_days: number[];
  addons: Addon[];
  partner_hotels: PartnerHotel[];
}

export interface VenueSpace {
  id: string;
  venue_id: string;
  parent_space_id: string | null;
  name: string;
  space_kind: "hall" | "sub_hall" | "breakout" | "pavilion" | "outdoor";
  seating_matrix: {
    theater: number;
    classroom: number;
    u_shape: number;
    banquet: number;
    cocktail: number;
  };
  tech_specs: {
    area_sqm: number;
    ceiling_height_m: number;
    max_kw: number;
    freight_door_cm: string;
    wifi_mbps: number;
    parking_spots: number;
    halal_certified: boolean;
  };
  price_per_day: number;
  half_day_price: number;
  minimum_spend_fb: number;
  is_active: boolean;
}

export interface VenuePricingRule {
  id: number;
  venue_id: string;
  name: string;
  rule_type: "seasonal" | "multi_day_discount" | "hot_date" | "minimum_spend" | "night_setup";
  date_from: string | null;
  date_to: string | null;
  min_days: number;
  multiplier: number;
  fixed_override: number | null;
  minimum_spend_amount: number;
  is_active: boolean;
}

export interface VenueCalendarDay {
  date: string;
  status: string;
  note?: string | null;
}
export interface VenueCalendarMonth {
  venue_id: string;
  month: string;
  days: VenueCalendarDay[];
}

export interface VenueMediaItem {
  id: number;
  venue_id: string;
  kind: "photo" | "floorplan" | "brochure" | string;
  title: string;
  caption?: string;
  sort_order: number;
  url: string;
  content_type: string;
  size_bytes: number;
  is_cover: boolean;
  created_at: string;
}

export interface Region {
  key: string;
  name: string;
  lat: number;
  lon: number;
  map_x: number | null;
  map_y: number | null;
  polygon_svg: string | null;
  label: { lx?: number; ly?: number; px?: number; py?: number; hc?: string };
}
export interface RegionList {
  view_box: string;
  items: Region[];
}

export interface RoomAllocation {
  hotel_id: string;
  hotel_name: string;
  rooms: number;
  distance_km: number;
  price_per_room_night: number;
  subtotal: number;
}
export interface RoomBlock {
  required_rooms: number;
  covered_rooms: number;
  is_split: boolean;
  shortage: number;
  allocations: RoomAllocation[];
  total_room_block_cost: number;
  nights: number;
  availability_checked: boolean;
  warning: string | null;
  availability_note: string;
}

export interface ExpoQuote {
  std_booths_3x3: number;
  vip_booths_6x3: number;
  setup_days: number;
  net_sqm: number;
  used_sqm: number;
  sqm_limit: number;
  sqm_percent: number;
  used_kw: number;
  kw_limit: number;
  kw_percent: number;
  booth_cost: number;
  setup_cost: number;
  expo_cost: number;
  is_valid: boolean;
  violations: string[];
  message: string | null;
}

export interface PolygraphyConfig {
  banner_count: number;
  rollup_count: number;
  x_stand_count: number;
  delegate_pack_count: number;
}

export interface EventExtrasQuote {
  recommended_volunteers: number;
  recommended_delegate_packs: number;
  volunteers_count: number;
  banner_count: number;
  rollup_count: number;
  x_stand_count: number;
  delegate_pack_count: number;
  volunteers_cost: number;
  polygraphy_cost: number;
  total_extras_cost: number;
  unit_prices: {
    volunteer_per_day: number;
    banner: number;
    rollup: number;
    x_stand: number;
    delegate_pack: number;
  };
  volunteers_summary: string | null;
  polygraphy_summary: string | null;
}

export interface VenueFilters {
  q?: string;
  region?: string;
  day?: number;
  format?: string;
  min_cap?: number;
}

export type Role = "organizer" | "partner" | "admin";
export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
}
export interface UserProfile extends User {
  org_name: string | null;
  org_inn: string | null;
  phone: string | null;
}

export interface NotificationItem {
  id: number;
  booking_id: string | null;
  title: string;
  body: string;
  tone: string;
  is_read: boolean;
  created_at: string;
}
export interface NotificationList {
  unread_count: number;
  items: NotificationItem[];
}

export interface InnLookupResult {
  org_inn: string;
  org_name: string;
  address: string;
  mfo: string;
  vat_payer: boolean;
  is_agency: boolean;
  source: string;
}

export type CancellationTerms = "flexible_30d" | "moderate_14d" | "strict";
export type HoldType = "standard" | "soft_hold";

export interface Dispatch {
  id: string;
  venue_id?: string | null;
  vendor_type: string;
  vendor_name: string;
  payload_summary: string;
  amount: number;
  status: string;
  reassigned_to_id: string | null;
  is_backup: boolean;
}
export interface DemoBotPartner {
  id: string;
  kind: string;
  name: string;
  role_label: string;
  region_key: string;
  linked: boolean;
  is_backup?: boolean;
}
export interface DemoBotState {
  open_linking: boolean;
  bot_enabled: boolean;
  bot_username: string | null;
  partners: DemoBotPartner[];
}
export interface DemoDecisionResult {
  changed: boolean;
  message: string;
  dispatch: Dispatch;
  booking: Booking;
  reassigned_dispatch_id: string | null;
}
export interface Booking {
  id: string;
  venue_id: string | null;
  venue_name: string | null;
  event_title?: string | null;
  delegates?: number;
  org_name: string;
  org_inn: string;
  date_start: string;
  duration_days: number;
  time_slot?: string | null;
  with_host?: boolean;
  volunteers_count?: number;
  polygraphy_config?: PolygraphyConfig | null;
  setup_days: number;
  is_route?: boolean;
  route_stops?: Array<Record<string, unknown>> | null;
  subtotal: number;
  vat_amount: number;
  total_price: number;
  platform_commission: number | null;
  contract_hash: string;
  status: string;
  hold_type?: HoldType;
  space_id?: string | null;
  pricing_rule_note?: string | null;
  cancellation_terms?: CancellationTerms;
  created_at: string;
  expires_at?: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  dispatches: Dispatch[];
}

export interface BookingInput {
  venue_id: string;
  space_id?: string | null;
  start_day?: number;
  start_date?: string;
  duration_days: number;
  time_slot?: string | null;
  with_host?: boolean;
  addon_ids: string[];
  room_block_override?: number;
  expo_config?: { std_booths_3x3: number; vip_booths_6x3: number; setup_days: number };
  volunteers_config?: { count: number };
  polygraphy_config?: PolygraphyConfig;
  apply_pricing_rules?: boolean;
  cancellation_terms?: CancellationTerms;
}

export interface BookingCreateInput extends BookingInput {
  org_name: string;
  org_inn: string;
  event_title?: string | null;
  delegates?: number;
  hold_type?: HoldType;
}

export interface PreviewLine {
  vendor_type: string;
  vendor_name: string;
  summary: string;
  amount: number;
}
export interface BookingPreview {
  venue_name: string;
  date_start: string;
  duration_days: number;
  time_slot?: string | null;
  with_host?: boolean;
  setup_days: number;
  breakdown: { hall_cost: number; addons_cost: number; room_block_cost: number; expo_cost: number };
  volunteers_cost?: number;
  polygraphy_cost?: number;
  volunteers_count?: number;
  polygraphy_config?: PolygraphyConfig | null;
  subtotal: number;
  vat_amount: number;
  total_price: number;
  tax_note: string;
  lines: PreviewLine[];
  skipped_addon_ids: string[];
  room_block: RoomBlock | null;
  expo: ExpoQuote | null;
  can_submit: boolean;
  blockers: string[];
}

export interface BookingEvent {
  id: number;
  booking_id: string;
  actor_type: string;
  actor_label: string;
  event_type: string;
  title: string;
  detail: string;
  tone: string;
  created_at: string;
}

export interface ParsedBrief {
  regions: string[];
  preferred_venue_id: string | null;
  start_day: number | null;
  duration_days: number | null;
  delegates: number | null;
  rooms_needed: number | null;
  event_format: string | null;
  std_booths_3x3: number | null;
  vip_booths_6x3: number | null;
  needs_translation: boolean;
  needs_transfer: boolean;
  needs_catering: boolean;
  parsed_by: "llm" | "fallback";
  confidence: number;
  missing_fields: string[];
  warnings: string[];
}

// ---- Commercial V1.0: Proposals & CFO Share ----
export interface ProposalOptionIn {
  label: string;
  venue_id: string;
  space_id?: string | null;
  start_date?: string | null;
  start_day?: number | null;
  duration_days: number;
  required_rooms: number;
  addon_ids: string[];
  expo_config?: { std_booths_3x3: number; vip_booths_6x3: number; setup_days: number } | null;
  apply_pricing_rules?: boolean;
  cancellation_terms?: CancellationTerms;
}

export interface ProposalCreateIn {
  title: string;
  org_name: string;
  org_inn: string;
  event_format: string;
  delegates: number;
  options: ProposalOptionIn[];
}

export interface ProposalOption {
  id: number;
  label: string;
  venue_id: string;
  venue_name: string;
  city: string;
  space_id: string | null;
  date_start: string;
  duration_days: number;
  time_slot?: string | null;
  with_host?: boolean;
  volunteers_count?: number;
  polygraphy_config?: PolygraphyConfig | null;
  setup_days: number;
  required_rooms: number;
  subtotal: number;
  vat_amount: number;
  total_price: number;
  per_delegate_cost: number;
  snapshot: {
    breakdown?: { hall_cost: number; addons_cost: number; room_block_cost: number; expo_cost: number };
    room_block?: RoomBlock | null;
    expo?: ExpoQuote | null;
    can_submit?: boolean;
    blockers?: string[];
  };
}

export interface Proposal {
  id: string;
  title: string;
  org_name: string;
  org_inn: string;
  event_format: string;
  delegates: number;
  status: "draft" | "shared" | "approved" | "changes_requested" | "converted" | string;
  selected_option_id: number | null;
  cfo_name: string | null;
  cfo_decision_note: string | null;
  decided_at: string | null;
  converted_booking_id: string | null;
  expires_at: string | null;
  created_at: string;
  share_token?: string | null;
  options: ProposalOption[];
}

export interface PublicProposalDecideIn {
  decision: "approved" | "changes_requested";
  selected_option_id?: number | null;
  cfo_name: string;
  note?: string;
}

// ---- Multi-City Roadshow Routes ----
export interface RouteRequestIn {
  regions: string[];
  event_format: string;
  min_cap?: number;
  delegates: number;
  start_day: number;
  duration_days: number;
  rooms_needed: number;
  std_booths_3x3?: number;
  vip_booths_6x3?: number;
  preferred_venue_id?: string | null;
}

export interface RouteStop {
  step: number;
  from_region_key: string;
  from_name: string;
  region_key: string;
  region_name: string;
  venue_id: string;
  venue_name: string;
  city: string;
  leg_km: number;
  travel_hours: number;
  day: number | null;
  end_day: number | null;
  duration_days: number;
  setup_days: number;
  is_available: boolean;
  hall_cost: number;
  room_block: RoomBlock | null;
  expo: ExpoQuote | null;
  services_cost: number;
  stop_total: number;
  warnings: string[];
}

export interface RouteResponse {
  stops: RouteStop[];
  total_km: number;
  delegates: number;
  delegate_nights: number;
  start_day: number | null;
  end_day: number | null;
  all_stops_available: boolean;
  subtotal: number;
  vat_amount: number;
  total_with_vat: number;
  is_estimate: boolean;
  distance_note: string;
  tax_note: string;
}

export interface RouteBookingStopIn {
  venue_id: string;
  start_date?: string | null;
  start_day?: number | null;
  duration_days: number;
  required_rooms: number;
  addon_ids?: string[];
  expo_config?: { std_booths_3x3: number; vip_booths_6x3: number; setup_days: number } | null;
}

export interface RouteBookingCreateIn {
  org_name: string;
  org_inn: string;
  event_title?: string | null;
  delegates?: number;
  stops: RouteBookingStopIn[];
}

// ---- Counter-Offers, Cancellation, Change-Orders, Rooming List ----
export interface CounterOffer {
  id: number;
  dispatch_id: string;
  booking_id: string;
  partner_actor_label: string;
  proposed_date_start: string | null;
  proposed_space_name: string | null;
  proposed_amount: number;
  note: string;
  status: "pending" | "accepted" | "declined" | string;
  created_at: string;
  resolved_at: string | null;
}

export interface CounterOfferCreateIn {
  proposed_date_start?: string | null;
  proposed_space_name?: string | null;
  proposed_amount: number;
  note?: string;
}

export interface CancellationQuote {
  booking_id: string;
  date_start: string;
  days_before_event: number;
  cancellation_terms: CancellationTerms;
  total_price: number;
  cancellation_fee_pct: number;
  cancellation_fee_amount: number;
  cash_refundable_amount: number;
  reschedule_credit_pct: number;
  policy_note: string;
}

export interface ChangeOrder {
  id: number;
  booking_id: string;
  requested_by_user_id: number;
  title: string;
  extra_rooms: number;
  extra_addon_amount: number;
  delta_subtotal: number;
  delta_vat: number;
  delta_total: number;
  status: "pending" | "approved" | "rejected" | string;
  created_at: string;
  resolved_at: string | null;
}

export interface ChangeOrderCreateIn {
  title: string;
  extra_rooms: number;
  extra_addon_amount: number;
}

export interface RoomingGuestIn {
  full_name: string;
  passport_masked?: string;
  room_type: "single" | "twin" | "vip";
  dietary: "standard" | "halal" | "vegetarian";
  check_in?: string | null;
  check_out?: string | null;
}

export interface RoomingGuest {
  id: number;
  booking_id: string;
  hotel_id: string | null;
  hotel_name: string;
  full_name: string;
  passport_masked: string;
  room_type: "single" | "twin" | "vip";
  dietary: "standard" | "halal" | "vegetarian";
  check_in: string;
  check_out: string;
}

export interface RoomingListResponse {
  booking_id: string;
  total_guests: number;
  assigned_count?: number;
  unassigned_count?: number;
  items: RoomingGuest[];
}

// ---- Organization Roles & Agency ----
export interface OrgMember {
  id: number;
  org_inn: string;
  org_name: string;
  user_id: number;
  email: string;
  full_name: string;
  org_role: "planner" | "legal" | "cfo" | "accountant" | "agency_admin";
  approval_limit: number;
  is_agency: boolean;
  agency_markup_pct: number;
}

export interface OrgMemberCreateIn {
  org_inn: string;
  org_name: string;
  email: string;
  org_role: "planner" | "legal" | "cfo" | "accountant" | "agency_admin";
  approval_limit: number;
  is_agency?: boolean;
  agency_markup_pct?: number;
}

// ---- Finance, Milestones, Payouts, Documents ----
export interface InvoicePayment {
  id: number;
  invoice_id: string;
  provider: string;
  external_ref: string;
  amount: number;
  status: string;
  note: string;
  created_at: string;
}

export interface Invoice {
  id: string;
  booking_id: string;
  org_name: string;
  org_inn: string;
  subtotal: number;
  vat_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  status: "issued" | "partially_paid" | "paid" | "cancelled" | string;
  due_at: string;
  paid_at: string | null;
  created_at: string;
  payments: InvoicePayment[];
}

export interface PaymentMilestone {
  id: number;
  invoice_id: string;
  seq: number;
  label: string;
  percent: number;
  amount: number;
  due_at: string;
  status: "pending" | "paid" | "overdue" | string;
  paid_at: string | null;
}

export interface PartnerPayout {
  id: number;
  booking_id: string;
  dispatch_id: string;
  vendor_type: string;
  vendor_name: string;
  gross_amount: number;
  commission_rate: number;
  commission_amount: number;
  net_amount: number;
  status: "pending" | "scheduled" | "paid" | string;
  payment_ref: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface CashflowSummary {
  invoiced_total: number;
  collected_total: number;
  outstanding_receivables: number;
  partner_payouts_pending: number;
  partner_payouts_paid: number;
  net_commission_earned: number;
}

export interface DocumentItem {
  booking_id: string;
  contract_no: string;
  event_title: string;
  venue_name: string;
  org_name: string;
  org_inn: string;
  date_start: string;
  duration_days: number;
  subtotal: number;
  vat_amount: number;
  total_price: number;
  platform_commission: number | null;
  contract_hash: string;
  booking_status: string;
  ready_for_eimzo: boolean;
  created_at: string;
}

// ---- Partner & Admin ----
export interface PartnerEntity {
  kind: "venue" | "hotel" | "addon";
  id: string;
  name: string;
}
export interface PartnerMe {
  user_id: number;
  first_name: string;
  auth_mode: "telegram" | "web";
  entities: PartnerEntity[];
}
export interface PartnerDispatch {
  id: string;
  booking_id: string;
  booking_status: string;
  venue_name: string;
  vendor_type: string;
  vendor_name: string;
  payload_summary: string;
  amount: number;
  status: string;
  is_backup: boolean;
}
export interface PartnerDecisionResult {
  changed: boolean;
  message: string;
  dispatch: PartnerDispatch;
}

export interface AdminOverview {
  total_bookings: number;
  approved_bookings: number;
  pending_bookings: number;
  pending_dispatches: number;
  approved_gmv: number;
  approved_commission_revenue: number;
  total_venues: number;
  verified_venues: number;
  demo_venues: number;
  total_organizers: number;
  total_partner_accounts: number;
}

export interface PartnerApplication {
  id: number;
  applicant_name: string;
  email: string;
  phone: string;
  company_name: string;
  org_inn: string;
  entity_kind: "venue" | "hotel" | "addon" | string;
  region_key: string;
  city: string;
  entity_name: string;
  capacity: number;
  base_rooms: number;
  price_per_day: number;
  notes?: string | null;
  status: "pending" | "approved" | "rejected" | string;
  review_note?: string | null;
  created_entity_id?: string | null;
  created_at: string;
  reviewed_at?: string | null;
}

export interface PartnerApplicationReviewOut {
  application: PartnerApplication;
  created_entity_id: string | null;
  temp_password: string | null;
  telegram_start_command: string | null;
}

export interface PartnerApplicationCreateIn {
  applicant_name: string;
  email: string;
  phone: string;
  company_name: string;
  org_inn: string;
  entity_kind: "venue" | "hotel" | "addon";
  region_key: string;
  city: string;
  entity_name: string;
  capacity?: number;
  base_rooms?: number;
  price_per_day?: number;
  notes?: string;
}

export interface AdminPartnerAccountCreateIn {
  email: string;
  password: string;
  full_name: string;
  phone?: string;
  entities: Array<{ kind: "venue" | "hotel" | "addon"; id: string }>;
}

export interface AdminInviteOut {
  entity_id: string;
  entity_kind: "venue" | "hotel" | "addon";
  entity_name: string;
  payload: string;
  start_command: string;
}
