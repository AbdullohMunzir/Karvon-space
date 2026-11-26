import { vi } from "vitest";
import type { PartnerDispatch, PartnerMe } from "../src/types";

export const INIT = "auth_date=1&user=%7B%22id%22%3A1001%7D&hash=abc";

/** null: Telegram yo'q (oddiy brauzer) */
export function setTelegram(initData: string | null = INIT) {
  window.Telegram = initData === null ? undefined : {
    WebApp: {
      initData, ready: vi.fn(), expand: vi.fn(),
      HapticFeedback: { notificationOccurred: vi.fn(), impactOccurred: vi.fn() },
    },
  };
}

export function dispatch(over: Partial<PartnerDispatch> = {}): PartnerDispatch {
  return {
    id: "DSP-842-1", booking_id: "KRV-2026-842", booking_status: "pending", venue_name: "Farg‘ona Business & Expo Pavilyoni",
    vendor_type: "venue", vendor_name: "Farg‘ona Business & Expo Pavilyoni", payload_summary: "16–17-dekabr (2 kun) · zal ijarasi",
    amount: 37_000_000, status: "pending", is_backup: false, ...over,
  };
}

export const ME: PartnerMe = { user_id: 1001, first_name: "Ali", entities: [{ kind: "venue", id: "v-far-1", name: "Farg‘ona Business & Expo Pavilyoni" }] };

export class FakeWS {
  static instances: FakeWS[] = [];
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: string) { FakeWS.instances.push(this); setTimeout(() => this.onopen?.(), 0); }   // haqiqiy brauzerdagidek ulangach onopen
  emit(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
}

type Handler = (init: RequestInit | undefined) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;

/** fetch ni marshrutlaydi: "GET /api/partner/me" -> handler */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { key: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname + new URL(url).search;
    const key = `${init?.method ?? "GET"} ${path}`;
    calls.push({ key, init });
    const route = Object.entries(routes).find(([k]) => key === k || key.startsWith(k + "?"));
    if (!route) throw new Error("kutilmagan so'rov: " + key);
    const { status = 200, body } = await route[1](init);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return { fn, calls };
}
