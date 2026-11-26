import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, FakeWS, bookingFx, renderFull } from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => vi.unstubAllGlobals());

const BOT_STATE = {
  open_linking: true,
  bot_enabled: true,
  bot_username: "mykarvon_bot",
  partners: [
    { id: "v-far-1", kind: "venue", name: "Farg‘ona Business & Expo Pavilyoni", role_label: "Zal menejeri", region_key: "fargona", linked: false, is_backup: false },
    { id: "a-far-catering", kind: "catering", name: "Vodiy Keytering Servis", role_label: "Keytering", region_key: "v-far-1", linked: true, is_backup: false },
    { id: "a-far-catering-backup", kind: "catering", name: "Marg‘ilon Milliy Taomlar Keytering (Zaxira)", role_label: "Keytering", region_key: "v-far-1", linked: true, is_backup: true },
  ],
};

function makeBooking(status = "pending", d1 = "pending", d2 = "pending") {
  return bookingFx({
    status,
    dispatches: [
      { id: "DSP-842-1", vendor_type: "venue", vendor_name: "Farg‘ona Business & Expo Pavilyoni", payload_summary: "16–17-dekabr · zal ijarasi", amount: 37_000_000, status: d1, reassigned_to_id: null, is_backup: false },
      { id: "DSP-842-2", vendor_type: "catering", vendor_name: "Vodiy Keytering Servis", payload_summary: "16–17-dekabr · 2× Kofe-breyk + B2B tushlik", amount: 9_000_000, status: d2, reassigned_to_id: null, is_backup: false },
    ],
  });
}

describe("Telegram Bot (Live) bo'limi", () => {
  it("har bir hamkor chat kartasini alohida ko'rsatadi, tasdiqlagach barchaga shartnoma ochiladi", async () => {
    let cur = makeBooking("pending", "pending", "pending");
    const { of } = renderFull(
      "/telegram-bot",
      {
        "GET /api/bookings": () => ({ body: { items: [cur] } }),
        "GET /api/demo/bot-state": () => ({ body: BOT_STATE }),
        "POST /api/demo/dispatches/DSP-842-1/decide": () => {
          cur = makeBooking("partial", "approved", "pending");
          return { body: { changed: true, message: "1/2 hamkor tasdiqladi.", dispatch: cur.dispatches[0], booking: cur, reassigned_dispatch_id: null } };
        },
        "POST /api/demo/dispatches/DSP-842-2/decide": () => {
          cur = makeBooking("approved", "approved", "approved");
          return { body: { changed: true, message: "Barcha 2 hamkor tasdiqladi!", dispatch: cur.dispatches[1], booking: cur, reassigned_dispatch_id: null } };
        },
      },
      ADMIN,
    );

    expect(await screen.findByRole("heading", { name: "Telegram Bot — Jonli Hamkorlar Rejimi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /@mykarvon_bot da ochish/ })).toHaveAttribute(
      "href",
      "https://t.me/mykarvon_bot?start=demo_KRV-2026-842",
    );

    const venueChat = screen.getByRole("article", { name: "Farg‘ona Business & Expo Pavilyoni Telegram" });
    const cateringChat = screen.getByRole("article", { name: "Vodiy Keytering Servis Telegram" });
    expect(venueChat).toHaveTextContent("37 000 000 so‘m");
    expect(venueChat).not.toHaveTextContent("309482715");
    expect(cateringChat).toHaveTextContent("9 000 000 so‘m");
    expect(cateringChat).not.toHaveTextContent("37 000 000");

    await userEvent.click(within(venueChat).getByRole("button", { name: "Tasdiqlash" }));
    await waitFor(() => expect(of("POST /api/demo/dispatches/DSP-842-1/decide")).toHaveLength(1));
    expect(venueChat).toHaveTextContent("Tasdiqlandi.");

    await userEvent.click(within(cateringChat).getByRole("button", { name: "Tasdiqlash" }));
    await waitFor(() => expect(of("POST /api/demo/dispatches/DSP-842-2/decide")).toHaveLength(1));
    expect(within(venueChat).getByText(/BARCHA hamkorlar tomonidan tasdiqlandi/)).toBeInTheDocument();
    expect(within(cateringChat).getAllByRole("link", { name: "Shartnomani ochish" })).toHaveLength(1);
  });

  it("biror hamkor rad etsa, qolgan chatlarda tugmalar o'chib bekor xabari chiqadi", async () => {
    let cur = makeBooking("pending", "pending", "pending");
    renderFull(
      "/telegram-bot",
      {
        "GET /api/bookings": () => ({ body: { items: [cur] } }),
        "GET /api/demo/bot-state": () => ({ body: BOT_STATE }),
        "POST /api/demo/dispatches/DSP-842-1/decide": () => {
          cur = makeBooking("rejected", "rejected", "pending");
          return { body: { changed: true, message: "Rad etildi.", dispatch: cur.dispatches[0], booking: cur, reassigned_dispatch_id: null } };
        },
      },
      ADMIN,
    );

    const venueChat = await screen.findByRole("article", { name: "Farg‘ona Business & Expo Pavilyoni Telegram" });
    const cateringChat = screen.getByRole("article", { name: "Vodiy Keytering Servis Telegram" });

    await userEvent.click(within(venueChat).getByRole("button", { name: /Band \(Rad etish\)/ }));
    await waitFor(() => expect(within(venueChat).getByText(/Zal rad etdi — tanlangan sana bandligi sababli/i)).toBeInTheDocument());
    expect(screen.getByText("Zaxira")).toBeInTheDocument();
    expect(within(cateringChat).queryByRole("button", { name: "Tasdiqlash" })).not.toBeInTheDocument();
    expect(within(cateringChat).getByText(/Bron #KRV-2026-842 bekor qilindi/)).toBeInTheDocument();
  });
});
