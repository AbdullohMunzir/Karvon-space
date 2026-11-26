import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, FakeWS, REGIONS, USER, VENUES, renderFull } from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => vi.unstubAllGlobals());

const catalog = {
  "GET /api/regions": () => ({ body: { view_box: "0 0 760 440", items: REGIONS } }),
  "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items: VENUES } }),
  "GET /api/bookings": () => ({ body: { items: [] } }),
};
const HOME = { name: /KARVON — B2B (Tadbir Konstruktori|Конструктор событий|Event Constructor)/ };

describe("Loginsiz kirish va rollar", () => {
  it("/login va /register yo‘llari to‘g‘ridan-to‘g‘ri bosh sahifaga yo‘naltiriladi", async () => {
    const { unmount } = renderFull("/login", { ...catalog }, USER);
    expect(await screen.findByRole("heading", HOME)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tizimga kirish" })).not.toBeInTheDocument();
    unmount();

    renderFull("/register", { ...catalog }, USER);
    expect(await screen.findByRole("heading", HOME)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ro‘yxatdan o‘tish" })).not.toBeInTheDocument();
  });

  it("saytga kirganda login oynasisiz toza 6-bandli navigatsiya ko‘rinadi; chiqish va admin menyulari yo‘q", async () => {
    renderFull("/", { ...catalog }, USER);
    expect(await screen.findByRole("heading", HOME)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Asosiy" });
    expect(within(nav).getAllByRole("link").map((el) => el.getAttribute("href"))).toEqual([
      "/",
      "/venues",
      "/booking",
      "/bookings",
      "/telegram-bot",
      "/documents",
    ]);
    expect(screen.getByText("KARVON Demo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Chiqish" })).not.toBeInTheDocument();
    expect(screen.queryByText("Takliflar (CFO)")).not.toBeInTheDocument();
    expect(screen.queryByText("Roadshow marshrut")).not.toBeInTheDocument();
  });

  it("hatto admin sessiyada ham hakamga ortiqcha admin/profil/moliya yorliqlari chiqmaydi", async () => {
    renderFull("/", { ...catalog }, ADMIN);
    expect(await screen.findByRole("heading", HOME)).toBeInTheDocument();
    expect(screen.queryByText("Administrator")).not.toBeInTheDocument();
    expect(screen.queryByText("Admin boshqaruv")).not.toBeInTheDocument();
    expect(screen.queryByText("Jamoa & Rollar")).not.toBeInTheDocument();
  });
});
