import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Proposal } from "../src/api/types";
import { formatUZS } from "../src/lib/format";
import { FakeWS, REGIONS, VENUES, bookingFx, renderFull } from "./helpers";

const PROPOSAL: Proposal = {
  id: "PRP-2026-101",
  title: "UzAuto Spring Forum 2027",
  org_name: "UzAuto Motors AJ",
  org_inn: "309482715",
  event_format: "Konferensiya & Forum",
  delegates: 450,
  status: "shared",
  selected_option_id: 11,
  cfo_name: null,
  cfo_decision_note: null,
  decided_at: null,
  converted_booking_id: null,
  expires_at: "2026-12-20T12:00:00Z",
  created_at: "2026-11-24T10:00:00Z",
  share_token: "tok-cfo-999",
  options: [
    {
      id: 11,
      label: "Variant A",
      venue_id: "v-tsh-1",
      venue_name: "CAEx Uzbekistan",
      city: "Toshkent shahri",
      space_id: null,
      date_start: "2026-12-16",
      duration_days: 2,
      setup_days: 1,
      required_rooms: 240,
      subtotal: 460_000_000,
      vat_amount: 55_200_000,
      total_price: 515_200_000,
      per_delegate_cost: 1_144_889,
      snapshot: {
        breakdown: { hall_cost: 76_000_000, addons_cost: 0, room_block_cost: 384_000_000, expo_cost: 0 },
      },
    },
  ],
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Ko‘p tillilik (UZ / RU / EN)", () => {
  it("formatUZS tilga qarab valyutani chiqaradi", () => {
    expect(formatUZS(15_000_000, "uz")).toBe("15 000 000 so‘m");
    expect(formatUZS(15_000_000, "ru")).toBe("15 000 000 сум");
    expect(formatUZS(15_000_000, "en")).toBe("15 000 000 UZS");
  });

  it("Layout va Dashboard’da UZ -> RU -> EN ga o‘tadi va localStorage’da saqlaydi", async () => {
    renderFull("/", {
      "GET /api/bookings": () => ({ body: { items: [bookingFx({ status: "approved", total_price: 256_312_000 })] } }),
      "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items: VENUES } }),
      "GET /api/regions": () => ({ body: { view_box: "0 0 760 440", items: REGIONS } }),
    });

    expect(await screen.findByText("Oxirgi bronlar")).toBeInTheDocument();
    expect((await screen.findAllByText(/256 312 000 so‘m/)).length).toBeGreaterThan(0);
    expect(document.documentElement.lang).toBe("uz");

    await userEvent.click(screen.getAllByRole("button", { name: "RU" })[0]);
    expect(await screen.findByText("Последние бронирования")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Создать событие" })).toBeInTheDocument();
    expect(screen.getAllByText(/256 312 000 сум/).length).toBeGreaterThan(0);
    expect(localStorage.getItem("karvon.lang.v1")).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");

    await userEvent.click(screen.getAllByRole("button", { name: "EN" })[0]);
    expect(await screen.findByText("Recent bookings")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create event" })).toBeInTheDocument();
    expect(screen.getAllByText(/256 312 000 UZS/).length).toBeGreaterThan(0);
    expect(localStorage.getItem("karvon.lang.v1")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("Loginsiz PublicProposal (/p/:shareToken) sahifasida RU va EN ishlaydi", async () => {
    renderFull(
      "/p/tok-cfo-999",
      {
        "GET /api/public/proposals/tok-cfo-999": () => ({ body: PROPOSAL }),
      },
      null,
    );

    expect(await screen.findByText(/Server tasdiqlagan smeta/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "RU" }));
    expect(await screen.findByText(/Смета проверена сервером/)).toBeInTheDocument();
    expect(screen.getByText(/515 200 000 сум/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "EN" }));
    expect(await screen.findByText(/Server-verified quote/)).toBeInTheDocument();
    expect(screen.getByText(/515 200 000 UZS/)).toBeInTheDocument();
  });
});
