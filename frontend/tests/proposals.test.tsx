import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Proposal } from "../src/api/types";
import { FakeWS, VENUES, bookingFx, renderFull } from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => vi.unstubAllGlobals());

const PROPOSAL: Proposal = {
  id: "PRP-2026-101",
  title: "UzAuto Spring Forum 2027",
  org_name: "UzAuto Motors AJ",
  org_inn: "309482715",
  event_format: "Konferensiya & Forum",
  delegates: 450,
  status: "draft",
  selected_option_id: null,
  cfo_name: null,
  cfo_decision_note: null,
  decided_at: null,
  converted_booking_id: null,
  expires_at: "2026-12-20T12:00:00Z",
  created_at: "2026-11-24T10:00:00Z",
  share_token: null,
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
        breakdown: { hall_cost: 95_000_000, room_block_cost: 306_000_000, expo_cost: 34_800_000, addons_cost: 24_200_000 },
      },
    },
    {
      id: 12,
      label: "Variant B",
      venue_id: "v-sam-1",
      venue_name: "Silk Road Samarkand",
      city: "Samarqand",
      space_id: null,
      date_start: "2026-12-16",
      duration_days: 2,
      setup_days: 0,
      required_rooms: 240,
      subtotal: 391_428_571,
      vat_amount: 46_971_429,
      total_price: 438_400_000,
      per_delegate_cost: 974_222,
      snapshot: {
        breakdown: { hall_cost: 84_000_000, room_block_cost: 280_000_000, expo_cost: 0, addons_cost: 27_428_571 },
      },
    },
  ],
};

describe("CFO Takliflar Studiyasi (/proposals)", () => {
  it("2 ta zalni yonma-yon ko'rsatadi, CFO havola yaratadi va 48s Soft Hold bronga aylantiradi", async () => {
    let shared = false;
    const { of } = renderFull("/proposals", {
      "GET /api/proposals": () => ({ body: { items: [{ ...PROPOSAL, share_token: shared ? "tok-cfo-999" : null, status: shared ? "shared" : "draft" }] } }),
      "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 4, total_rooms: 1200, items: VENUES } }),
      "POST /api/proposals/PRP-2026-101/share": () => {
        shared = true;
        return { body: { ...PROPOSAL, status: "shared", share_token: "tok-cfo-999" } };
      },
      "POST /api/proposals/PRP-2026-101/convert-booking": () => ({
        status: 201,
        body: bookingFx({ id: "KRV-2026-999", hold_type: "soft_hold" }),
      }),
      "GET /api/bookings/KRV-2026-999": () => ({ body: bookingFx({ id: "KRV-2026-999", hold_type: "soft_hold" }) }),
    });

    expect(await screen.findByText("CAEx Uzbekistan")).toBeInTheDocument();
    expect(screen.getByText("Silk Road Samarkand")).toBeInTheDocument();
    expect(screen.getByText("515 200 000 so‘m")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /CFO havolasi yaratish/i }));
    await waitFor(() => expect(of("POST /api/proposals/PRP-2026-101/share")).toHaveLength(1));
    expect(await screen.findByText(/\/p\/tok-cfo-999/)).toBeInTheDocument();

    const holdBtns = screen.getAllByRole("button", { name: /48s Soft Hold bilan band qilish/i });
    await userEvent.click(holdBtns[0]);
    expect(await screen.findByText("#KRV-2026-999")).toBeInTheDocument();
    expect(of("POST /api/proposals/PRP-2026-101/convert-booking")[0].body).toEqual({
      option_id: 11,
      hold_type: "soft_hold",
    });
  });

  it("yangi taklif yaratishda STIR reestrdan kompaniya nomini avtomatik to'ldiradi", async () => {
    const items: Proposal[] = [];
    const { of } = renderFull("/proposals", {
      "GET /api/proposals": () => ({ body: { items } }),
      "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 4, total_rooms: 1200, items: VENUES } }),
      "GET /api/venues/v-far-1/spaces": () => ({ body: { items: [] } }),
      "GET /api/venues/v-sam-1/spaces": () => ({ body: { items: [] } }),
      "GET /api/registry/inn/309482715": () => ({
        body: { org_inn: "309482715", org_name: "UzAuto Motors AJ", address: "Toshkent", mfo: "00440", vat_payer: true, is_agency: false, source: "soliq_registry" },
      }),
      "POST /api/proposals": () => {
        items.push(PROPOSAL);
        return { status: 201, body: PROPOSAL };
      },
    });

    await userEvent.click(await screen.findByRole("button", { name: /Birinchi taklifni tuzish/i }));
    await userEvent.type(screen.getByLabelText("Tadbir nomi"), "UzAuto Spring Forum 2027");
    await userEvent.type(screen.getByLabelText("STIR (9 raqam)"), "309482715");
    await userEvent.click(screen.getByRole("button", { name: /STIR topish/i }));

    await waitFor(() => expect(screen.getByLabelText("Kompaniya nomi")).toHaveValue("UzAuto Motors AJ"));
    await userEvent.click(screen.getByRole("button", { name: /Taklifni yaratish/i }));

    await waitFor(() => expect(of("POST /api/proposals")).toHaveLength(1));
    expect(await screen.findByText("CAEx Uzbekistan")).toBeInTheDocument();
  });
});

describe("Loginsiz CFO Tasdiqlash Oynasi (/p/:shareToken)", () => {
  it("tizimga kirmasdan taklifni ko'rsatadi va CFO 1-klik tasdig'ini yuboradi", async () => {
    const { of } = renderFull(
      "/p/tok-cfo-999",
      {
        "GET /api/public/proposals/tok-cfo-999": () => ({ body: { ...PROPOSAL, status: "shared" } }),
        "POST /api/public/proposals/tok-cfo-999/decide": () => ({
          body: {
            ...PROPOSAL,
            status: "approved",
            selected_option_id: 12,
            cfo_name: "Azizbek Tursunov",
            cfo_decision_note: "Samarqand byudjeti ma'qul",
          },
        }),
      },
      null,
    );

    expect(await screen.findByText("UzAuto Spring Forum 2027")).toBeInTheDocument();
    expect(screen.queryByText(/komissiya/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByText("Silk Road Samarkand"));
    await userEvent.type(screen.getByLabelText(/Moliya direktori/i), "Azizbek Tursunov");
    await userEvent.type(screen.getByLabelText(/Izoh/i), "Samarqand byudjeti ma'qul");
    await userEvent.click(screen.getByRole("button", { name: /Tanlangan variantni tasdiqlash/i }));

    expect(await screen.findByRole("status")).toHaveTextContent("Rasmiy tasdiqlandi — Azizbek Tursunov");
    expect(of("POST /api/public/proposals/tok-cfo-999/decide")[0].body).toEqual({
      decision: "approved",
      selected_option_id: 12,
      cfo_name: "Azizbek Tursunov",
      note: "Samarqand byudjeti ma'qul",
    });
  });
});
