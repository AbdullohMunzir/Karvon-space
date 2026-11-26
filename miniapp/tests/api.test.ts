import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, decide, getDispatches, getMe, wsUrl } from "../src/api";
import { INIT, ME, mockApi, setTelegram } from "./helpers";

beforeEach(() => { vi.stubEnv("VITE_DEV_USER_ID", ""); setTelegram(); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); window.Telegram = undefined; });

describe("api", () => {
  it("har so'rovga imzolangan initData sarlavhasini qo'shadi", async () => {
    const { calls } = mockApi({ "GET /api/partner/me": () => ({ body: ME }) });
    expect(await getMe()).toEqual(ME);
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`tma ${INIT}`);
  });

  it("Telegram'siz sarlavha yo'q (token yoki dev kalit sizib chiqmaydi)", async () => {
    setTelegram(null);
    const { calls } = mockApi({ "GET /api/partner/me": () => ({ body: ME }) });
    await getMe();
    const h = calls[0].init?.headers as Record<string, string>;
    expect(h.Authorization).toBeUndefined();
  });

  it("ro'yxat va qaror so'rovlari to'g'ri yo'lga ketadi", async () => {
    const { calls } = mockApi({
      "GET /api/partner/dispatches": () => ({ body: { items: [] } }),
      "PATCH /api/partner/dispatches/DSP-842-1": () => ({ body: { changed: true, message: "ok", dispatch: {} } }),
    });
    expect(await getDispatches()).toEqual([]);
    await decide("DSP-842-1", "approved");
    expect(calls.map((c) => c.key)).toEqual(["GET /api/partner/dispatches?status=all", "PATCH /api/partner/dispatches/DSP-842-1"]);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ decision: "approved" });
  });

  it("backend xato formatini (o'zbekcha xabar) ApiError ga aylantiradi", async () => {
    mockApi({ "GET /api/partner/me": () => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Kirish uchun Telegram ilovasidan oching." } } }) });
    const e = await getMe().catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect([e.status, e.code, e.message]).toEqual([401, "UNAUTHORIZED", "Kirish uchun Telegram ilovasidan oching."]);
  });

  it("JSON bo'lmagan xatoda ham tushunarli xabar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    const e = await getMe().catch((x) => x);
    expect(e.status).toBe(502);
    expect(e.message).toMatch(/Xatolik/);
  });

  it("tarmoq uzilganda NETWORK xatosi", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const e = await getMe().catch((x) => x);
    expect([e.status, e.code]).toEqual([0, "NETWORK"]);
  });

  it("WebSocket manzili http(s) dan ws(s) ga o'tadi", () => {
    expect(wsUrl()).toMatch(/^wss?:\/\/.+\/api\/ws\/updates$/);
  });

  it("API manzili bo'sh bo'lsa (bitta origin) WebSocket joriy manzildan olinadi", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_API_URL", "");
    const mod = await import("../src/api");
    expect(mod.API_URL).toBe("");
    expect(mod.wsUrl()).toBe(`ws://${window.location.host}/api/ws/updates`);
    vi.unstubAllEnvs();
  });
});
