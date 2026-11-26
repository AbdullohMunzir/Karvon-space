import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteResponse } from "../src/api/types";
import { FakeWS, REGIONS, bookingFx, renderFull } from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => vi.unstubAllGlobals());

const ROUTE_RES: RouteResponse = {
  stops: [
    {
      step: 1,
      from_region_key: "toshkent_city",
      from_name: "Toshkent sh.",
      region_key: "toshkent_city",
      region_name: "Toshkent sh.",
      venue_id: "v-tsh-1",
      venue_name: "CAEx Uzbekistan",
      city: "Toshkent",
      leg_km: 0,
      travel_hours: 0,
      day: 15,
      end_day: 15,
      duration_days: 1,
      setup_days: 0,
      is_available: true,
      hall_cost: 38_000_000,
      room_block: null,
      expo: null,
      services_cost: 0,
      stop_total: 38_000_000,
      warnings: [],
    },
    {
      step: 2,
      from_region_key: "toshkent_city",
      from_name: "Toshkent sh.",
      region_key: "samarqand",
      region_name: "Samarqand",
      venue_id: "v-sam-1",
      venue_name: "Silk Road Samarkand",
      city: "Samarqand",
      leg_km: 295,
      travel_hours: 4.1,
      day: 17,
      end_day: 17,
      duration_days: 1,
      setup_days: 0,
      is_available: true,
      hall_cost: 24_000_000,
      room_block: null,
      expo: null,
      services_cost: 0,
      stop_total: 24_000_000,
      warnings: [],
    },
  ],
  total_km: 295,
  delegates: 180,
  delegate_nights: 360,
  start_day: 15,
  end_day: 17,
  all_stops_available: true,
  subtotal: 62_000_000,
  vat_amount: 7_440_000,
  total_with_vat: 69_440_000,
  is_estimate: true,
  distance_note: "Magistral masofa (taxminiy).",
  tax_note: "12% QQS bilan.",
};

describe("Ko'p shaharlik Roadshow (/roadshow)", () => {
  it("marshrutni optimallashtiradi va 1 atomik tranzaksiyada bron qiladi", async () => {
    const { of } = renderFull("/roadshow", {
      "GET /api/regions": () => ({ body: { view_box: "0 0 760 440", items: REGIONS } }),
      "POST /api/routes/optimize": () => ({ body: ROUTE_RES }),
      "GET /api/registry/inn/309482715": () => ({
        body: { org_inn: "309482715", org_name: "Apex Bank AJ", address: "Toshkent", mfo: "00440", vat_payer: true, is_agency: false, source: "soliq" },
      }),
      "POST /api/bookings/route": () => ({
        status: 201,
        body: bookingFx({ id: "KRV-2026-RT1", is_route: true, venue_name: "Roadshow: Toshkent → Samarqand" }),
      }),
      "GET /api/bookings/KRV-2026-RT1": () => ({
        body: bookingFx({ id: "KRV-2026-RT1", is_route: true, venue_name: "Roadshow: Toshkent → Samarqand" }),
      }),
    });

    await screen.findByText("1. Hududlarni tanlang (3/8)");
    await userEvent.click(screen.getByRole("button", { name: /Hisoblash/i }));

    expect(await screen.findByTestId("route-total")).toHaveTextContent("69 440 000 so‘m");
    expect(screen.getAllByText("295 km").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("CAEx Uzbekistan")).toBeInTheDocument();
    expect(screen.getByText("Silk Road Samarkand")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("STIR (9 raqam)"), "309482715");
    await userEvent.click(screen.getByRole("button", { name: /Topish/i }));
    await waitFor(() => expect(screen.getByLabelText("Kompaniya nomi")).toHaveValue("Apex Bank AJ"));

    await userEvent.click(screen.getByRole("button", { name: /Barcha 2 ta shaharni 1 tranzaksiyada bron qilish/i }));
    expect(await screen.findByText("#KRV-2026-RT1")).toBeInTheDocument();
    expect(of("POST /api/bookings/route")[0].body.stops).toHaveLength(2);
  });
});
