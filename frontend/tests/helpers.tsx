import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import type { ExpoQuote, Region, RoomBlock, VenueDetail, VenueListItem } from "../src/api/types";
import { DraftProvider } from "../src/state/draft";

export const venue = (over: Partial<VenueListItem> = {}): VenueListItem => ({
  id: "v-far-1", name: "Farg‘ona Business & Expo Pavilyoni", city: "Farg‘ona", region_key: "fargona", arch_type: "expo",
  arch_label: "Ko‘rgazma & Forum Markazi", capacity: 750, expo_sqm: 1800, max_kw: 200, base_rooms: 110, city_pool_rooms: 215,
  price_per_day: 18_500_000, next_free_day: 10, formats: ["Konferensiya & Forum", "Ko‘rgazma & Ekspo"], data_source: "demo", ...over,
});
export const VENUES: VenueListItem[] = [
  venue(),
  venue({ id: "v-sam-1", name: "Silk Road Samarkand Kongress Markazi", city: "Samarqand", region_key: "samarqand", arch_type: "congress", arch_label: "Mehmonxona Kongress Xolli", capacity: 950, base_rooms: 240, city_pool_rooms: 600, price_per_day: 24_000_000, next_free_day: 10, formats: ["Konferensiya & Forum"] }),
  venue({ id: "v-tsh-1", name: "CAEx Uzbekistan", city: "Toshkent shahri", region_key: "toshkent_city", price_per_day: 38_000_000 }),
  venue({ id: "v-tsh-2", name: "Tashkent City Congress Hall", city: "Toshkent shahri", region_key: "toshkent_city", price_per_day: 32_000_000, next_free_day: null }),
];
export const REGIONS: Region[] = [
  { key: "fargona", name: "Farg‘ona", lat: 40.38, lon: 71.78, map_x: 625, map_y: 265, polygon_svg: "M 0 0 L 10 0 L 10 10 Z", label: { lx: 0, ly: 18, px: 0, py: 25, hc: "uz-fa" } },
  { key: "samarqand", name: "Samarqand", lat: 39.65, lon: 66.96, map_x: 446, map_y: 295, polygon_svg: "M 20 0 L 30 0 L 30 10 Z", label: { lx: -6, ly: 17, px: -4, py: -33, hc: "uz-sa" } },
  { key: "toshkent_city", name: "Toshkent sh.", lat: 41.31, lon: 69.28, map_x: 547, map_y: 219, polygon_svg: "M 40 0 L 50 0 L 50 10 Z", label: { lx: -11, ly: -10, px: -24, py: -48, hc: "uz-tk" } },
  { key: "buxoro", name: "Buxoro", lat: 39.77, lon: 64.42, map_x: 356, map_y: 282, polygon_svg: "M 60 0 L 70 0 L 70 10 Z", label: { lx: 0, ly: 17, px: -6, py: -33, hc: "uz-bu" } },
];

export const detail = (over: Partial<VenueDetail> = {}): VenueDetail => ({
  ...venue(), address: "Ahmad al-Farg‘oniy ko‘chasi, 45", specs: { hallSize: "1 800 m² (45 tagacha ekspo-stend)", led: "8 × 4 m LED" },
  booked_days: [1, 7, 13, 14, 20, 27, 29], pending_days: [12],
  addons: [
    { id: "a-far-rooms", vendor_type: "hotel", category: "Xonalar bloki", name: "40 ta xona (Asia Fergana Hotel, 1 kecha)", provider_name: "Asia Fergana Hotel", price_per_day: 19_500_000 },
    { id: "a-far-expo", vendor_type: "expo_av", category: "Ko‘rgazma stendlari", name: "25 ta standart modulli stend", provider_name: "Vodiy Expo Service", price_per_day: 12_000_000 },
    { id: "a-far-travel", vendor_type: "catering_transfer", category: "Transfer & Keytering", name: "3 ta mikroavtobus + kofe-breyk", provider_name: "Fergana Travel Hub", price_per_day: 7_900_000 },
  ],
  partner_hotels: [], ...over,
});

export const roomBlock = (over: Partial<RoomBlock> = {}): RoomBlock => ({
  required_rooms: 180, covered_rooms: 180, is_split: true, shortage: 0, nights: 1, total_room_block_cost: 77_000_000, availability_checked: false,
  warning: null, availability_note: "Taxminiy taqsimot. Xonalar hamkor tasdig‘idan keyingina kafolatlanadi.",
  allocations: [
    { hotel_id: "ph-far-0", hotel_name: "Farg‘ona Business Hotel (Asosiy)", rooms: 110, distance_km: 0, price_per_room_night: 450_000, subtotal: 49_500_000 },
    { hotel_id: "ph-far-1", hotel_name: "Asia Fergana Partner Hotel", rooms: 45, distance_km: 1.4, price_per_room_night: 400_000, subtotal: 18_000_000 },
    { hotel_id: "ph-far-2", hotel_name: "Grand Fergana Boutique", rooms: 25, distance_km: 2.1, price_per_room_night: 380_000, subtotal: 9_500_000 },
  ], ...over,
});

export const expoQuote = (over: Partial<ExpoQuote> = {}): ExpoQuote => ({
  std_booths_3x3: 20, vip_booths_6x3: 0, setup_days: 0, net_sqm: 180, used_sqm: 261, sqm_limit: 1800, sqm_percent: 14.5, used_kw: 24, kw_limit: 200,
  kw_percent: 12, booth_cost: 9_000_000, setup_cost: 0, expo_cost: 9_000_000, is_valid: true, violations: [], message: null, ...over,
});

type Reply = { status?: number; body: unknown };
type Handler = (req: { url: URL; body?: any }) => Reply | Promise<Reply>;

/** fetch ni "METHOD /yo'l" bo'yicha marshrutlaydi va chaqiruvlarni yozib boradi. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { key: string; search: string; body?: any; init?: RequestInit }[] = [];
  const fn = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const key = `${init?.method ?? "GET"} ${url.pathname}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, search: url.search, body, init });
    const h = routes[key];
    if (!h) throw new Error("kutilmagan so'rov: " + key);
    const { status = 200, body: out } = await h({ url, body });
    return new Response(JSON.stringify(out), { status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return { fn, calls, of: (key: string) => calls.filter((c) => c.key === key) };
}

export function renderApp(ui: ReactElement, path = "/", routePath = "*") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider>
        <DraftProvider>
          <Routes>
            <Route path={routePath} element={ui} />
            <Route path="/venues/:id" element={<div data-testid="opened-detail">Detail sahifasi</div>} />
          </Routes>
        </DraftProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}


// ---------------- to'liq ilova (auth + routing) uchun ----------------
import { AuthProvider } from "../src/state/auth";
import { I18nProvider } from "../src/state/i18n";
import App from "../src/App";
import type { Booking, BookingPreview, User } from "../src/api/types";

export const USER: User = { id: 2, email: "org@test.uz", full_name: "Tashkilotchi Bir", role: "organizer" };
export const ADMIN: User = { id: 1, email: "admin@test.uz", full_name: "Admin", role: "admin" };

export class FakeWS {
  static instances: FakeWS[] = [];
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: string) { FakeWS.instances.push(this); }
  emit(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
}

export const previewFx = (over: Partial<BookingPreview> = {}): BookingPreview => ({
  venue_name: "Farg‘ona Business & Expo Pavilyoni", date_start: "2026-12-16", duration_days: 2, setup_days: 1,
  breakdown: { hall_cost: 37_000_000, addons_cost: 15_800_000, room_block_cost: 154_000_000, expo_cost: 22_050_000 },
  subtotal: 228_850_000, vat_amount: 27_462_000, total_price: 256_312_000,
  tax_note: "QQS (12%) taxminiy hisob: yuridik va soliq tekshiruvidan o‘tmagan, rasmiy hisob-faktura emas.",
  lines: [
    { vendor_type: "venue", vendor_name: "Farg‘ona Business & Expo Pavilyoni", summary: "16–17-dekabr (2 kun) · zal ijarasi", amount: 37_000_000 },
    { vendor_type: "hotel", vendor_name: "Farg‘ona Business Hotel (Asosiy)", summary: "16–17-dekabr (2 tun) · 110 ta xona", amount: 99_000_000 },
    { vendor_type: "catering_transfer", vendor_name: "Fergana Travel Hub", summary: "16–17-dekabr · 3 ta mikroavtobus", amount: 15_800_000 },
  ],
  skipped_addon_ids: [], room_block: null, expo: null, can_submit: true, blockers: [], ...over,
});

export const bookingFx = (over: Partial<Booking> = {}): Booking => ({
  id: "KRV-2026-842", venue_id: "v-far-1", venue_name: "Farg‘ona Business & Expo Pavilyoni", org_name: "Silk Road Consulting Group MChJ",
  org_inn: "309482715", date_start: "2026-12-16", duration_days: 2, setup_days: 1, subtotal: 228_850_000, vat_amount: 27_462_000,
  total_price: 256_312_000, platform_commission: null, contract_hash: "sha256:abc", status: "pending", created_at: "2026-11-23T10:00:00+00:00",
  dispatches: [
    { id: "DSP-842-1", vendor_type: "venue", vendor_name: "Farg‘ona Business & Expo Pavilyoni", payload_summary: "16–17-dekabr · zal ijarasi", amount: 37_000_000, status: "approved", reassigned_to_id: null, is_backup: false },
    { id: "DSP-842-6", vendor_type: "catering_transfer", vendor_name: "Fergana Travel Hub", payload_summary: "3 ta mikroavtobus", amount: 15_800_000, status: "reassigned", reassigned_to_id: "DSP-842-7", is_backup: false },
    { id: "DSP-842-7", vendor_type: "catering_transfer", vendor_name: "Farg‘ona Express Logistics (Zaxira)", payload_summary: "3 ta mikroavtobus (Zaxira hamkor)", amount: 16_400_000, status: "pending", reassigned_to_id: null, is_backup: true },
  ], ...over,
});

/** Butun ilova: haqiqiy routing, AuthProvider va qoralama. `me=null` bo'lsa /api/auth/me 401 beradi. */
export function renderFull(path: string, routes: Record<string, Handler>, me: User | null = USER) {
  const api = mockApi({
    "GET /api/auth/me": () => (me ? { body: me } : { status: 401, body: { error: { code: "UNAUTHORIZED", message: "Kirish talab qilinadi. Tizimga kiring." } } }),
    ...routes,
  });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider><AuthProvider><DraftProvider><App /></DraftProvider></AuthProvider></I18nProvider>
    </MemoryRouter>,
  );
  return { ...api, ...view };
}
