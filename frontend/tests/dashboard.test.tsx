import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ParsedBrief } from "../src/api/types";
import { briefHints, catalogParams, prefill } from "../src/lib/brief";
import { firstName, greeting, uzDate } from "../src/lib/greeting";
import { kpis } from "../src/pages/Dashboard";
import { ADMIN, FakeWS, REGIONS, VENUES, bookingFx, detail, expoQuote, renderFull, roomBlock } from "./helpers";

beforeEach(() => { sessionStorage.clear(); FakeWS.instances = []; vi.stubGlobal("WebSocket", FakeWS); });
afterEach(() => vi.unstubAllGlobals());

const brief = (over: Partial<ParsedBrief> = {}): ParsedBrief => ({
  regions: ["fargona"], preferred_venue_id: null, start_day: 16, duration_days: 2, delegates: 300, rooms_needed: 180, event_format: "Ko‘rgazma & Ekspo",
  std_booths_3x3: 20, vip_booths_6x3: null, needs_translation: false, needs_transfer: true, needs_catering: true, parsed_by: "fallback", confidence: 0.9,
  missing_fields: [], warnings: [], ...over,
});
const dispatchesOf = (...st: string[]) => st.map((status, i) => ({ id: `D${i}`, vendor_type: "venue", vendor_name: "X", payload_summary: "x", amount: 1, status, reassigned_to_id: null, is_backup: false }));
const BOOKINGS = [
  bookingFx({ id: "KRV-2026-845", status: "pending", total_price: 100, dispatches: dispatchesOf("pending", "approved") }),
  bookingFx({ id: "KRV-2026-844", status: "approved", total_price: 256_312_000, dispatches: dispatchesOf("approved") }),
  bookingFx({ id: "KRV-2026-843", status: "rejected", total_price: 999, dispatches: dispatchesOf("rejected") }),
  bookingFx({ id: "KRV-2026-842", status: "partial", total_price: 50, dispatches: dispatchesOf("approved", "pending", "pending") }),
];
const home = (items = BOOKINGS, extra: Parameters<typeof renderFull>[1] = {}) => ({
  "GET /api/bookings": () => ({ body: { items } }),
  "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items: VENUES } }),
  "GET /api/regions": () => ({ body: { view_box: "0 0 760 440", items: REGIONS } }),
  ...extra,
});

describe("sof mantiq", () => {
  it("salomlashuv vaqtga qarab", () => {
    const at = (h: number) => greeting(new Date(2026, 11, 1, h));
    expect([at(2), at(8), at(13), at(19), at(23)]).toEqual(["Xayrli tun", "Xayrli tong", "Xayrli kun", "Xayrli kech", "Xayrli kech"]);
    expect(firstName("  Azimjon  Xolmirzayev ")).toBe("Azimjon");
  });

  it("sana o'zbekcha va brauzer tiliga bog'liq emas", () => {
    expect(uzDate(new Date(2026, 10, 23))).toBe("23-noyabr, dushanba");
    expect(uzDate(new Date(2026, 11, 1))).toBe("1-dekabr, seshanba");
    expect(uzDate(new Date(2026, 0, 4))).toBe("4-yanvar, yakshanba");
  });

  it("KPI faqat haqiqiy bronlardan: bekor qilinganlar faol emas, kutilayotgan javoblar sanaladi", () => {
    expect(kpis(BOOKINGS)).toEqual({ active: 3, approved: 1, waiting: 2, awaitedResponses: 3, approvedTotal: 256_312_000 });
    expect(kpis([])).toEqual({ active: 0, approved: 0, waiting: 0, awaitedResponses: 0, approvedTotal: 0 });
  });

  it("brief -> katalog filtrlari: birinchi hudud, format, sana va delegatga mos sig'im", () => {
    expect(catalogParams(brief()).toString()).toBe(new URLSearchParams({ region: "fargona", format: "Ko‘rgazma & Ekspo", day: "16", cap: "300" }).toString());
    expect(catalogParams(brief({ delegates: 500 })).get("cap")).toBe("450");
    expect(catalogParams(brief({ delegates: 2000 })).get("cap")).toBe("700");
    expect(catalogParams(brief({ delegates: 100 })).has("cap")).toBe(false);          // 300 dan kam: filtr yo'q
    expect(catalogParams(brief({ regions: ["samarqand", "buxoro"] })).get("region")).toBe("samarqand");
    expect(catalogParams(brief({ regions: [], start_day: null, event_format: null, delegates: null })).toString()).toBe("");   // aytilmagan narsa to'qilmaydi
  });

  it("maydon uchun oldindan to'ldirish: sana faqat shu maydonda bo'sh bo'lsa qo'yiladi, davomiylik 1-3 ga cheklanadi", () => {
    const h = briefHints(brief({ duration_days: 5 }));
    const free = { booked: [], pending: [] };
    expect(prefill(h, free)).toEqual({ duration: 3, rooms: 180, std: 20, vip: 0, setupDays: 1, startDay: 16 });
    expect(prefill(h, { booked: [17], pending: [] }).startDay).toBeUndefined();        // 15..18 ichida band kun bor
    expect(prefill(null, free)).toEqual({});
    expect(prefill(briefHints(brief({ std_booths_3x3: null, rooms_needed: null })), free)).toMatchObject({ rooms: 0, std: 0, setupDays: 0 });
  });
});

describe("Bosh sahifa", () => {
  it("salomlashuv, KPI kartalari va oxirgi bronlar backend ma'lumotidan", async () => {
    renderFull("/", home());
    expect(await screen.findByRole("heading", { name: "KARVON — B2B Tadbir Konstruktori" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+ Yangi tadbir yaratish" })).toHaveAttribute("href", "/venues");
    const k = await screen.findByLabelText("Ko‘rsatkichlar");
    await waitFor(() => expect(within(k).getByText("3 ta hamkor javobi kutilmoqda")).toBeInTheDocument());
    expect(within(k).getByText("1 ta tasdiqlangan")).toBeInTheDocument();
    expect(within(k).getByText("256 312 000 so‘m")).toBeInTheDocument();
    expect(within(k).getByText("10-dekabr")).toBeInTheDocument();                       // katalogdagi eng yaqin bo'sh sana
    expect(within(k).getByText("15 ta maydon · 4 055 xona")).toBeInTheDocument();
    const recent = screen.getByLabelText("Oxirgi bronlar");
    expect(within(recent).getAllByRole("link")).toHaveLength(4);
    expect(within(recent).getAllByRole("link")[0]).toHaveAttribute("href", "/bookings/KRV-2026-845");
  });

  it("oxirgi bronlar 5 tadan oshmaydi; bo'sh holatda yo'l-yo'riq", async () => {
    const many = Array.from({ length: 8 }, (_, i) => bookingFx({ id: `KRV-2026-8${40 + i}` }));
    const { unmount } = renderFull("/", home(many));
    expect(within(await screen.findByLabelText("Oxirgi bronlar")).getAllByRole("link")).toHaveLength(5);
    unmount();
    renderFull("/", home([]));
    expect(await screen.findByText(/Hali bron yo‘q/)).toBeInTheDocument();
    expect(screen.getByLabelText("Ko‘rsatkichlar")).toHaveTextContent("Kutilayotgan javob yo‘q");
  });

  it("administrator uchun yozuvlar 'hammasi' deb ataladi", async () => {
    renderFull("/", home(), ADMIN);
    expect(await screen.findByText("Faol bronlar (hammasi)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Barcha bronlar" })).toBeInTheDocument();
  });

  it("hamkor javobi (WebSocket) kelganda KPI o'zi yangilanadi", async () => {
    let items = [bookingFx({ status: "pending", dispatches: dispatchesOf("pending") })];
    renderFull("/", home(items, { "GET /api/bookings": () => ({ body: { items } }) }));
    expect(await screen.findByText("1 ta hamkor javobi kutilmoqda")).toBeInTheDocument();
    await waitFor(() => expect(FakeWS.instances.length).toBeGreaterThan(0));
    items = [bookingFx({ status: "approved", total_price: 5_000_000, dispatches: dispatchesOf("approved") })];
    act(() => FakeWS.instances[0].emit({ type: "booking_updated", booking_id: "KRV-2026-842", status: "approved" }));
    expect(await screen.findByText("5 000 000 so‘m")).toBeInTheDocument();
    expect(screen.getByText("Kutilayotgan javob yo‘q")).toBeInTheDocument();
  });

  it("bronlar yuklanmasa xato va 'Qayta urinish'", async () => {
    let fail = true;
    renderFull("/", home(BOOKINGS, { "GET /api/bookings": () => (fail ? { status: 500, body: { error: { code: "X", message: "Server xatosi." } } } : { body: { items: [] } }) }));
    expect(await screen.findByText("Server xatosi.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Qayta urinish" }));
    expect(await screen.findByText(/Hali bron yo‘q/)).toBeInTheDocument();
  });
});

describe("AI Brief maydoni", () => {
  it("namuna matnni to'ldiradi; bo'sh matn bilan tahlil o'chiq; hisoblagich ko'rinadi", async () => {
    renderFull("/", home());
    const analyze = await screen.findByRole("button", { name: "Tahlil qilish" });
    expect(analyze).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Namuna 1" }));
    expect((screen.getByLabelText("Tadbir tavsifi") as HTMLTextAreaElement).value).toContain("Farg‘onada 300 kishilik");
    expect(analyze).toBeEnabled();
    expect(screen.getByText(/\/ 4000/)).toBeInTheDocument();
  });

  it("tahlil: matn backendga ketadi, ajratilgan parametrlar o'zbekcha ko'rsatiladi", async () => {
    const { of } = renderFull("/", home(BOOKINGS, { "POST /api/ai/parse-brief": () => ({ body: brief() }) }));
    await userEvent.type(await screen.findByLabelText("Tadbir tavsifi"), "16-dekabrdan Farg'onada forum");
    await userEvent.click(screen.getByRole("button", { name: "Tahlil qilish" }));
    const r = await screen.findByTestId("brief-result");
    expect(of("POST /api/ai/parse-brief")[0].body).toEqual({ text: "16-dekabrdan Farg'onada forum" });
    expect(within(r).getByText("Farg‘ona")).toBeInTheDocument();                       // kalit emas, nom
    expect(within(r).getByText("16–17-dekabr (2 kun)")).toBeInTheDocument();
    expect(within(r).getByText("300 kishi")).toBeInTheDocument();
    expect(within(r).getByText("180 ta")).toBeInTheDocument();
    expect(within(r).getByText("20 ta 3×3")).toBeInTheDocument();
    expect(within(r).getByText("Transfer")).toBeInTheDocument();
    expect(within(r).getByText(/Avtomatik tahlil \(qoidalar\)/)).toBeInTheDocument();
    expect(within(r).getByText("90%")).toBeInTheDocument();
  });

  it("aytilmagan qiymatlar 'aytilmagan' deb ko'rsatiladi va taxmin qilinmaydi", async () => {
    renderFull("/", home(BOOKINGS, { "POST /api/ai/parse-brief": () => ({ body: brief({ regions: [], start_day: null, duration_days: null, delegates: null, rooms_needed: null, std_booths_3x3: null,
      event_format: "Konferensiya & Forum", needs_transfer: false, needs_catering: false, confidence: 0.18, missing_fields: ["regions", "start_day", "duration_days", "delegates"],
      warnings: ["Faqat dekabr oyi qo‘llab-quvvatlanadi: sana olinmadi."] }) }) }));
    await userEvent.type(await screen.findByLabelText("Tadbir tavsifi"), "Forum kerak");
    await userEvent.click(screen.getByRole("button", { name: "Tahlil qilish" }));
    const r = await screen.findByTestId("brief-result");
    expect(within(r).getAllByText("aytilmagan").length).toBeGreaterThanOrEqual(4);
    expect(within(r).getByText(/Aytilmagan:/)).toHaveTextContent("hudud, boshlanish sanasi, davomiylik, ishtirokchilar soni");
    expect(within(r).getByText(/Faqat dekabr oyi/)).toBeInTheDocument();
  });

  it("xato (429) o'zbekcha ko'rsatiladi; matn o'zgarsa eski natija yo'qoladi", async () => {
    let fail = true;
    renderFull("/", home(BOOKINGS, { "POST /api/ai/parse-brief": () => (fail ? { status: 429, body: { error: { code: "RATE_LIMITED", message: "So‘rovlar juda ko‘p. Bir daqiqadan keyin qayta urinib ko‘ring." } } } : { body: brief() }) }));
    await userEvent.type(await screen.findByLabelText("Tadbir tavsifi"), "matn");
    await userEvent.click(screen.getByRole("button", { name: "Tahlil qilish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("So‘rovlar juda ko‘p");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Tahlil qilish" }));
    await screen.findByTestId("brief-result");
    await userEvent.type(screen.getByLabelText("Tadbir tavsifi"), " yana");
    expect(screen.queryByTestId("brief-result")).not.toBeInTheDocument();
  });

  it("'Mos maydonlarni ko'rish': katalogga filtrlar bilan o'tadi (API so'rovi parametrlari)", async () => {
    const { calls } = renderFull("/", home(BOOKINGS, { "POST /api/ai/parse-brief": () => ({ body: brief() }) }));
    await userEvent.type(await screen.findByLabelText("Tadbir tavsifi"), "forum");
    await userEvent.click(screen.getByRole("button", { name: "Tahlil qilish" }));
    await userEvent.click(await screen.findByRole("button", { name: /Mos maydonlarni ko‘rish/ }));
    expect(await screen.findByRole("heading", { name: /1-qadam: Tadbiringiz uchun zal tanlang/ })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Tadbir yaratish bosqichlari" })).toBeInTheDocument();
    await waitFor(() => {
      const last = calls.filter((c) => c.key === "GET /api/venues").at(-1)!;
      expect(new URLSearchParams(last.search).toString()).toBe(new URLSearchParams({ region: "fargona", day: "16", format: "Ko‘rgazma & Ekspo", min_cap: "300" }).toString());
    });
    expect(screen.getByLabelText("Viloyat")).toHaveValue("fargona");
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).brief).toMatchObject({ startDay: 16, duration: 2, rooms: 180, std: 20, delegates: 300 });
  });

  it("brief maydon sahifasini oldindan to'ldiradi: davomiylik, xona, stend, bo'sh sana", async () => {
    sessionStorage.setItem("karvon.draft.v1", JSON.stringify({ venueId: null, brief: briefHints(brief()) }));
    renderFull("/venues/v-far-1", {
      "GET /api/venues/v-far-1": () => ({ body: detail() }),
      "POST /api/quote/room-block": ({ body }) => ({ body: roomBlock({ required_rooms: body.required_rooms, covered_rooms: body.required_rooms }) }),
      "POST /api/quote/expo": () => ({ body: expoQuote({ std_booths_3x3: 20 }) }),
    });
    await screen.findByRole("grid");
    await waitFor(() => expect(screen.getByRole("gridcell", { name: /^16-dekabr/ })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("button", { name: "2 kun" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Kerakli xonalar soni")).toHaveValue(180);
    expect(screen.getByText("20", { selector: "span[aria-live]" })).toBeInTheDocument();     // standart stend hisoblagichi
  });

  it("maydonda sana band bo'lsa taxmin qilinmaydi: boshqa tanlovlar to'ldiriladi, sana bo'sh qoladi", async () => {
    sessionStorage.setItem("karvon.draft.v1", JSON.stringify({ venueId: null, brief: briefHints(brief({ start_day: 13 })) }));   // 13 band
    renderFull("/venues/v-far-1", {
      "GET /api/venues/v-far-1": () => ({ body: detail() }),
      "POST /api/quote/room-block": ({ body }) => ({ body: roomBlock({ required_rooms: body.required_rooms }) }),
      "POST /api/quote/expo": () => ({ body: expoQuote() }),
    });
    await screen.findByRole("grid");
    await waitFor(() => expect(screen.getByLabelText("Kerakli xonalar soni")).toHaveValue(180));
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("tanlanmagan");
    expect(screen.getByRole("gridcell", { name: /^13-dekabr/ })).toBeDisabled();
  });
});
