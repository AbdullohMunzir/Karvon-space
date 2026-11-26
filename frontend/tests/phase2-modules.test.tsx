import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, FakeWS, USER, renderFull, venue } from "./helpers";

beforeEach(() => {
  FakeWS.instances = [];
  vi.stubGlobal("WebSocket", FakeWS);
});

describe("2-bosqich barcha CRUD sahifalari (Finance, Documents, Team, Profile, Partner, Admin)", () => {
  it("Finance sahifasi invoyslar, 30/50/20 bosqichlar va admin cashflow'ni yuklaydi", async () => {
    const user = userEvent.setup();
    renderFull(
      "/finance",
      {
        "GET /api/invoices": () => ({
          body: {
            items: [
              {
                id: "INV-2026-0001",
                booking_id: "KRV-2026-0001",
                org_name: "Asaka Bank AJ",
                org_inn: "200123456",
                subtotal: 100_000_000,
                vat_amount: 12_000_000,
                total_amount: 112_000_000,
                paid_amount: 33_600_000,
                balance_due: 78_400_000,
                status: "partially_paid",
                due_at: "2026-12-01",
                paid_at: null,
                created_at: "2026-11-20",
                payments: [
                  {
                    id: 1,
                    invoice_id: "INV-2026-0001",
                    provider: "bank_transfer",
                    external_ref: "PP-001",
                    amount: 33_600_000,
                    status: "confirmed",
                    note: "30% avans",
                    created_at: "2026-11-21",
                  },
                ],
              },
            ],
          },
        }),
        "GET /api/admin/cashflow": () => ({
          body: {
            invoiced_total: 112_000_000,
            collected_total: 33_600_000,
            outstanding_receivables: 78_400_000,
            partner_payouts_pending: 20_000_000,
            partner_payouts_paid: 10_000_000,
            net_commission_earned: 8_960_000,
          },
        }),
        "GET /api/admin/payouts": () => ({ body: { items: [] } }),
        "GET /api/invoices/INV-2026-0001/milestones": () => ({
          body: {
            items: [
              { id: 1, invoice_id: "INV-2026-0001", seq: 1, label: "1-bosqich: 30% Avans", percent: 30, amount: 33_600_000, due_at: "2026-11-25", status: "paid", paid_at: "2026-11-21" },
              { id: 2, invoice_id: "INV-2026-0001", seq: 2, label: "2-bosqich: 50% Tadbirdan oldin", percent: 50, amount: 56_000_000, due_at: "2026-12-10", status: "pending", paid_at: null },
            ],
          },
        }),
      },
      ADMIN,
    );

    expect(await screen.findByText("INV-2026-0001")).toBeInTheDocument();
    expect(screen.getByText("Asaka Bank AJ")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "30/50/20 & To‘lovlar" }));
    expect(await screen.findByText("1-bosqich: 30% Avans")).toBeInTheDocument();
    expect(screen.getByText("2-bosqich: 50% Tadbirdan oldin")).toBeInTheDocument();
  });

  it("Documents sahifasi Didox shartnomalarini qidiradi va ko‘rsatadi", async () => {
    renderFull(
      "/documents",
      {
        "GET /api/documents": () => ({
          body: {
            items: [
              {
                booking_id: "KRV-2026-0002",
                contract_no: "KRV-DOC-2026-02",
                event_title: "Toshkent FinTech Forum",
                venue_name: "CAEx Uzbekistan",
                org_name: "Uzum Market MChJ",
                org_inn: "309888777",
                date_start: "2026-12-15",
                duration_days: 2,
                subtotal: 80_000_000,
                vat_amount: 9_600_000,
                total_price: 89_600_000,
                platform_commission: 6_400_000,
                contract_hash: "abcdef1234567890abcdef1234567890",
                booking_status: "approved",
                ready_for_eimzo: true,
                created_at: "2026-11-22",
              },
            ],
          },
        }),
      },
      USER,
    );

    expect(await screen.findByText("KRV-DOC-2026-02")).toBeInTheDocument();
    expect(screen.getByText("Toshkent FinTech Forum")).toBeInTheDocument();
    expect(screen.getByText("E-IMZO tayyor")).toBeInTheDocument();
  });

  it("Team sahifasi tashkilot xodimlarini ko‘rsatadi va yangi a’zo qo‘shadi", async () => {
    const user = userEvent.setup();
    const api = renderFull(
      "/team",
      {
        "GET /api/organization/members": () => ({
          body: {
            items: [
              {
                id: 1,
                org_inn: "309123456",
                org_name: "Karvon Event MChJ",
                user_id: 2,
                email: "planner@karvon.uz",
                full_name: "Dilshod Planner",
                org_role: "planner",
                approval_limit: 200_000_000,
                is_agency: false,
                agency_markup_pct: 0,
              },
            ],
          },
        }),
        "POST /api/organization/members": ({ body }) => ({
          status: 201,
          body: {
            id: 2,
            org_inn: body.org_inn,
            org_name: body.org_name,
            user_id: 5,
            email: body.email,
            full_name: "Nodira CFO",
            org_role: body.org_role,
            approval_limit: body.approval_limit,
            is_agency: body.is_agency,
            agency_markup_pct: body.agency_markup_pct,
          },
        }),
      },
      USER,
    );

    expect(await screen.findByText("Dilshod Planner")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Xodim qo‘shish" }));
    await user.type(screen.getByLabelText("Tashkilot STIR (9 raqam)"), "309123456");
    await user.type(screen.getByLabelText("Tashkilot nomi"), "Karvon Event MChJ");
    await user.type(screen.getByLabelText("Xodim email / logini"), "cfo@karvon.uz");
    await user.click(screen.getByRole("button", { name: "Jamoaga qo‘shish" }));

    expect(await screen.findByText("Nodira CFO")).toBeInTheDocument();
    expect(api.of("POST /api/organization/members")).toHaveLength(1);
  });

  it("Profile sahifasi foydalanuvchi rekvizitlarini yuklaydi va yangilaydi", async () => {
    const user = userEvent.setup();
    const api = renderFull(
      "/profile",
      {
        "GET /api/auth/profile": () => ({
          body: { ...USER, org_name: "Eski Kompaniya", org_inn: "309111222", phone: "+998901112233" },
        }),
        "PATCH /api/auth/me": ({ body }) => ({
          body: { ...USER, full_name: body.full_name, org_name: body.org_name, org_inn: body.org_inn, phone: body.phone },
        }),
      },
      USER,
    );

    const nameInput = await screen.findByLabelText("Ism va familiya");
    expect(nameInput).toHaveValue("Tashkilotchi Bir");

    await user.clear(nameInput);
    await user.type(nameInput, "Yangi Ism");
    await user.click(screen.getByRole("button", { name: "O‘zgarishlarni saqlash" }));

    expect(await screen.findByText("Profil ma’lumotlari muvaffaqiyatli saqlandi.")).toBeInTheDocument();
    expect(api.of("PATCH /api/auth/me")[0].body.full_name).toBe("Yangi Ism");
  });

  it("Partner Portal hamkor hisobi bilan buyurtmani tasdiqlaydi", async () => {
    const user = userEvent.setup();
    const api = renderFull(
      "/partner",
      {
        "GET /api/partner/me": () => ({
          body: { user_id: 9, first_name: "Hilton Hamkor", auth_mode: "web", entities: [{ kind: "venue", id: "v-tsh-1", name: "CAEx Uzbekistan" }] },
        }),
        "GET /api/partner/dispatches": () => ({
          body: {
            items: [
              {
                id: "d-1",
                booking_id: "KRV-2026-0010",
                booking_status: "pending",
                venue_name: "CAEx Uzbekistan",
                vendor_type: "venue",
                vendor_name: "CAEx Uzbekistan",
                payload_summary: "15-dek · 2 kun · Plenar zal",
                amount: 55_000_000,
                status: "pending",
                is_backup: false,
              },
            ],
          },
        }),
        "GET /api/partner/payouts": () => ({ body: { items: [] } }),
        "PATCH /api/partner/dispatches/d-1": ({ body }) => ({
          body: {
            changed: true,
            message: "Buyurtma muvaffaqiyatli tasdiqlandi.",
            dispatch: {
              id: "d-1",
              booking_id: "KRV-2026-0010",
              booking_status: "approved",
              venue_name: "CAEx Uzbekistan",
              vendor_type: "venue",
              vendor_name: "CAEx Uzbekistan",
              payload_summary: "15-dek · 2 kun · Plenar zal",
              amount: 55_000_000,
              status: body.decision,
              is_backup: false,
            },
          },
        }),
      },
      { id: 9, email: "hotel@partner.uz", full_name: "Hilton Hamkor", role: "partner" },
    );

    expect(await screen.findByText("Xush kelibsiz, Hilton Hamkor")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tasdiqlash" }));

    expect(await screen.findByText("Buyurtma muvaffaqiyatli tasdiqlandi.")).toBeInTheDocument();
    expect(api.of("PATCH /api/partner/dispatches/d-1")[0].body.decision).toBe("approved");
  });

  it("Admin sahifasi GMV ko‘rsatkichlarini yuklaydi va hamkor arizasini tasdiqlaydi", async () => {
    const user = userEvent.setup();
    renderFull(
      "/admin",
      {
        "GET /api/admin/overview": () => ({
          body: {
            total_bookings: 5,
            approved_bookings: 3,
            pending_bookings: 2,
            pending_dispatches: 4,
            approved_gmv: 450_000_000,
            approved_commission_revenue: 36_000_000,
            total_venues: 15,
            verified_venues: 5,
            demo_venues: 10,
            total_organizers: 8,
            total_partner_accounts: 3,
          },
        }),
        "GET /api/admin/cashflow": () => ({
          body: {
            invoiced_total: 450_000_000,
            collected_total: 300_000_000,
            outstanding_receivables: 150_000_000,
            partner_payouts_pending: 40_000_000,
            partner_payouts_paid: 220_000_000,
            net_commission_earned: 36_000_000,
          },
        }),
        "GET /api/admin/partner-applications": () => ({
          body: {
            items: [
              {
                id: 7,
                applicant_name: "Rustam",
                email: "rustam@samarkand.uz",
                phone: "+998901234567",
                company_name: "Registon Plaza MChJ",
                org_inn: "309555666",
                entity_kind: "venue",
                region_key: "samarqand",
                city: "Samarqand",
                entity_name: "Registon Grand Hall",
                capacity: 600,
                base_rooms: 120,
                price_per_day: 30_000_000,
                notes: "",
                status: "pending",
                created_at: "2026-11-24",
              },
            ],
          },
        }),
        "GET /api/venues": () => ({
          body: { total_regions: 14, total_venues: 1, total_rooms: 215, items: [venue()] },
        }),
        "POST /api/admin/partner-applications/7/review": () => ({
          body: {
            application: {
              id: 7,
              applicant_name: "Rustam",
              email: "rustam@samarkand.uz",
              phone: "+998901234567",
              company_name: "Registon Plaza MChJ",
              org_inn: "309555666",
              entity_kind: "venue",
              region_key: "samarqand",
              city: "Samarqand",
              entity_name: "Registon Grand Hall",
              capacity: 600,
              base_rooms: 120,
              price_per_day: 30_000_000,
              notes: "",
              status: "approved",
              created_at: "2026-11-24",
            },
            created_entity_id: "v-sam-p7",
            temp_password: "Krv12349!",
            telegram_start_command: "/start payload123",
          },
        }),
      },
      ADMIN,
    );

    expect(await screen.findByText("Registon Grand Hall")).toBeInTheDocument();
    expect(screen.getByText("450 000 000 so‘m")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tasdiqlash va hisob ochish" }));
    expect(await screen.findByText("Krv12349!")).toBeInTheDocument();
    expect(screen.getByText("/start payload123")).toBeInTheDocument();
  });
});
