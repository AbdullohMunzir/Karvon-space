import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VenueDetailPage from "../src/pages/VenueDetail";
import { detail, expoQuote, mockApi, renderApp, roomBlock } from "./helpers";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const setup = (over: Parameters<typeof mockApi>[0] = {}, d = detail()) =>
  mockApi({
    "GET /api/venues/v-far-1": () => ({ body: d }),
    "POST /api/quote/room-block": ({ body }) => ({
      body: roomBlock({
        required_rooms: body.required_rooms,
        covered_rooms: body.required_rooms,
        nights: body.nights,
        availability_checked: body.start_day !== undefined,
      }),
    }),
    "POST /api/quote/expo": ({ body }) => ({
      body: expoQuote({
        std_booths_3x3: body.std_booths_3x3,
        vip_booths_6x3: body.vip_booths_6x3,
        setup_days: body.setup_days,
      }),
    }),
    "POST /api/quote/extras": ({ body }) => {
      const days = Math.max(1, body.duration_days ?? 1);
      const vc = body.volunteers_count ?? 0;
      const bc = body.banner_count ?? 0;
      const rc = body.rollup_count ?? 0;
      const xc = body.x_stand_count ?? 0;
      const pc = body.delegate_pack_count ?? 0;
      const volunteers_cost = vc * days * 350_000;
      const polygraphy_cost = bc * 1_800_000 + rc * 450_000 + xc * 220_000 + pc * 85_000;
      return {
        body: {
          recommended_volunteers: 8,
          recommended_delegate_packs: 150,
          volunteers_count: vc,
          banner_count: bc,
          rollup_count: rc,
          x_stand_count: xc,
          delegate_pack_count: pc,
          volunteers_cost,
          polygraphy_cost,
          total_extras_cost: volunteers_cost + polygraphy_cost,
          unit_prices: { volunteer_per_day: 350_000, banner: 1_800_000, rollup: 450_000, x_stand: 220_000, delegate_pack: 85_000 },
          volunteers_summary: vc > 0 ? `${vc} ta volontyor × ${days} kun` : null,
          polygraphy_summary: polygraphy_cost > 0 ? `${bc} banner, ${rc} roll-up, ${xc} pauk, ${pc} payok` : null,
        },
      };
    },
    ...over,
  });

const open = () => renderApp(<VenueDetailPage />, "/venues/v-far-1", "/venues/:id");
const day = (d: number) => screen.getByRole("gridcell", { name: new RegExp(`^${d}-dekabr`) });
const enableRooms = () => userEvent.click(screen.getByRole("button", { name: "Ha, xonalar kerak" }));
const enableExpo = () => userEvent.click(screen.getByRole("button", { name: "Ha, stendlar bo‘ladi" }));

describe("Maydon sahifasi", () => {
  it("pasport, narx va demo belgisini ko'rsatadi", async () => {
    setup();
    open();
    expect(await screen.findByRole("heading", { name: "Farg‘ona Business & Expo Pavilyoni" })).toBeInTheDocument();
    expect(screen.getByText("18 500 000 so‘m")).toBeInTheDocument();
    expect(screen.getByText("Demo ma‘lumot")).toBeInTheDocument();
    expect(screen.getByText("1 800 m² (45 tagacha ekspo-stend)")).toBeInTheDocument();
  });

  it("band va kutilayotgan kunlar tanlanmaydi, bo'sh kun va standart vaqt tanlanadi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    expect(day(7)).toBeDisabled();
    expect(day(12)).toBeDisabled();
    expect(day(7)).toHaveAccessibleName("7-dekabr: band");
    expect(day(12)).toHaveAccessibleName("12-dekabr: kutilmoqda");
    await userEvent.click(day(16));
    expect(day(16)).toHaveAttribute("aria-selected", "true");
    const summary = screen.getByLabelText("Tanlovlar xulosasi");
    expect(summary).toHaveTextContent("16-dekabr");
    expect(summary).toHaveTextContent("09:00–18:00");
  });

  it("davomiylikni oshirish sig'maydigan kunlarni o'chiradi va yaroqsiz tanlovni tozalaydi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    await userEvent.click(day(18));
    expect(day(18)).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("button", { name: "3 kun" })); // 18, 19, 20: 20 band
    expect(day(18)).toBeDisabled();
    expect(day(18)).not.toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("tanlanmagan");
    expect(day(15)).toBeEnabled();
  });

  it("Mehmonxona savoli: 1 kunlikda yopiq turadi, 2-3 kunlikda yumshoq tavsiya chiqadi, Ha/Yo'q xonani ochib-tozalaydi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    expect(screen.queryByLabelText("Kerakli xonalar soni")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "2 kun" }));
    expect(screen.getByText(/Ko‘p kunlik tadbir uchun delegatlarga xona kerak bo‘lishi mumkin/)).toBeInTheDocument();

    await enableRooms();
    const input = await screen.findByLabelText("Kerakli xonalar soni");
    await userEvent.type(input, "120");
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).rooms).toBe(120));

    await userEvent.click(within(screen.getByRole("group", { name: "Mehmonxona kerakmi" })).getByRole("button", { name: "Yo‘q" }));
    expect(screen.queryByLabelText("Kerakli xonalar soni")).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).rooms).toBe(0);
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("kerak emas");
  });

  it("Room Block: xona soni backendga ketadi, taqsimot va narx ko'rsatiladi", async () => {
    const { of } = setup();
    open();
    await screen.findByRole("grid");
    await userEvent.click(day(16));
    await userEvent.click(screen.getByRole("button", { name: "2 kun" }));
    await enableRooms();
    await userEvent.clear(screen.getByLabelText("Kerakli xonalar soni"));
    await userEvent.type(screen.getByLabelText("Kerakli xonalar soni"), "180");
    const list = await screen.findByLabelText("Xona taqsimoti");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("110 xona")).toBeInTheDocument();
    expect(within(list).getByText("Asosiy kompleks", { exact: false })).toBeInTheDocument();
    await waitFor(() =>
      expect(of("POST /api/quote/room-block").at(-1)!.body).toEqual({ venue_id: "v-far-1", required_rooms: 180, nights: 2, start_day: 16 }),
    );
    expect(screen.getAllByText("77 000 000 so‘m").length).toBeGreaterThan(0);
    expect(screen.getByText(/Mehmonxonalar bandligi tanlangan sana bo‘yicha tekshirildi/)).toBeInTheDocument();
  });

  it("Room Block: sana tanlanmasa bandlik tekshirilmagani ochiq aytiladi; xona yetishmasa qizil ogohlantirish", async () => {
    setup({
      "POST /api/quote/room-block": ({ body }) => ({
        body: roomBlock({
          required_rooms: body.required_rooms,
          covered_rooms: 215,
          shortage: 85,
          warning: "85 ta xona yetishmaydi. Boshqa sana tanlang yoki xonalar sonini kamaytiring.",
          availability_checked: false,
        }),
      }),
    });
    open();
    await screen.findByRole("grid");
    await enableRooms();
    await userEvent.type(screen.getByLabelText("Kerakli xonalar soni"), "300");
    expect(await screen.findByText(/Sana tanlanmagan: bandlik tekshirilmadi/)).toBeInTheDocument();
    const warning = (await screen.findAllByRole("alert")).find((a) => /85 ta xona yetishmaydi/.test(a.textContent ?? ""));
    expect(warning).toBeTruthy();
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("Xonalar yetishmaydi: 85 ta");
  });

  it("Room Block: backend xatosi o'zbekcha ko'rsatiladi", async () => {
    setup({
      "POST /api/quote/room-block": () => ({
        status: 422,
        body: { error: { code: "VALIDATION_ERROR", message: "Tanlangan tunlar dekabr oyidan chiqib ketdi." } },
      }),
    });
    open();
    await screen.findByRole("grid");
    await enableRooms();
    await userEvent.type(screen.getByLabelText("Kerakli xonalar soni"), "50");
    expect(await screen.findByText("Tanlangan tunlar dekabr oyidan chiqib ketdi.")).toBeInTheDocument();
  });

  it("Ekspo: stend qo'shilganda m² va kW progress-barlari backend qiymati bilan chiqadi", async () => {
    const { of } = setup();
    open();
    await screen.findByRole("grid");
    expect(screen.queryByRole("button", { name: "3×3 m standart stend: ko‘paytirish" })).not.toBeInTheDocument();
    await enableExpo();
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "3×3 m standart stend: ko‘paytirish" }));
    await userEvent.click(screen.getByRole("button", { name: "1" }));
    await waitFor(() =>
      expect(of("POST /api/quote/expo").at(-1)!.body).toEqual({
        venue_id: "v-far-1",
        std_booths_3x3: 3,
        vip_booths_6x3: 0,
        setup_days: 1,
      }),
    );
    const sqm = await screen.findByRole("progressbar", { name: "Maydon bandligi" });
    expect(sqm).toHaveAttribute("aria-valuenow", "15");
    expect(screen.getByRole("progressbar", { name: "Elektr yuklamasi" })).toBeInTheDocument();
    expect(screen.getByText(/261 \/ 1 800 m²/)).toBeInTheDocument();
  });

  it("Konferensiya zali (expo_sqm > 0, Ekspo formatsiz) ham stendlarni qo'llab-quvvatlaydi; expo_sqm=0 bo'lsa ogohlantiradi", async () => {
    const { of } = setup({}, detail({ formats: ["Konferensiya & Forum"], expo_sqm: 650 }));
    const first = open();
    await screen.findByRole("grid");
    await enableExpo();
    await userEvent.click(screen.getByRole("button", { name: "3×3 m standart stend: ko‘paytirish" }));
    await waitFor(() => expect(of("POST /api/quote/expo").length).toBeGreaterThan(0));

    await userEvent.click(within(screen.getByRole("group", { name: "Stendlar kerakmi" })).getByRole("button", { name: "Yo‘q" }));
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).std).toBe(0);
    first.unmount();

    setup({}, detail({ formats: ["Konferensiya & Forum"], expo_sqm: 0 }));
    open();
    expect(await screen.findByText("Bu zalda alohida stend maydoni mavjud emas.")).toBeInTheDocument();
  });

  it("Ekspo: limitdan oshsa qizil xabar va xulosada ogohlantirish", async () => {
    setup({
      "POST /api/quote/expo": () => ({
        body: expoQuote({
          is_valid: false,
          used_sqm: 2610,
          sqm_percent: 145,
          used_kw: 240,
          kw_percent: 120,
          violations: ["SQM_LIMIT", "KW_LIMIT"],
          message: "Maydon limiti oshdi: 2 610 m² kerak, zalda 1 800 m² bor.",
        }),
      }),
    });
    open();
    await screen.findByRole("grid");
    await enableExpo();
    await userEvent.click(screen.getByRole("button", { name: "3×3 m standart stend: ko‘paytirish" }));
    expect(await screen.findByText(/Maydon limiti oshdi/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Maydon bandligi" })).toHaveAttribute("aria-valuenow", "100");
    await waitFor(() => expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("Ekspo limiti oshdi"));
  });

  it("montaj kuni tanlangan sanani band kunga to'qnashtirsa, tanlov tozalanadi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    await userEvent.click(day(15));
    await enableExpo();
    await userEvent.click(screen.getByRole("button", { name: "3×3 m standart stend: ko‘paytirish" }));
    await userEvent.click(screen.getByRole("button", { name: "2" }));
    await waitFor(() => expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("tanlanmagan"));
  });

  it("Vaqt oralig'i va aqlli Keytering & Transport tavsiyalari tanlangan soatga moslashadi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    await userEvent.click(day(16));

    const rec = screen.getByLabelText("Aqlli xizmat tavsiyalari");
    expect(within(rec).getByText("2× Kofe-breyk + Biznes tushlik")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Ertalab · 09:00–13:00/ }));
    expect(within(rec).getByText("Kofe-breyk va yengil gazaklar")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).timeSlot).toBe("09:00–13:00");

    await userEvent.click(screen.getByRole("button", { name: /Kechki · 18:00–22:00/ }));
    expect(within(rec).getByText("Kechki furšet va Gala qabul")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Boshqa vaqt" }));
    fireEvent.change(screen.getByLabelText("Boshlanishi"), { target: { value: "18:00" } });
    fireEvent.change(screen.getByLabelText("Tugashi"), { target: { value: "10:00" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Tugash vaqti boshlanishidan katta bo‘lishi kerak.");
    expect(screen.getByRole("button", { name: "Yagona smetaga o‘tish" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Boshlanishi"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText("Tugashi"), { target: { value: "15:30" } });
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).timeSlot).toBe("10:00–15:30");
    expect(await screen.findByRole("link", { name: "Yagona smetaga o‘tish" })).toBeInTheDocument();
  });

  it("xizmatlar: ortiqcha mehmonxona chekboksi yashiriladi; ekspo faol bo'lsa ekspo xizmati ikki marta hisoblanmaydi", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    expect(screen.queryByRole("checkbox", { name: /Xonalar bloki/ })).not.toBeInTheDocument();
    const expoAddon = screen.getByRole("checkbox", { name: /Ko‘rgazma stendlari/ });
    expect(expoAddon).toBeEnabled();
    await enableExpo();
    await userEvent.click(screen.getByRole("button", { name: "6×3 m VIP stend: ko‘paytirish" }));
    await waitFor(() => expect(expoAddon).toBeDisabled());
    expect(screen.getByRole("checkbox", { name: /Transfer & Keytering/ })).toBeEnabled();
  });

  it("tanlovlar qoralamada saqlanadi (sessionStorage): sahifa qayta ochilganda tiklanadi", async () => {
    setup();
    const first = open();
    await screen.findByRole("grid");
    await userEvent.click(day(16));
    await userEvent.click(screen.getByRole("checkbox", { name: /Transfer & Keytering/ }));
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!)).toMatchObject({
        venueId: "v-far-1",
        startDay: 16,
        timeSlot: "09:00–18:00",
        addonIds: ["a-far-travel"],
      }),
    );
    first.unmount();
    open();
    await screen.findByRole("grid");
    expect(day(16)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("checkbox", { name: /Transfer & Keytering/ })).toBeChecked();
  });

  it("mavjud bo'lmagan maydon: 404 holati", async () => {
    mockApi({
      "GET /api/venues/v-far-1": () => ({
        status: 404,
        body: { error: { code: "VENUE_NOT_FOUND", message: "Maydon topilmadi. Katalogdan boshqa maydonni tanlang." } },
      }),
    });
    open();
    expect(await screen.findByRole("heading", { name: "Maydon topilmadi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Maydonlarga qaytish" })).toBeInTheDocument();
  });

  it("'Yagona smetaga o'tish': sana tanlanmaguncha o'chiq (sababi bilan), tanlangach /booking ga havola", async () => {
    setup();
    open();
    await screen.findByRole("grid");
    expect(screen.getByRole("button", { name: "Yagona smetaga o‘tish" })).toBeDisabled();
    expect(screen.getByText("Avval kalendardan sanani tanlang.")).toBeInTheDocument();
    await userEvent.click(day(16));
    expect(await screen.findByRole("link", { name: "Yagona smetaga o‘tish" })).toHaveAttribute("href", "/booking");
  });

  it("'Yagona smetaga o'tish': xona yetishmasa yoki ekspo limiti oshsa bloklanadi", async () => {
    setup({ "POST /api/quote/room-block": () => ({ body: roomBlock({ covered_rooms: 215, shortage: 85, warning: "85 ta xona yetishmaydi." }) }) });
    open();
    await screen.findByRole("grid");
    await userEvent.click(day(16));
    await enableRooms();
    await userEvent.type(screen.getByLabelText("Kerakli xonalar soni"), "300");
    await waitFor(() => expect(screen.getByRole("button", { name: "Yagona smetaga o‘tish" })).toBeDisabled());
    expect(screen.getByText(/Xonalar yetishmaydi: sanani yoki xonalar sonini/)).toBeInTheDocument();
  });

  it("RU va EN tillarda yangi 1-bosqich konstruktori to'g'ri ishlaydi", async () => {
    localStorage.setItem("karvon.lang.v1", "ru");
    setup();
    const r = open();
    expect(await screen.findByText("Нужны ли номера в отеле?")).toBeInTheDocument();
    expect(screen.getByText("Будут ли на мероприятии стенды (спонсорские или экспо)?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Утро · 09:00–13:00/ })).toBeInTheDocument();
    r.unmount();

    localStorage.setItem("karvon.lang.v1", "en");
    open();
    expect(await screen.findByText("Need hotel rooms for delegates?")).toBeInTheDocument();
    expect(screen.getByText("Will your event include exhibition or sponsor booths?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Evening · 18:00–22:00/ })).toBeInTheDocument();
  });

  it("Host galochkasi va Top joylashuv belgisi: transportga Host qo'shiladi va xulosada ko'rinadi", async () => {
    setup({}, detail({ featured: true }));
    open();
    expect(await screen.findByText("Top joylashuv")).toBeInTheDocument();
    const hostCheckbox = screen.getByRole("checkbox", { name: /Host \/ delegat kutib oluvchi/ });
    expect(hostCheckbox).not.toBeChecked();
    await userEvent.click(hostCheckbox);
    expect(hostCheckbox).toBeChecked();
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("Host bilan");
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).withHost).toBe(true);
  });

  it("Ko'p oylik kalendar (Yanvar 2027) va 14 kundan yaqin sana uchun yumshoq ogohlantirish", async () => {
    const { of } = setup({
      "GET /api/venues/v-far-1/calendar": () => ({
        body: {
          venue_id: "v-far-1",
          month: "2027-01",
          days: Array.from({ length: 31 }, (_, i) => ({
            date: `2027-01-${String(i + 1).padStart(2, "0")}`,
            status: "free",
          })),
        },
      }),
    });
    open();
    await screen.findByRole("grid", { name: "Dekabr 2026" });

    // Yaqin sana (< 14 kun, masalan 2-dekabr 2026) tanlanganda yumshoq ogohlantirish chiqadi
    await userEvent.click(day(2));
    expect(screen.getByText(/Tadbirgacha 14 kundan kam vaqt qoldi/)).toBeInTheDocument();

    // Keyingi oyga o'tish (Yanvar 2027)
    await userEvent.click(screen.getByRole("button", { name: "Keyingi oy" }));
    expect(await screen.findByRole("grid", { name: "Yanvar 2027" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("gridcell", { name: /^15-yanvar/ }));
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("15-yanvar, 2027");
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).startDate).toBe("2027-01-15");

    // Yanvar sanasi bilan RoomBlock API ga start_date ketadi
    await enableRooms();
    await userEvent.type(screen.getByLabelText("Kerakli xonalar soni"), "50");
    await waitFor(() =>
      expect(of("POST /api/quote/room-block").at(-1)!.body).toEqual({
        venue_id: "v-far-1",
        required_rooms: 50,
        nights: 1,
        start_date: "2027-01-15",
      }),
    );
  });

  it("Volontyorlar va Poligrafiya: progressive Ha/Yo'q, tavsiya soni, qadam stepper va backend narxi xulosada chiqadi", async () => {
    const { of } = setup({}, detail({ capacity: 350 }));
    open();
    await screen.findByRole("grid");

    // Volontyorlar dastlab yopiq; Ha bosilganda capacity=350 uchun 8 ta tavsiya bilan ochiladi
    expect(screen.queryByTestId("volunteers-count")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ha, volontyorlar kerak" }));
    expect(await screen.findByTestId("volunteers-count")).toHaveTextContent("8 ta");
    await waitFor(() => expect(of("POST /api/quote/extras").at(-1)!.body.volunteers_count).toBe(8));
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("8 ta");
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("2 800 000 so‘m");

    await userEvent.click(screen.getByRole("button", { name: "Volontyorlar sonini oshirish" }));
    expect(screen.getByTestId("volunteers-count")).toHaveTextContent("9 ta");

    // Poligrafiya Ha bosilganda banner, roll-up, x-stend (pauk) va delegat payoki ochiladi
    expect(screen.queryByTestId("poly-banner_count")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ha, poligrafiya kerak" }));
    expect(await screen.findByTestId("poly-banner_count")).toHaveTextContent("1");
    expect(screen.getByTestId("poly-rollup_count")).toHaveTextContent("2");
    expect(screen.getByTestId("poly-x_stand_count")).toHaveTextContent("2");
    expect(screen.getByTestId("poly-delegate_pack_count")).toHaveTextContent("150");
    await waitFor(() => expect(of("POST /api/quote/extras").at(-1)!.body.delegate_pack_count).toBe(150));

    // Yo'q bosilsa qoralamadan tozalanadi
    await userEvent.click(within(screen.getByRole("group", { name: "Volontyorlar kerakmi" })).getByRole("button", { name: "Yo‘q" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Poligrafiya kerakmi" })).getByRole("button", { name: "Yo‘q" }));
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).volunteersCount).toBe(0);
    expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).polygraphy).toBeNull();
  });

  it("Keytering va Transport alohida hamkor kompaniyalar sifatida mustaqil tanlanadi", async () => {
    setup(
      {},
      detail({
        addons: [
          {
            id: "a-far-catering",
            vendor_type: "catering",
            category: "Keytering",
            name: "2× Kofe-breyk + B2B tushlik",
            provider_name: "Vodiy Keytering Servis",
            price_per_day: 4_500_000,
          },
          {
            id: "a-far-travel",
            vendor_type: "transport",
            category: "Transport",
            name: "3 ta biznes mikroavtobus",
            provider_name: "Fergana Trans Fleet",
            price_per_day: 3_400_000,
          },
        ],
      }),
    );
    open();
    await screen.findByRole("grid");
    const catBox = screen.getByRole("checkbox", { name: /Vodiy Keytering Servis/ });
    const trBox = screen.getByRole("checkbox", { name: /Fergana Trans Fleet/ });
    expect(catBox).not.toBeChecked();
    expect(trBox).not.toBeChecked();
    await userEvent.click(catBox);
    await userEvent.click(trBox);
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).addonIds).toEqual([
        "a-far-catering",
        "a-far-travel",
      ]),
    );
  });

  it("eski qoralamadagi o'chirilgan xizmat ID lari maydon yuklanganda avtomatik tozalanadi", async () => {
    sessionStorage.setItem(
      "karvon.draft.v1",
      JSON.stringify({ venueId: "v-far-1", startDay: 16, duration: 1, addonIds: ["a-removed-old", "a-far-travel"] }),
    );
    setup();
    open();
    await screen.findByRole("grid");
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem("karvon.draft.v1")!).addonIds).toEqual(["a-far-travel"]),
    );
    expect(screen.getByLabelText("Tanlovlar xulosasi")).toHaveTextContent("1 ta");
  });
});
