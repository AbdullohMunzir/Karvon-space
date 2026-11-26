import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, FakeWS, bookingFx, previewFx, renderFull } from "./helpers";

beforeEach(() => { sessionStorage.clear(); FakeWS.instances = []; vi.stubGlobal("WebSocket", FakeWS); window.confirm = vi.fn(() => true); });
afterEach(() => vi.unstubAllGlobals());

const DRAFT = { venueId: "v-far-1", startDay: 16, duration: 2, rooms: 180, std: 20, vip: 4, setupDays: 1, addonIds: ["a-far-travel"] };
const setDraft = (d: object = DRAFT) => sessionStorage.setItem("karvon.draft.v1", JSON.stringify(d));
const err = (status: number, code: string, message: string) => () => ({ status, body: { error: { code, message } } });

describe("Smeta va bron sahifasi", () => {
  it("tanlov bo'lmasa katalogga yo'naltiradi", async () => {
    renderFull("/booking", {});
    expect(await screen.findByText("Avval maydon va sanani tanlang")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Maydonlarga o‘tish" })).toHaveAttribute("href", "/venues");
  });

  it("preview'ga FAQAT tanlovlar yuboriladi (narx yo'q); smeta backend qiymatlari bilan chiqadi", async () => {
    setDraft();
    const { of } = renderFull("/booking", { "POST /api/bookings/preview": () => ({ body: previewFx() }) });
    expect(await screen.findByText("Korporativ smeta")).toBeInTheDocument();
    const body = of("POST /api/bookings/preview")[0].body;
    expect(body).toEqual({ venue_id: "v-far-1", start_day: 16, duration_days: 2, addon_ids: ["a-far-travel"], room_block_override: 180,
      expo_config: { std_booths_3x3: 20, vip_booths_6x3: 4, setup_days: 1 } });
    expect(Object.keys(body).some((k) => /price|cost|total|subtotal/.test(k))).toBe(false);
    expect(screen.getByTestId("total")).toHaveTextContent("256 312 000 so‘m");
    expect(screen.getByText("27 462 000 so‘m")).toBeInTheDocument();
    expect(screen.getByText(/taxminiy hisob: yuridik va soliq tekshiruvidan o‘tmagan/)).toBeInTheDocument();
    const partners = screen.getByLabelText("Hamkorlar");
    expect(within(partners).getAllByRole("listitem")).toHaveLength(3);
    expect(within(partners).getByText("99 000 000 so‘m")).toBeInTheDocument();
    expect(screen.queryByText(/komissiya/i)).not.toBeInTheDocument();
  });

  it("STIR faqat 9 raqam; nom va STIR to'g'ri bo'lguncha 'Bron yuborish' o'chiq", async () => {
    setDraft();
    renderFull("/booking", { "POST /api/bookings/preview": () => ({ body: previewFx() }) });
    await screen.findByText("Korporativ smeta");
    const send = screen.getByRole("button", { name: "Bron yuborish" });
    expect(send).toBeDisabled();
    const inn = screen.getByLabelText("STIR (9 raqam)");
    await userEvent.type(inn, "30a94-82715999");
    expect(inn).toHaveValue("309482715");                                  // harflar tashlandi, 9 ta bilan cheklandi
    expect(send).toBeDisabled();                                           // nom hali yo'q
    await userEvent.type(screen.getByLabelText("Kompaniya / agentlik nomi"), "Si");
    expect(send).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Kompaniya / agentlik nomi"), "lk Road MChJ");
    expect(send).toBeEnabled();
    await userEvent.clear(inn); await userEvent.type(inn, "12345");
    expect(screen.getByText("STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.")).toBeInTheDocument();
    expect(send).toBeDisabled();
  });

  it("STIR: bo'shliq/tire bilan qo'yilgan raqam ham to'g'ri 9 raqamga aylanadi (nusxalash-qo'yish)", async () => {
    setDraft();
    renderFull("/booking", { "POST /api/bookings/preview": () => ({ body: previewFx() }) });
    await screen.findByText("Korporativ smeta");
    const inn = screen.getByLabelText("STIR (9 raqam)");
    await userEvent.click(inn);
    await userEvent.paste("309 482-715 ");
    expect(inn).toHaveValue("309482715");
    await userEvent.clear(inn);
    await userEvent.paste("12345678901234");
    expect(inn).toHaveValue("123456789");                                  // 9 dan ortig'i kesiladi
  });

  it("bron yuboriladi: to'g'ri tana, qoralama tozalanadi, holat sahifasi ochiladi", async () => {
    setDraft();
    const { of } = renderFull("/booking", {
      "POST /api/bookings/preview": () => ({ body: previewFx() }),
      "POST /api/bookings": () => ({ status: 201, body: bookingFx() }),
      "GET /api/bookings/KRV-2026-842": () => ({ body: bookingFx() }),
    });
    await screen.findByText("Korporativ smeta");
    await userEvent.type(screen.getByLabelText("Kompaniya / agentlik nomi"), "  Silk Road Consulting Group MChJ ");
    await userEvent.type(screen.getByLabelText("STIR (9 raqam)"), "309482715");
    await userEvent.click(screen.getByRole("button", { name: "Bron yuborish" }));
    expect(await screen.findByText("#KRV-2026-842")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Bron yuborildi");
    const sent = of("POST /api/bookings")[0].body;
    expect(sent).toMatchObject({ venue_id: "v-far-1", start_day: 16, org_name: "Silk Road Consulting Group MChJ", org_inn: "309482715", room_block_override: 180 });
    expect(sessionStorage.getItem("karvon.draft.v1")).toContain('"venueId":null');
  });

  it("to'siq (sana band, xona yetmaydi): sabab ko'rsatiladi va yuborish bloklanadi", async () => {
    setDraft();
    renderFull("/booking", { "POST /api/bookings/preview": () => ({ body: previewFx({ can_submit: false, blockers: ["15-dekabr sanasi band. Boshqa sana tanlang."] }) }) });
    await screen.findByText("Korporativ smeta");
    expect(screen.getByRole("alert")).toHaveTextContent("15-dekabr sanasi band");
    await userEvent.type(screen.getByLabelText("Kompaniya / agentlik nomi"), "Silk Road MChJ");
    await userEvent.type(screen.getByLabelText("STIR (9 raqam)"), "309482715");
    expect(screen.getByRole("button", { name: "Bron yuborish" })).toBeDisabled();
  });

  it("yuborishda 409: backend xabari ko'rsatiladi va smeta qayta yuklanadi", async () => {
    setDraft();
    const { of } = renderFull("/booking", {
      "POST /api/bookings/preview": () => ({ body: previewFx() }),
      "POST /api/bookings": err(409, "DATES_NOT_AVAILABLE", "16-dekabr sanasi band. Boshqa sana tanlang."),
    });
    await screen.findByText("Korporativ smeta");
    await userEvent.type(screen.getByLabelText("Kompaniya / agentlik nomi"), "Silk Road MChJ");
    await userEvent.type(screen.getByLabelText("STIR (9 raqam)"), "309482715");
    const before = of("POST /api/bookings/preview").length;
    await userEvent.click(screen.getByRole("button", { name: "Bron yuborish" }));
    expect(await screen.findByText("16-dekabr sanasi band. Boshqa sana tanlang.")).toBeInTheDocument();
    await waitFor(() => expect(of("POST /api/bookings/preview").length).toBeGreaterThan(before));
    expect(screen.getByRole("button", { name: "Bron yuborish" })).toBeEnabled();                    // qayta urinish mumkin
  });

  it("preview xatosi: tushunarli xabar va 'Qayta urinish'", async () => {
    setDraft();
    renderFull("/booking", { "POST /api/bookings/preview": err(422, "VALIDATION_ERROR", "Tanlangan sanalar (montaj kunlari bilan) dekabr oyidan chiqib ketdi.") });
    expect(await screen.findByText(/dekabr oyidan chiqib ketdi/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Qayta urinish" })).toBeInTheDocument();
  });

  it("eski sessiyadagi o'chirilgan xizmat ID si bo'lsa, smeta o'zi tozalanib qayta hisoblaydi", async () => {
    setDraft({ venueId: "v-far-1", startDay: 16, duration: 1, rooms: 0, std: 0, vip: 0, setupDays: 0, addonIds: ["a-removed-addon", "a-far-travel"] });
    const { of } = renderFull("/booking", {
      "POST /api/bookings/preview": ({ body }) => {
        if (body.addon_ids.includes("a-removed-addon")) {
          return { status: 422, body: { error: { code: "VALIDATION_ERROR", message: "Tanlangan xizmat topilmadi yoki bu maydonga tegishli emas." } } };
        }
        return { body: previewFx() };
      },
      "GET /api/venues/v-far-1": () => ({
        body: {
          id: "v-far-1",
          addons: [{ id: "a-far-travel", vendor_type: "transport", category: "Transport", name: "3 ta mikroavtobus", provider_name: "Fergana Trans Fleet", price_per_day: 3_400_000 }],
          partner_hotels: [],
          booked_days: [],
          pending_days: [],
          formats: ["Konferensiya & Forum"],
          specs: {},
          name: "Farg‘ona Business & Expo Pavilyoni",
          city: "Farg‘ona",
          region_key: "fargona",
          arch_type: "expo",
          arch_label: "Ekspo",
          capacity: 750,
          expo_sqm: 1800,
          max_kw: 200,
          base_rooms: 110,
          city_pool_rooms: 220,
          price_per_day: 18_500_000,
          next_free_day: 10,
          data_source: "demo",
        },
      }),
    });
    expect(await screen.findByText("Korporativ smeta")).toBeInTheDocument();
    expect(of("POST /api/bookings/preview").at(-1)!.body.addon_ids).toEqual(["a-far-travel"]);
  });
});

describe("Bronlar ro'yxati va jonli holat", () => {
  it("ro'yxat: maydon nomi, sana, jami va holat; bo'sh holat", async () => {
    renderFull("/bookings", { "GET /api/bookings": () => ({ body: { items: [bookingFx(), bookingFx({ id: "KRV-2026-841", status: "approved", venue_name: "Silk Road Samarkand" })] } }) });
    const list = await screen.findByLabelText("Bronlar");
    expect(within(list).getAllByRole("link")).toHaveLength(2);
    expect(within(list).getByText("Hamkorlar javobi kutilmoqda")).toBeInTheDocument();
    expect(within(list).getByText("Tasdiqlandi")).toBeInTheDocument();
    expect(within(list).getAllByText("16–17-dekabr, 2026")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Mening bronlarim" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Demo holatni tiklash" })).not.toBeInTheDocument();     // admin emas
  });

  it("bo'sh ro'yxat: yo'l-yo'riq", async () => {
    renderFull("/bookings", { "GET /api/bookings": () => ({ body: { items: [] } }) });
    expect(await screen.findByText("Hali bron yo‘q")).toBeInTheDocument();
  });

  it("admin: 'Demo holatni tiklash' tasdiq so'raydi va backendga boradi; faqat shundan keyin ro'yxat yangilanadi", async () => {
    let n = 0;
    const { of } = renderFull("/bookings", {
      "GET /api/bookings": () => ({ body: { items: n++ === 0 ? [bookingFx()] : [] } }),
      "POST /api/demo/reset": () => ({ body: { status: "reset" } }),
    }, ADMIN);
    expect(await screen.findByRole("heading", { name: "Barcha bronlar" })).toBeInTheDocument();
    window.confirm = vi.fn(() => false);
    await userEvent.click(screen.getByRole("button", { name: "Demo holatni tiklash" }));
    expect(of("POST /api/demo/reset")).toHaveLength(0);                                  // rad etilsa hech narsa yuborilmaydi
    window.confirm = vi.fn(() => true);
    await userEvent.click(screen.getByRole("button", { name: "Demo holatni tiklash" }));
    expect(await screen.findByText("Demo holat tiklandi.")).toBeInTheDocument();
    expect(await screen.findByText("Hali bron yo‘q")).toBeInTheDocument();
  });

  it("bron holati: hamkorlar javobi, zaxiraga o'tish, hisob; komissiya tashkilotchiga ko'rinmaydi", async () => {
    renderFull("/bookings/KRV-2026-842", { "GET /api/bookings/KRV-2026-842": () => ({ body: bookingFx() }) });
    expect(await screen.findByText("#KRV-2026-842")).toBeInTheDocument();
    expect(screen.getByText("1 / 2 tasdiqladi")).toBeInTheDocument();                  // zaxiraga o'tgani hisobga kirmaydi
    const list = screen.getByLabelText("Hamkorlar");
    expect(within(list).getByText("Zaxiraga o‘tdi")).toBeInTheDocument();
    expect(within(list).getByText(/zaxira$/i)).toBeInTheDocument();
    expect(screen.getByText("256 312 000 so‘m")).toBeInTheDocument();
    expect(screen.queryByText(/komissiyasi/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bron yuborildi/)).not.toBeInTheDocument();             // yangi yaratilmagan
  });

  it("admin komissiyani ko'radi", async () => {
    renderFull("/bookings/KRV-2026-842", { "GET /api/bookings/KRV-2026-842": () => ({ body: bookingFx({ platform_commission: 18_308_000 }) }) }, ADMIN);
    expect(await screen.findByText("18 308 000 so‘m")).toBeInTheDocument();
  });

  it("jonli yangilanish: hamkor javobi (WebSocket hodisasi) sahifani qayta yuklamasdan holatni o'zgartiradi", async () => {
    let status = "pending";
    const { of } = renderFull("/bookings/KRV-2026-842", {
      "GET /api/bookings/KRV-2026-842": () => ({ body: bookingFx({ status, dispatches: bookingFx().dispatches.map((d) => (d.id === "DSP-842-7" ? { ...d, status } : d)) }) }),
    });
    await screen.findByText("#KRV-2026-842");
    expect(screen.getAllByText("Hamkorlar javobi kutilmoqda").length).toBeGreaterThan(0);
    await waitFor(() => expect(FakeWS.instances.length).toBeGreaterThan(0));
    const before = of("GET /api/bookings/KRV-2026-842").length;
    act(() => FakeWS.instances[0].emit({ type: "ready" }));
    await new Promise((r) => setTimeout(r, 450));
    expect(of("GET /api/bookings/KRV-2026-842").length).toBe(before);                 // 'ready' qayta yuklamaydi
    status = "approved";
    act(() => FakeWS.instances[0].emit({ type: "booking_updated", booking_id: "KRV-2026-842", status: "approved" }));
    expect(await screen.findByText("Barcha hamkorlar tasdiqladi: sanalar sizga band qilindi.")).toBeInTheDocument();
    expect(screen.getByText("2 / 2 tasdiqladi")).toBeInTheDocument();
  });

  it("begonaning broni: 404 holati", async () => {
    renderFull("/bookings/KRV-2026-841", { "GET /api/bookings/KRV-2026-841": err(404, "BOOKING_NOT_FOUND", "Bron topilmadi.") });
    expect(await screen.findByRole("heading", { name: "Bron topilmadi" })).toBeInTheDocument();
  });

  it("volontyorlar va poligrafiya tanlovlari preview payload va smetada ko'rinadi", async () => {
    setDraft({
      venueId: "v-far-1",
      startDay: 16,
      duration: 2,
      rooms: 0,
      std: 0,
      vip: 0,
      setupDays: 0,
      addonIds: [],
      volunteersCount: 8,
      polygraphy: { banner_count: 1, rollup_count: 2, x_stand_count: 2, delegate_pack_count: 100 },
    });
    const { of } = renderFull("/booking", {
      "POST /api/bookings/preview": () => ({
        body: previewFx({
          volunteers_cost: 5_600_000,
          polygraphy_cost: 11_640_000,
          volunteers_count: 8,
          polygraphy_config: { banner_count: 1, rollup_count: 2, x_stand_count: 2, delegate_pack_count: 100 },
          lines: [
            ...previewFx().lines,
            { vendor_type: "volunteers", vendor_name: "Karvon Volunteers Agency", summary: "8 ta volontyor × 2 kun", amount: 5_600_000 },
            { vendor_type: "polygraphy", vendor_name: "Karvon Print Studio", summary: "Banner, Roll-up, X-stend, 100 ta payok", amount: 11_640_000 },
          ],
        }),
      }),
    });
    expect(await screen.findByText("Korporativ smeta")).toBeInTheDocument();
    const sent = of("POST /api/bookings/preview")[0].body;
    expect(sent.volunteers_config).toEqual({ count: 8 });
    expect(sent.polygraphy_config).toEqual({ banner_count: 1, rollup_count: 2, x_stand_count: 2, delegate_pack_count: 100 });
    expect(screen.getByText("Volontyorlar jamoasi")).toBeInTheDocument();
    expect(screen.getByText("Poligrafiya va payoklar")).toBeInTheDocument();
    const partners = screen.getByLabelText("Hamkorlar");
    expect(within(partners).getByText("Volontyorlar")).toBeInTheDocument();
    expect(within(partners).getByText("Poligrafiya")).toBeInTheDocument();
  });
});
