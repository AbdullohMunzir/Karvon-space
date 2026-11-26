import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { dispatch, FakeWS, INIT, ME, mockApi, setTelegram } from "./helpers";

const approvedCard = dispatch({ id: "DSP-842-9", booking_id: "KRV-2026-841", status: "approved", vendor_name: "Eski hamkor" });

beforeEach(() => {
  vi.stubEnv("VITE_DEV_USER_ID", "");   // lokal .env.local testlarga ta'sir qilmasin
  setTelegram();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
  window.confirm = vi.fn(() => true);
  window.history.pushState({}, "", "/");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); window.Telegram = undefined; });

function base(items = [dispatch(), approvedCard], me = ME, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /api/partner/me": () => ({ body: me }),
    "GET /api/partner/dispatches": () => ({ body: { items } }),
    ...extra,
  });
}

describe("Mini App", () => {
  it("kutayotgan buyurtmalarni, hamkor nomini va hisoblagichni ko'rsatadi", async () => {
    base();
    render(<App />);
    expect(await screen.findByText("#KRV-2026-842")).toBeInTheDocument();
    expect(screen.getByText("37 000 000 so‘m")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Kutilmoqda/ })).toHaveTextContent("1");
    expect(screen.queryByText("Eski hamkor")).not.toBeInTheDocument(); // tasdiqlangani "Hammasi" tabida
    await userEvent.click(screen.getByRole("tab", { name: "Hammasi" }));
    expect(screen.getByText("Eski hamkor")).toBeInTheDocument();
    expect(window.Telegram!.WebApp!.ready).toHaveBeenCalled();
  });

  it("tasdiqlash: tasdiq so'raydi, PATCH yuboradi, kartani yangilaydi va xabar chiqaradi", async () => {
    const decided = dispatch({ status: "approved", booking_status: "partial" });
    let server = [dispatch()];                        // backend holati: PATCH'dan keyin yangilanadi
    const { calls } = base(server, ME, {
      "GET /api/partner/dispatches": () => ({ body: { items: server } }),
      "PATCH /api/partner/dispatches/DSP-842-1": () => { server = [decided]; return { body: { changed: true, message: "1/6 hamkor tasdiqladi.", dispatch: decided } }; },
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Tasdiqlash" }));
    expect(window.confirm).toHaveBeenCalledWith("Buyurtmani tasdiqlaysizmi?");
    expect(await screen.findByText("1/6 hamkor tasdiqladi.")).toBeInTheDocument();
    const patch = calls.find((c) => c.key.startsWith("PATCH"))!;
    expect(JSON.parse(String(patch.init?.body))).toEqual({ decision: "approved" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Tasdiqlash" })).not.toBeInTheDocument());
    expect(window.Telegram!.WebApp!.HapticFeedback!.notificationOccurred).toHaveBeenCalledWith("success");
  });

  it("rad etish: bekor qilinsa hech narsa yuborilmaydi", async () => {
    window.confirm = vi.fn(() => false);
    const { calls } = base([dispatch()]);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Band (Rad etish)" }));
    expect(window.confirm).toHaveBeenCalled();
    expect(calls.some((c) => c.key.startsWith("PATCH"))).toBe(false);
  });

  it("ikki marta bosish: bajarilayotganda ikkinchi so'rov ketmaydi", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { calls } = base([dispatch()], ME, {
      "PATCH /api/partner/dispatches/DSP-842-1": async () => { await gate; return { body: { changed: true, message: "ok", dispatch: dispatch({ status: "approved" }) } }; },
    });
    render(<App />);
    const btn = await screen.findByRole("button", { name: "Tasdiqlash" });
    await userEvent.click(btn);
    await waitFor(() => expect(screen.getByRole("button", { name: "Yuborilmoqda…" })).toBeDisabled());
    await userEvent.click(screen.getByRole("button", { name: "Band (Rad etish)" })); // o'chiq tugma
    release();
    await waitFor(() => expect(calls.filter((c) => c.key.startsWith("PATCH"))).toHaveLength(1));
  });

  it("qaror xatosi: xabar ko'rsatadi, tugmalar qaytadan yoqiladi", async () => {
    base([dispatch()], ME, {
      "PATCH /api/partner/dispatches/DSP-842-1": () => ({ status: 409, body: { error: { code: "BOOKING_CLOSED", message: "Bu bron bekor qilingan, qaror qabul qilib bo‘lmaydi." } } }),
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Tasdiqlash" }));
    expect(await screen.findByText(/bekor qilingan/)).toBeInTheDocument();
    expect(window.Telegram!.WebApp!.HapticFeedback!.notificationOccurred).toHaveBeenCalledWith("error");
  });

  it("tarmoq xatosi qaror vaqtida: tushunarli xabar", async () => {
    const { fn } = base([dispatch()]);
    render(<App />);
    const btn = await screen.findByRole("button", { name: "Tasdiqlash" });
    fn.mockImplementation(async () => { throw new TypeError("offline"); });
    await userEvent.click(btn);
    expect(await screen.findByText(/aloqa yo‘q/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasdiqlash" })).toBeEnabled();
  });

  it("Telegram tashqarisida: tushuntirish, so'rov yuborilmaydi", async () => {
    setTelegram(null);
    const { fn } = base();
    render(<App />);
    expect(await screen.findByText("Telegram ichida oching")).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it("401: 'Kirish tasdiqlanmadi'", async () => {
    mockApi({
      "GET /api/partner/me": () => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } }),
      "GET /api/partner/dispatches": () => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } }),
    });
    render(<App />);
    expect(await screen.findByText("Kirish tasdiqlanmadi")).toBeInTheDocument();
  });

  it("ulanmagan hamkor: yo'l-yo'riq", async () => {
    base([], { ...ME, entities: [] });
    render(<App />);
    expect(await screen.findByText("Hamkor ulanmagan")).toBeInTheDocument();
  });

  it("server xatosi: 'Qayta urinish' ishlaydi", async () => {
    let ok = false;
    mockApi({
      "GET /api/partner/me": () => (ok ? { body: ME } : { status: 500, body: { error: { code: "X", message: "Server xatosi." } } }),
      "GET /api/partner/dispatches": () => ({ body: { items: [dispatch()] } }),
    });
    render(<App />);
    expect(await screen.findByText("Server xatosi.")).toBeInTheDocument();
    ok = true;
    await userEvent.click(screen.getByRole("button", { name: "Qayta urinish" }));
    expect(await screen.findByText("#KRV-2026-842")).toBeInTheDocument();
  });

  it("chuqur havola (?d=): tasdiqlangan buyurtma 'Hammasi' tabida ochiladi va ajratiladi", async () => {
    window.history.pushState({}, "", "/?d=DSP-842-9");
    base();
    render(<App />);
    const card = (await screen.findByText("Eski hamkor")).closest("li")!;
    expect(card).toHaveClass("ring-brand");
    expect(screen.getByRole("tab", { name: "Hammasi" })).toHaveAttribute("aria-selected", "true");
  });

  it("jonli yangilanish: ulanishda imzo yuboradi; hodisa ro'yxatni qayta yuklaydi, pong/ready esa yuklamaydi", async () => {
    let items = [dispatch()];
    const { calls } = base(items, ME, { "GET /api/partner/dispatches": () => ({ body: { items } }) });
    render(<App />);
    await screen.findByText("#KRV-2026-842");
    await waitFor(() => expect(FakeWS.instances).toHaveLength(1));
    const before = calls.length;
    await waitFor(() => expect(FakeWS.instances[0].send).toHaveBeenCalled());
    const sent = FakeWS.instances[0].send.mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(sent[0]).toEqual({ type: "auth", init_data: INIT });             // birinchi xabar: imzolangan initData
    act(() => FakeWS.instances[0].emit({ type: "pong" }));
    act(() => FakeWS.instances[0].emit({ type: "ready" }));
    await new Promise((r) => setTimeout(r, 450));
    expect(calls.length).toBe(before);
    items = [dispatch(), dispatch({ id: "DSP-843-1", booking_id: "KRV-2026-843", vendor_name: "Yangi buyurtma" })];
    act(() => FakeWS.instances[0].emit({ type: "booking_created" }));
    expect(await screen.findByText("#KRV-2026-843")).toBeInTheDocument();
  });

  it("zaxira so'rovi belgilanadi; kartada maxfiy maydonlar yo'q", async () => {
    base([dispatch({ id: "DSP-842-7", is_backup: true, vendor_type: "catering_transfer", vendor_name: "Zaxira hamkor" })]);
    render(<App />);
    const card = (await screen.findByText("Zaxira hamkor")).closest("li")!;
    expect(within(card).getByText(/Zaxira so‘rov/)).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/komissiya|STIR|jami/i);
  });
});
