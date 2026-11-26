import { del, patch, post, request, uploadForm } from "./client";
import type {
  AdminInviteOut,
  AdminOverview,
  AdminPartnerAccountCreateIn,
  Booking,
  BookingCreateInput,
  BookingEvent,
  BookingInput,
  BookingPreview,
  CancellationQuote,
  CashflowSummary,
  ChangeOrder,
  ChangeOrderCreateIn,
  CounterOffer,
  CounterOfferCreateIn,
  DemoBotState,
  DemoDecisionResult,
  DocumentItem,
  EventExtrasQuote,
  ExpoQuote,
  InnLookupResult,
  Invoice,
  NotificationList,
  OrgMember,
  OrgMemberCreateIn,
  ParsedBrief,
  PartnerApplication,
  PartnerApplicationCreateIn,
  PartnerApplicationReviewOut,
  PartnerDecisionResult,
  PartnerDispatch,
  PartnerMe,
  PartnerPayout,
  PaymentMilestone,
  Proposal,
  ProposalCreateIn,
  PublicProposalDecideIn,
  RegionList,
  RoomBlock,
  RoomingGuestIn,
  RoomingListResponse,
  RouteBookingCreateIn,
  RouteRequestIn,
  RouteResponse,
  User,
  UserProfile,
  VenueCalendarMonth,
  VenueDetail,
  VenueFilters,
  VenueListResponse,
  VenueMediaItem,
  VenuePricingRule,
  VenueSpace,
} from "./types";

// ---- Katalog, Hududlar & Texnik Ma'lumotlar ----
export const getRegions = (s?: AbortSignal) => request<RegionList>("/api/regions", {}, s);

export function getVenues(f: VenueFilters, s?: AbortSignal) {
  const p = new URLSearchParams();
  if (f.q?.trim()) p.set("q", f.q.trim());
  if (f.region) p.set("region", f.region);
  if (f.day) p.set("day", String(f.day));
  if (f.format) p.set("format", f.format);
  if (f.min_cap) p.set("min_cap", String(f.min_cap));
  const qs = p.toString();
  return request<VenueListResponse>(`/api/venues${qs ? `?${qs}` : ""}`, {}, s);
}

export const getVenue = (id: string, s?: AbortSignal) =>
  request<VenueDetail>(`/api/venues/${encodeURIComponent(id)}`, {}, s);

export const getVenueSpaces = (id: string, s?: AbortSignal) =>
  request<{ items: VenueSpace[] }>(`/api/venues/${encodeURIComponent(id)}/spaces`, {}, s).then((r) => r.items);

export const getVenuePricingRules = (id: string, s?: AbortSignal) =>
  request<{ items: VenuePricingRule[] }>(`/api/venues/${encodeURIComponent(id)}/pricing-rules`, {}, s).then((r) => r.items);

export const getVenueCalendar = (id: string, month?: string, s?: AbortSignal) =>
  request<VenueCalendarMonth>(
    `/api/venues/${encodeURIComponent(id)}/calendar${month ? `?month=${encodeURIComponent(month)}` : ""}`,
    {},
    s,
  );

export const getVenueMedia = (id: string, s?: AbortSignal) =>
  request<{ items: VenueMediaItem[] }>(`/api/venues/${encodeURIComponent(id)}/media`, {}, s).then((r) => r.items);

export const uploadVenueMedia = (
  id: string,
  file: File,
  opts: string | { title?: string; kind?: "photo" | "floorplan" | "brochure"; is_cover?: boolean } = "",
) => {
  const fd = new FormData();
  fd.append("file", file);
  const title = typeof opts === "string" ? opts : (opts.title ?? "");
  const kind = typeof opts === "string" ? "photo" : (opts.kind ?? "photo");
  const isCover = typeof opts === "string" ? false : Boolean(opts.is_cover);
  fd.append("kind", kind);
  fd.append("title", title);
  fd.append("is_cover", String(isCover));
  return uploadForm<VenueMediaItem>(`/api/venues/${encodeURIComponent(id)}/media`, fd);
};

export const deleteVenueMedia = (venueId: string, mediaId: number) =>
  del<void>(`/api/venues/${encodeURIComponent(venueId)}/media/${mediaId}`);

export const quoteRoomBlock = (
  b: { venue_id: string; required_rooms: number; nights: number; start_day?: number },
  s?: AbortSignal,
) => post<RoomBlock>("/api/quote/room-block", b, s);

export const quoteExpo = (
  b: { venue_id: string; std_booths_3x3: number; vip_booths_6x3: number; setup_days: number },
  s?: AbortSignal,
) => post<ExpoQuote>("/api/quote/expo", b, s);

export const quoteExtras = (
  b: {
    venue_id: string;
    duration_days?: number;
    expo_booths_count?: number;
    volunteers_count?: number;
    banner_count?: number;
    rollup_count?: number;
    x_stand_count?: number;
    delegate_pack_count?: number;
  },
  s?: AbortSignal,
) => post<EventExtrasQuote>("/api/quote/extras", b, s);

// ---- Kirish, Profil & Bildirishnomalar ----
export const getMe = (s?: AbortSignal) => request<User>("/api/auth/me", {}, s);
export const getProfile = (s?: AbortSignal) => request<UserProfile>("/api/auth/profile", {}, s);
export const updateProfile = (b: { full_name?: string; org_name?: string; org_inn?: string; phone?: string }) =>
  patch<UserProfile>("/api/auth/me", b);
export const login = (b: { email: string; password: string }) => post<User>("/api/auth/login", b);
export const register = (b: {
  email: string;
  password: string;
  full_name: string;
  org_name?: string;
  org_inn?: string;
  phone?: string;
}) => post<User>("/api/auth/register", b);
export const logout = () => post<void>("/api/auth/logout", {});
export const logoutAll = () => post<void>("/api/auth/logout-all", {});
export const changePassword = (b: { current_password: string; new_password: string }) =>
  post<{ message: string }>("/api/auth/change-password", b);
export const forgotPassword = (email: string) => post<{ message: string }>("/api/auth/forgot-password", { email });
export const resetPassword = (b: { token: string; new_password: string }) =>
  post<{ message: string }>("/api/auth/reset-password", b);

export const getNotifications = (limit = 20, s?: AbortSignal) =>
  request<NotificationList>(`/api/notifications?limit=${limit}`, {}, s);
export const markAllNotificationsRead = () => post<{ marked_read: number }>("/api/notifications/read-all", {});

// ---- STIR Reestri ----
export const lookupInn = (inn: string, s?: AbortSignal) =>
  request<InnLookupResult>(`/api/registry/inn/${encodeURIComponent(inn)}`, {}, s);

// ---- Bronlar & Roadshow Marshrut ----
export const previewBooking = (b: BookingInput, s?: AbortSignal) => post<BookingPreview>("/api/bookings/preview", b, s);
export const createBooking = (b: BookingCreateInput) => post<Booking>("/api/bookings", b);
export const createRouteBooking = (b: RouteBookingCreateIn) => post<Booking>("/api/bookings/route", b);
export const optimizeRoute = (b: RouteRequestIn, s?: AbortSignal) => post<RouteResponse>("/api/routes/optimize", b, s);
export const getBookings = (s?: AbortSignal) => request<{ items: Booking[] }>("/api/bookings", {}, s).then((r) => r.items);
export const getBooking = (id: string, s?: AbortSignal) =>
  request<Booking>(`/api/bookings/${encodeURIComponent(id)}`, {}, s);
export const cancelBooking = (id: string, reason?: string) =>
  post<Booking>(`/api/bookings/${encodeURIComponent(id)}/cancel`, { reason: reason || null });
export const getBookingTimeline = (id: string, s?: AbortSignal) =>
  request<{ items: BookingEvent[] }>(`/api/bookings/${encodeURIComponent(id)}/timeline`, {}, s).then((r) => r.items);
export const getCancellationQuote = (id: string, asOfDate?: string, s?: AbortSignal) =>
  request<CancellationQuote>(
    `/api/bookings/${encodeURIComponent(id)}/cancellation-quote${asOfDate ? `?as_of_date=${encodeURIComponent(asOfDate)}` : ""}`,
    {},
    s,
  );

// ---- Commercial Proposals (2-4 Zal Taqqoslash & CFO Havola) ----
export const listProposals = (s?: AbortSignal) =>
  request<{ items: Proposal[] }>("/api/proposals", {}, s).then((r) => r.items);
export const getProposal = (id: string, s?: AbortSignal) =>
  request<Proposal>(`/api/proposals/${encodeURIComponent(id)}`, {}, s);
export const createProposal = (b: ProposalCreateIn) => post<Proposal>("/api/proposals", b);
export const shareProposal = (id: string) => post<Proposal>(`/api/proposals/${encodeURIComponent(id)}/share`, {});
export const convertProposalToBooking = (
  id: string,
  b: { option_id?: number | null; hold_type?: "standard" | "soft_hold" },
) => post<Booking>(`/api/proposals/${encodeURIComponent(id)}/convert-booking`, b);
export const getPublicProposal = (shareToken: string, s?: AbortSignal) =>
  request<Proposal>(`/api/public/proposals/${encodeURIComponent(shareToken)}`, {}, s);
export const decidePublicProposal = (shareToken: string, b: PublicProposalDecideIn) =>
  post<Proposal>(`/api/public/proposals/${encodeURIComponent(shareToken)}/decide`, b);

// ---- Qarshi Takliflar, Change-Orders & Rooming List ----
export const listCounterOffers = (bookingId: string, s?: AbortSignal) =>
  request<{ items: CounterOffer[] }>(`/api/bookings/${encodeURIComponent(bookingId)}/counter-offers`, {}, s).then((r) => r.items);
export const respondCounterOffer = (bookingId: string, offerId: number, action: "accept" | "decline") =>
  post<{ counter_offer: CounterOffer; booking?: Booking }>(
    `/api/bookings/${encodeURIComponent(bookingId)}/counter-offers/${offerId}/respond`,
    { action },
  );

export const listChangeOrders = (bookingId: string, s?: AbortSignal) =>
  request<{ items: ChangeOrder[] }>(`/api/bookings/${encodeURIComponent(bookingId)}/change-orders`, {}, s).then((r) => r.items);
export const createChangeOrder = (bookingId: string, b: ChangeOrderCreateIn) =>
  post<ChangeOrder>(`/api/bookings/${encodeURIComponent(bookingId)}/change-orders`, b);
export const resolveChangeOrder = (changeOrderId: number, decision: "approved" | "rejected") =>
  post<ChangeOrder>(`/api/admin/change-orders/${changeOrderId}/resolve`, { decision });

export const getRoomingList = (bookingId: string, s?: AbortSignal) =>
  request<RoomingListResponse>(`/api/bookings/${encodeURIComponent(bookingId)}/rooming-list`, {}, s);
export const uploadRoomingList = (bookingId: string, guests: RoomingGuestIn[]) =>
  post<RoomingListResponse>(`/api/bookings/${encodeURIComponent(bookingId)}/rooming-list`, { guests });

// ---- Tashkilot A'zolari & Rol Limitlari ----
export const listOrgMembers = (orgInn?: string, s?: AbortSignal) =>
  request<{ items: OrgMember[] }>(
    `/api/organization/members${orgInn ? `?org_inn=${encodeURIComponent(orgInn)}` : ""}`,
    {},
    s,
  ).then((r) => r.items);
export const addOrgMember = (b: OrgMemberCreateIn) => post<OrgMember>("/api/organization/members", b);

// ---- Moliya, Bosqichli To'lovlar & Hujjatlar ----
export const listInvoices = (s?: AbortSignal) =>
  request<{ items: Invoice[] }>("/api/invoices", {}, s).then((r) => r.items);
export const getInvoice = (invoiceId: string, s?: AbortSignal) =>
  request<Invoice>(`/api/invoices/${encodeURIComponent(invoiceId)}`, {}, s);
export const issueInvoiceForBooking = (bookingId: string) =>
  post<Invoice>(`/api/invoices/for-booking/${encodeURIComponent(bookingId)}`, {});
export const listInvoiceMilestones = (invoiceId: string, s?: AbortSignal) =>
  request<{ items: PaymentMilestone[] }>(`/api/invoices/${encodeURIComponent(invoiceId)}/milestones`, {}, s).then((r) => r.items);

export const listDocuments = (s?: AbortSignal) =>
  request<{ items: DocumentItem[] }>("/api/documents", {}, s).then((r) => r.items);
export const getBookingContract = (bookingId: string, s?: AbortSignal) =>
  request<Record<string, unknown>>(`/api/bookings/${encodeURIComponent(bookingId)}/contract`, {}, s);

// ---- Hamkor Portali ----
export const getPartnerMe = (s?: AbortSignal) => request<PartnerMe>("/api/partner/me", {}, s);
export const listPartnerDispatches = (s?: AbortSignal) =>
  request<{ items: PartnerDispatch[] }>("/api/partner/dispatches", {}, s).then((r) => r.items);
export const decidePartnerDispatch = (dispatchId: string, decision: "approved" | "rejected") =>
  patch<PartnerDecisionResult>(`/api/partner/dispatches/${encodeURIComponent(dispatchId)}`, { decision });
export const createPartnerCounterOffer = (dispatchId: string, b: CounterOfferCreateIn) =>
  post<CounterOffer>(`/api/partner/dispatches/${encodeURIComponent(dispatchId)}/counter-offer`, b);
export const getPartnerCalendar = (venueId: string, month?: string, s?: AbortSignal) =>
  request<VenueCalendarMonth>(
    `/api/partner/venues/${encodeURIComponent(venueId)}/calendar${month ? `?month=${encodeURIComponent(month)}` : ""}`,
    {},
    s,
  );
export const patchPartnerCalendar = (venueId: string, b: { date: string; status: "free" | "blocked"; note?: string }) =>
  patch<{ venue_id: string; date: string; status: string }>(`/api/partner/venues/${encodeURIComponent(venueId)}/calendar`, b);
export const listPartnerPayouts = (s?: AbortSignal) =>
  request<{ items: PartnerPayout[] }>("/api/partner/payouts", {}, s).then((r) => r.items);
export const getPartnerRoomingList = (bookingId: string, s?: AbortSignal) =>
  request<RoomingListResponse>(`/api/partner/bookings/${encodeURIComponent(bookingId)}/rooming-list`, {}, s);
export const submitPartnerApplication = (b: PartnerApplicationCreateIn) =>
  post<PartnerApplication>("/api/partner-applications", b);

// ---- Administrator ----
export const getAdminOverview = (s?: AbortSignal) => request<AdminOverview>("/api/admin/overview", {}, s);
export const adminGetCashflow = (s?: AbortSignal) => request<CashflowSummary>("/api/admin/cashflow", {}, s);
export const adminRecordPayment = (
  invoiceId: string,
  b: { provider: "bank_transfer" | "payme" | "click" | "uzum"; external_ref: string; amount: number; note?: string },
) => post<Invoice>(`/api/admin/invoices/${encodeURIComponent(invoiceId)}/payments`, b);
export const adminListPayouts = (status?: "pending" | "scheduled" | "paid", s?: AbortSignal) =>
  request<{ items: PartnerPayout[] }>(`/api/admin/payouts${status ? `?status=${status}` : ""}`, {}, s).then((r) => r.items);
export const adminSettlePayout = (payoutId: number, paymentRef: string) =>
  patch<PartnerPayout>(`/api/admin/payouts/${payoutId}/mark-paid`, { payment_ref: paymentRef });
export const adminListPartnerApplications = (s?: AbortSignal) =>
  request<{ items: PartnerApplication[] }>("/api/admin/partner-applications", {}, s).then((r) => r.items);
export const adminReviewPartnerApplication = (
  appId: number,
  b: { decision: "approved" | "rejected"; review_note?: string; create_web_account?: boolean },
) => post<PartnerApplicationReviewOut>(`/api/admin/partner-applications/${appId}/review`, b);
export const adminCreatePartnerAccount = (b: AdminPartnerAccountCreateIn) =>
  post<{ user: User; entities: Array<{ kind: string; id: string; name: string }> }>("/api/admin/partner-accounts", b);
export const adminGeneratePartnerInvite = (entityId: string) =>
  post<AdminInviteOut>("/api/admin/partner-invite", { entity_id: entityId });
export const adminExpireStaleBookings = () =>
  post<{ expired_count: number; expired_booking_ids: string[] }>("/api/admin/bookings/expire-stale", {});
export const resetDemo = () => post<{ status: string }>("/api/demo/reset", {});
export const getDemoBotState = (s?: AbortSignal) => request<DemoBotState>("/api/demo/bot-state", {}, s);
export const demoDecideDispatch = (dispatchId: string, decision: "approved" | "rejected") =>
  post<DemoDecisionResult>(`/api/demo/dispatches/${encodeURIComponent(dispatchId)}/decide`, { decision });

// ---- AI Brief ----
export const parseBrief = (text: string, s?: AbortSignal) => post<ParsedBrief>("/api/ai/parse-brief", { text }, s);
