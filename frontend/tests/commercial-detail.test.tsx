import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRoomingCsv } from "../src/pages/BookingDetail";
import { FakeWS, bookingFx, detail, renderFull } from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => vi.unstubAllGlobals());

describe("parseRoomingCsv", () => {
  it("CSV matndan VIP va halal delegatlarni to'g'ri ajratadi", () => {
    const out = parseRoomingCsv("Azizbek Tursunov, AA1234567, vip, halal\nDilnoza Karimova; AD7654321; twin; vegetarian\nX");
    expect(out).toEqual([
      { full_name: "Azizbek Tursunov", passport_masked: "AA1234567", room_type: "vip", dietary: "halal" },
      { full_name: "Dilnoza Karimova", passport_masked: "AD7654321", room_type: "twin", dietary: "vegetarian" },
    ]);
  });
});

describe("Commercial Booking Command Center (/bookings/:id)", () => {
  it("Qarshi taklif, 30/50/20 Moliya, Change-Order, Rooming List va Bekor qilish tablari to'liq ishlaydi", async () => {
    let cancelled = false;
    const { of } = renderFull("/bookings/KRV-2026-842", {
      "GET /api/bookings/KRV-2026-842": () => ({ body: bookingFx({ status: cancelled ? "cancelled" : "partial" }) }),
      "GET /api/bookings/KRV-2026-842/counter-offers": () => ({
        body: {
          items: [
            {
              id: 5,
              dispatch_id: "D1",
              booking_id: "KRV-2026-842",
              partner_actor_label: "Wyndham Tashkent",
              proposed_date_start: "2026-12-20",
              proposed_space_name: "Hall A",
              proposed_amount: 80_000_000,
              note: "20-dekabrda bo‘sh xonalar bor",
              status: "pending",
              created_at: "2026-11-24T10:00:00Z",
              resolved_at: null,
            },
          ],
        },
      }),
      "POST /api/bookings/KRV-2026-842/counter-offers/5/respond": () => ({ body: { counter_offer: { id: 5, status: "accepted" } } }),
      "GET /api/invoices": () => ({ body: { items: [] } }),
      "POST /api/invoices/for-booking/KRV-2026-842": () => ({
        status: 201,
        body: {
          id: "INV-2026-001",
          booking_id: "KRV-2026-842",
          org_name: "Silk Road MChJ",
          org_inn: "309482715",
          subtotal: 228_850_000,
          vat_amount: 27_462_000,
          total_amount: 256_312_000,
          paid_amount: 0,
          balance_due: 256_312_000,
          status: "issued",
          due_at: "2026-12-01",
          paid_at: null,
          created_at: "2026-11-24T10:00:00Z",
          payments: [],
        },
      }),
      "GET /api/invoices/INV-2026-001/milestones": () => ({
        body: {
          items: [
            { id: 1, invoice_id: "INV-2026-001", seq: 1, label: "30% Avans", percent: 30, amount: 76_893_600, due_at: "2026-12-01", status: "pending", paid_at: null },
            { id: 2, invoice_id: "INV-2026-001", seq: 2, label: "50% Asosiy", percent: 50, amount: 128_156_000, due_at: "2026-12-10", status: "pending", paid_at: null },
            { id: 3, invoice_id: "INV-2026-001", seq: 3, label: "20% Yakuniy", percent: 20, amount: 51_262_400, due_at: "2026-12-20", status: "pending", paid_at: null },
          ],
        },
      }),
      "GET /api/bookings/KRV-2026-842/change-orders": () => ({ body: { items: [] } }),
      "POST /api/bookings/KRV-2026-842/change-orders": () => ({
        status: 201,
        body: { id: 9, booking_id: "KRV-2026-842", requested_by_user_id: 1, title: "+15 xona", extra_rooms: 15, extra_addon_amount: 0, delta_subtotal: 9_000_000, delta_vat: 1_080_000, delta_total: 10_080_000, status: "pending", created_at: "2026-11-24T10:00:00Z", resolved_at: null },
      }),
      "GET /api/bookings/KRV-2026-842/rooming-list": () => ({ body: { booking_id: "KRV-2026-842", total_guests: 0, items: [] } }),
      "POST /api/bookings/KRV-2026-842/rooming-list": () => ({
        status: 201,
        body: {
          booking_id: "KRV-2026-842",
          total_guests: 1,
          assigned_count: 1,
          unassigned_count: 0,
          items: [
            { id: 1, booking_id: "KRV-2026-842", hotel_id: "h-1", hotel_name: "CAEx Park Hotel", full_name: "Azizbek Tursunov", passport_masked: "AA1234567", room_type: "vip", dietary: "halal", check_in: "2026-12-16", check_out: "2026-12-18" },
          ],
        },
      }),
      "GET /api/bookings/KRV-2026-842/timeline": () => ({
        body: { items: [{ id: 1, booking_id: "KRV-2026-842", actor_type: "organizer", actor_label: "Tashkilotchi", event_type: "created", title: "Bron yaratildi", detail: "450 delegat", tone: "ok", created_at: "2026-11-24T10:00:00Z" }] },
      }),
      "GET /api/bookings/KRV-2026-842/cancellation-quote": () => ({
        body: {
          booking_id: "KRV-2026-842",
          date_start: "2026-12-16",
          days_before_event: 35,
          cancellation_terms: "flexible_30d",
          total_price: 256_312_000,
          cancellation_fee_pct: 0,
          cancellation_fee_amount: 0,
          cash_refundable_amount: 256_312_000,
          reschedule_credit_pct: 100,
          policy_note: "100% jarimasiz qaytariladi.",
        },
      }),
      "POST /api/bookings/KRV-2026-842/cancel": () => {
        cancelled = true;
        return { body: bookingFx({ status: "cancelled" }) };
      },
    });

    await screen.findByText("#KRV-2026-842");

    // 1. Counter-Offers Tab
    await userEvent.click(screen.getByRole("tab", { name: /Qarshi takliflar/i }));
    expect(await screen.findByText("Wyndham Tashkent")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Qabul qilish/i }));
    await waitFor(() => expect(of("POST /api/bookings/KRV-2026-842/counter-offers/5/respond")[0].body).toEqual({ action: "accept" }));

    // 2. Finance & 30/50/20 Milestones Tab
    await userEvent.click(screen.getByRole("tab", { name: /Moliya & 30\/50\/20/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Invoys chiqarish" }));
    expect(await screen.findByText("INV-2026-001")).toBeInTheDocument();
    expect(await screen.findByText("30% Avans")).toBeInTheDocument();

    // 3. Change-Order Tab
    await userEvent.click(screen.getByRole("tab", { name: /Change-Order/i }));
    await userEvent.type(screen.getByLabelText("O‘zgartirish sababi"), "+15 xona");
    await userEvent.click(screen.getByRole("button", { name: /Change-Order yuborish/i }));
    await waitFor(() => expect(of("POST /api/bookings/KRV-2026-842/change-orders")).toHaveLength(1));

    // 4. Rooming List Tab
    await userEvent.click(screen.getByRole("tab", { name: /Rooming List/i }));
    await userEvent.type(screen.getByLabelText(/Mehmonlar ro‘yxati/i), "Azizbek Tursunov, AA1234567, vip, halal");
    await userEvent.click(screen.getByRole("button", { name: /Yuklash va mehmonxonalarga taqsimlash/i }));
    expect(await screen.findByText("CAEx Park Hotel")).toBeInTheDocument();

    // 5. Timeline & Cancel Calculator Tab
    await userEvent.click(screen.getByRole("tab", { name: /Tarix & Bekor qilish/i }));
    expect(await screen.findByText("100% jarimasiz qaytariladi.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Bronni bekor qilish" }));
    await waitFor(() => expect(of("POST /api/bookings/KRV-2026-842/cancel")).toHaveLength(1));
  });
});

describe("VenueDetail soddalashtirilgan texnik pasport", () => {
  it("hakamni chalg‘itadigan ichki zallar va narx qoidalari tugmasini ko‘rsatmaydi", async () => {
    renderFull("/venues/v-far-1", {
      "GET /api/venues/v-far-1": () => ({ body: detail() }),
    });

    await screen.findByText("Farg‘ona Business & Expo Pavilyoni");
    expect(screen.queryByRole("button", { name: /Ichki zallar/i })).not.toBeInTheDocument();
  });
});
