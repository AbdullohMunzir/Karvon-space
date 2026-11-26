import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import Catalog from "../src/pages/Catalog";
import { REGIONS, VENUES, mockApi, renderApp, venue } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const base = (over: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({
    "GET /api/regions": () => ({ body: { view_box: "0 0 760 440", items: REGIONS } }),
    "GET /api/venues": ({ url }) => {
      const reg = url.searchParams.get("region"), q = url.searchParams.get("q")?.toLowerCase();
      let items = VENUES;
      if (reg) items = items.filter((v) => v.region_key === reg);
      if (q) items = items.filter((v) => (v.name + v.city).toLowerCase().includes(q));
      return { body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items } };
    },
    ...over,
  });

describe("Katalog", () => {
  it("umumiy ko'rsatkichlar va maydon kartalarini ko'rsatadi", async () => {
    base();
    renderApp(<Catalog />);
    expect(await screen.findByText("Silk Road Samarkand Kongress Markazi")).toBeInTheDocument();
    const stats = screen.getByLabelText("Umumiy ko‘rsatkichlar");
    expect(stats).toHaveTextContent("14 hudud");
    expect(stats).toHaveTextContent("15 ta maydon");
    expect(stats).toHaveTextContent("4 055 xona fondi");
    const card = screen.getByTestId("venue-v-far-1");
    expect(within(card).getByText("Eng yaqin: 10-dek")).toBeInTheDocument();
    expect(within(card).getByText("18 500 000 so‘m")).toBeInTheDocument();
    expect(within(card).getByText("Demo ma‘lumot: tasdiqlangan hamkor emas")).toBeInTheDocument();
    expect(within(screen.getByTestId("venue-v-tsh-2")).getByText("To‘liq band")).toBeInTheDocument();
  });

  it("filtrlar API'ga so'rov parametri sifatida ketadi va 'Tozalash' ularni olib tashlaydi", async () => {
    const { calls } = base();
    renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    await userEvent.selectOptions(screen.getByLabelText("Viloyat"), "samarqand");
    await waitFor(() => expect(calls.some((c) => c.search.includes("region=samarqand"))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Sana"), "16");
    await userEvent.selectOptions(screen.getByLabelText("Sig‘im"), "700");
    await userEvent.selectOptions(screen.getByLabelText("Format"), "Ko‘rgazma & Ekspo");
    await waitFor(() => {
      const last = calls.filter((c) => c.key === "GET /api/venues").at(-1)!;
      expect(new URLSearchParams(last.search).toString()).toBe(new URLSearchParams({ region: "samarqand", day: "16", format: "Ko‘rgazma & Ekspo", min_cap: "700" }).toString());
    });
    await userEvent.click(screen.getByRole("button", { name: "Tozalash" }));
    await waitFor(() => expect(calls.filter((c) => c.key === "GET /api/venues").at(-1)!.search).toBe(""));
  });

  it("qidiruv kechiktirib (debounce) yuboriladi: har harfga alohida so'rov yo'q", async () => {
    const { of } = base();
    renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    const before = of("GET /api/venues").length;
    await userEvent.type(screen.getByLabelText("Qidiruv"), "silk");
    await waitFor(() => expect(of("GET /api/venues").some((c) => c.search === "?q=silk")).toBe(true));
    expect(of("GET /api/venues").length - before).toBeLessThanOrEqual(2);
    const list = await screen.findByLabelText("Maydonlar ro‘yxati");
    await waitFor(() => expect(within(list).queryByText("CAEx Uzbekistan")).not.toBeInTheDocument());
    expect(within(list).getByText("Silk Road Samarkand Kongress Markazi")).toBeInTheDocument();
  });

  it("sana filtrida kartada 'N-dek bo'sh' ko'rinadi", async () => {
    base();
    renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    await userEvent.selectOptions(screen.getByLabelText("Sana"), "16");
    expect((await screen.findAllByText("16-dek bo‘sh")).length).toBeGreaterThan(0);
  });

  it("natija bo'sh bo'lsa tushuntirish va tozalash tugmasi", async () => {
    base({ "GET /api/venues": () => ({ body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items: [] } }) });
    renderApp(<Catalog />);
    expect(await screen.findByText("Tanlangan shartlarga mos bo‘sh maydon topilmadi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filtrlarni tozalash" })).toBeInTheDocument();
  });

  it("server xatosi: o'zbekcha xabar va 'Qayta urinish'", async () => {
    let fail = true;
    base({ "GET /api/venues": () => (fail ? { status: 500, body: { error: { code: "X", message: "Server xatosi yuz berdi." } } } : { body: { total_regions: 14, total_venues: 15, total_rooms: 4055, items: VENUES } }) });
    renderApp(<Catalog />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Server xatosi yuz berdi.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Qayta urinish" }));
    expect(await screen.findByText("CAEx Uzbekistan")).toBeInTheDocument();
  });
});

describe("Xarita", () => {
  const regionPath = (container: HTMLElement, key: string) => container.querySelector(`path[data-region="${key}"]`)!;

  it("maydoni bor hududlar bosiladigan, boshqalari faol emas", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    expect(regionPath(container, "samarqand")).toHaveAttribute("role", "button");
    expect(regionPath(container, "buxoro")).not.toHaveAttribute("role");        // maydon yo'q
    expect(regionPath(container, "buxoro")).toHaveAttribute("data-state", "none");
  });

  it("hududni bosish maydonni tanlaydi va ko'rib chiqish kartasini yangilaydi", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    fireEvent.click(regionPath(container, "samarqand"));
    const preview = screen.getByTestId("map-preview");
    expect(preview).toHaveTextContent("Silk Road Samarkand Kongress Markazi");
    expect(regionPath(container, "samarqand")).toHaveAttribute("data-state", "selected");
    expect(screen.getByTestId("venue-v-sam-1")).toHaveAttribute("aria-current", "true");
    expect(screen.getByTestId("map-price-pill")).toHaveTextContent("24 000 000");
  });

  it("2+ maydonli hududni qayta bosish maydonlarni aylantiradi", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    fireEvent.click(regionPath(container, "toshkent_city"));
    const first = screen.getByTestId("map-preview").textContent;
    fireEvent.click(regionPath(container, "toshkent_city"));
    expect(screen.getByTestId("map-preview").textContent).not.toBe(first);
    expect(screen.getByLabelText("Toshkent sh.: 2 ta maydon", { selector: "path" })).toBeInTheDocument();
  });

  it("ikki marta bosish kalendarga o'tkazadi; klaviatura (Enter) tanlaydi", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    fireEvent.keyDown(regionPath(container, "samarqand"), { key: "Enter" });
    expect(screen.getByTestId("map-preview")).toHaveTextContent("Silk Road");
    fireEvent.doubleClick(regionPath(container, "samarqand"));
    expect(await screen.findByTestId("opened-detail", {}, { timeout: 4000 })).toBeInTheDocument();   // yuklama ostida ham barqaror
  });

  it("filtrdan chiqib ketgan maydon xaritada ham yo'qoladi", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    await userEvent.selectOptions(screen.getByLabelText("Viloyat"), "fargona");
    await waitFor(() => expect(regionPath(container, "samarqand")).toHaveAttribute("data-state", "none"));
    expect(venue().id).toBe("v-far-1");
  });
});


describe("Xarita zoom", () => {
  it("'Toshkent & Vodiy' tugmasi ko'rinish oynasini kattalashtiradi va qaytaradi", async () => {
    base();
    const { container } = renderApp(<Catalog />);
    await screen.findByText("CAEx Uzbekistan");
    const svg = () => container.querySelector("svg[aria-label='O‘zbekiston viloyatlari xaritasi']")!;
    expect(svg()).toHaveAttribute("viewBox", "0 0 760 440");
    await userEvent.click(screen.getByRole("button", { name: "Toshkent & Vodiy" }));
    expect(svg()).toHaveAttribute("viewBox", "430 155 315 182");
    expect(screen.getByRole("button", { name: "Toshkent & Vodiy" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "O‘zbekiston" }));
    expect(svg()).toHaveAttribute("viewBox", "0 0 760 440");
  });
});
