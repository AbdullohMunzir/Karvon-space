# KARVON Backend — To'liq Production Core Holati (`feature/backend-pilot-core`)

`origin/feature/backend-core` ustiga qurilgan **to'liq real-product backend** (`82` ta OpenAPI yo'li, Alembic `0003` + `0004` + `0005` PostgreSQL migratsiyalari).

## Bajarilgan va testlangan barcha asosiy bloklar

### A. Migratsiya `0003` (Pilot Core)
- **3-rolli qat'iy RBAC** (`organizer`, `partner`, `admin`) + `partner_memberships` ([models.py](app/models.py), [auth.py](app/auth.py), [0003_pilot_core.py](migrations/versions/0003_pilot_core.py)).
- **Real ko'p oylik kalendar (`YYYY-MM-DD`)** + atomik `ON CONFLICT DO NOTHING` provisioning ([calendar_svc.py](app/services/calendar_svc.py)).
- **Ko'p shaharlik atomik marshrut broni** (`POST /api/bookings/route`), **bekor qilish** (`POST /api/bookings/{id}/cancel`), **SLA expiry** (`POST /api/admin/bookings/expire-stale`) ([booking_svc.py](app/services/booking_svc.py)).
- **Mehmonxona avtomatik zaxira fallback** (`PartnerHotel` + `RoomHold` atomik ko'chirish) ([dispatch_svc.py](app/services/dispatch_svc.py)).
- **Audit timeline + Bildirishnomalar** ([audit_svc.py](app/services/audit_svc.py)) va **Didox / A4 HTML shartnoma** ([contract_svc.py](app/services/contract_svc.py), [documents.py](app/routers/documents.py)).
- **Super-Admin API** (Maydon, Mehmonxona, Xizmat CRUD, Hamkor hisoblari, HMAC invite) ([admin.py](app/routers/admin.py)) va **Hamkor kalendar boshqaruvi** ([partner.py](app/routers/partner.py)).

### B. Migratsiya `0004` (Production Hard Core)
- **B2B Moliya Ledger (`invoices`, `payments`, `partner_payouts`)** ([finance_svc.py](app/services/finance_svc.py), [finance.py](app/routers/finance.py), [0004_production_core.py](migrations/versions/0004_production_core.py)):
  - Bron `approved` bo'lishi bilan avtomatik `INV-YYYY-NNNN` hisob-faktura chiqariladi.
  - Bank o'tkazmasi + **Payme / Click / Uzum HMAC-SHA256 webhook** (`external_ref` idempotentlik, `409 OVERPAYMENT` himoyasi).
  - To'liq to'lovdan so'ng avtomatik `PartnerPayout` (`gross - 8% komissiya = net`), `GET /api/partner/payouts`, `PATCH /api/admin/payouts/{id}/mark-paid`, `GET /api/admin/cashflow`.
- **Xavfsiz Media Yuklash (`venue_media`) + Hamkor Bo'lish Arizasi (`partner_applications`)** ([media_svc.py](app/services/media_svc.py), [onboarding.py](app/routers/onboarding.py)):
  - Magic bytes tekshiruvi (JPEG/PNG/WEBP/PDF), `10 MB` limit, UUID fayl nomi, `/media/*` serving.
  - Ommaviy ariza (`POST /api/partner-applications`) -> Admin 1-bosishda tasdiqlashi (`POST /api/admin/partner-applications/{id}/review`).
- **Sessiya bekor qilish (`token_version`), Parol almashtirish (`POST /api/auth/change-password`) va Parol tiklash (`password_reset_tokens`)** ([security.py](app/security.py), [auth.py](app/routers/auth.py), [notify_provider.py](app/services/notify_provider.py)).
- **Avtomatik fon SLA Scheduler va Production Readiness Probe (`GET /api/ready`)** ([scheduler.py](app/services/scheduler.py), [main.py](app/main.py)).

### C. Migratsiya `0005` (Commercial V1.0 Engine)
- **Bo'linadigan zallar ierarxiyasi va texnik pasport (`venue_spaces`)** ([commercial_svc.py](app/services/commercial_svc.py), [commercial.py](app/routers/commercial.py), [0005_commercial_v1.py](migrations/versions/0005_commercial_v1.py)):
  - `Grand Ballroom -> Ballroom A / Ballroom B`: aka-uka zallar parallel bron bo'ladi, ota/to'liq zal esa atomik `409` bilan himoyalanadi.
  - O'tirish matritsasi (`theater`, `classroom`, `u_shape`, `banquet`, `cocktail`) va shift/lift/Wi-Fi texnik pasporti.
- **Moslashuvchan narx qoidalari (`venue_pricing_rules`)**: mavsumiy, ko'p kunlik (`3+ kun -10%`), `hot_date` va `minimum_spend` (`5★ F&B -> 0 so'm zal`).
- **STIR Reestri & Korporativ Jamoa (`GET /api/registry/inn/{inn}`, `organization_members`)**:
  - `planner` byudjet limitidan oshsa bron avtomatik **48 soatlik `soft_hold`** ga o'tadi va CFO ga xabar yuboriladi.
- **2–4 Zal Taqqoslash + Ommaviy CFO Qaror Havolasi (`proposals`, `proposal_options`)**:
  - `POST /api/proposals`, `POST /api/proposals/{id}/share`, `GET/POST /api/public/proposals/{share_token}`, `POST /api/proposals/{id}/convert-booking` (komissiya yashirin).
- **Hamkor Qarshi Taklifi (`dispatch_counter_offers`)**:
  - `POST /api/partner/dispatches/{id}/counter-offer` -> Tashkilotchi qabul qilsa (`POST /api/bookings/{id}/counter-offers/{offer_id}/respond`) sanalar + mehmonxona hold'lari atomik ko'chiriladi.
- **30% / 50% / 20% Bosqichli To'lov (`payment_milestones`), Bekor qilish kalkulyatori (`GET /api/bookings/{id}/cancellation-quote`), Change-Order (`booking_change_orders`) va Izolyatsiyalangan Rooming List (`rooming_guests`)**:
  - Mehmonxona hamkori faqat o'z mehmonxonasiga tushgan delegatlarni ko'radi (`GET /api/partner/bookings/{id}/rooming-list`).

### D. Avtomatik Testlar (`pytest`)
- [x] `backend/tests/test_pilot_core.py` yozildi va o'tdi.
- [x] `backend/tests/test_production_core.py` yozildi va o'tdi.
- [x] `backend/tests/test_commercial_v1.py` yozildi va o'tdi.
- [x] `backend/tests/conftest.py` va `backend/tests/test_migrations.py` PostgreSQL + SQLite fallback + offline `0001 -> 0005` PostgreSQL DDL tekshiruvi bilan yangilandi.

## Deploy muhitida ulanadigan tashqi kalitlar (kod tayyor)
- `docker compose up -d` muhitida jonli PostgreSQL bilan `alembic upgrade head` va `pytest` yurgizish.
- `.env` ga haqiqiy kalitlarni kiritish: `AUTH_SECRET`, `TELEGRAM_BOT_TOKEN`, `BOT_INVITE_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `LLM_API_KEY`, `SMTP_*`, `ESKIZ_*`.
- MChJ rasmiy hujjatlari chiqqach `didox.uz` va Payme/Click merchant kabinet URL larini `.env` / tashqi adapterga ulash.
