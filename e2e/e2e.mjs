import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";

import path from "node:path";
import { fileURLToPath } from "node:url";
const REPO = process.env.KARVON_REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Standart: backend o'zi xizmat qiladigan bitta manzil. Boshqa manzil: E2E_BASE=http://172.20.10.2:8000 (LAN) yoki E2E_BASE=http://localhost:5173 E2E_API=http://localhost:8000 (Vite dev)
const BASE = process.env.E2E_BASE || "http://localhost:8000", API = process.env.E2E_API || BASE;
const SHOT = process.argv[2] || (fs.mkdirSync(REPO + "/.run/e2e", { recursive: true }), REPO + "/.run/e2e");
const env = Object.fromEntries(fs.readFileSync(REPO + "/.env", "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const TS = Date.now();
const PASS = "Parol12345Xx";
const results = [], consoleErrors = [], failedRequests = [];

const ok = (name, cond, extra = "") => { results.push({ name, pass: !!cond }); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  <- " + extra}`); };

function initData(uid) {
  const f = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAHe2e", user: JSON.stringify({ id: uid, first_name: "E2E" }) };
  const check = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(env.TELEGRAM_BOT_TOKEN).digest();
  f.hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams(f).toString();
}
const partnerApi = async (path, init = {}) => {
  const r = await fetch(API + path, { ...init, headers: { authorization: "tma " + initData(900001), "content-type": "application/json", ...(init.headers || {}) } });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true, args: ["--no-sandbox"] });
async function newPage(name) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`[${name}] ${m.text()}`); });
  page.on("pageerror", (e) => consoleErrors.push(`[${name}] PAGEERROR ${e.message}`));
  page.on("requestfailed", (r) => failedRequests.push(`[${name}] ${r.method()} ${r.url()} ${r.failure()?.errorText}`));
  return { ctx, page };
}

try {
  // ---------- 1. kirmagan foydalanuvchi ----------
  const { page, ctx } = await newPage("A");
  await page.goto(BASE + "/venues/v-far-1");
  await page.waitForURL(/\/login\?next=/);
  ok("kirmagan foydalanuvchi login sahifasiga yo'naltirildi (qaytish manzili bilan)", page.url().includes("next=%2Fvenues%2Fv-far-1"));
  await page.screenshot({ path: `${SHOT}/e2e-1-login.png` });

  // ---------- 2. ro'yxatdan o'tish ----------
  await page.getByRole("link", { name: "Ro‘yxatdan o‘ting" }).click();
  await page.getByLabel("Ism va familiya").fill("E2E Tashkilotchi");
  await page.getByLabel("Email").fill(`e2e+${TS}@test.uz`);
  await page.getByLabel("Parol").fill("qisqa");
  await page.getByRole("button", { name: "Ro‘yxatdan o‘tish" }).click();
  await page.getByRole("alert").waitFor();
  ok("zaif parol backend xabari bilan rad etildi", /kamida 10 belgi/i.test(await page.getByRole("alert").innerText()));
  await page.getByLabel("Parol").fill(PASS);
  await page.getByRole("button", { name: "Ro‘yxatdan o‘tish" }).click();
  await page.waitForURL(/\/venues\/v-far-1/);                                            // asl sahifaga qaytdi
  ok("ro'yxatdan o'tgach asl sahifaga (maydon) qaytdi", true);
  const cookies = await ctx.cookies();
  const sess = cookies.find((c) => c.name === "karvon_session");
  ok("sessiya cookie'si HttpOnly va SameSite=Lax", sess?.httpOnly === true && sess?.sameSite === "Lax", JSON.stringify(sess));
  ok("JavaScript sessiya cookie'sini o'qiy olmaydi", !(await page.evaluate(() => document.cookie)).includes("karvon_session"));
  ok("token localStorage/sessionStorage'da emas", (await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).indexOf("eyJ") === -1);

  // ---------- 2b. bosh sahifa va AI Brief ----------
  await page.goto(BASE + "/");
  await page.getByRole("heading", { name: /Xayrli (tun|tong|kun|kech), E2E/ }).waitFor();
  ok("bosh sahifa: salomlashuv ismi bilan", true);
  await page.getByLabel("Ko‘rsatkichlar").waitFor();
  await page.waitForFunction(() => /eng yaqin bo‘sh sana/i.test(document.body.innerText) && /\d+-dekabr/.test(document.body.innerText));
  const kpiText = await page.getByLabel("Ko‘rsatkichlar").innerText();
  ok("KPI: yangi tashkilotchida faol bron 0, katalogdan bo'sh sana ko'rinadi", /faol bronlar\s*\n?\s*0/i.test(kpiText) && /\d+-dekabr/.test(kpiText), kpiText.replace(/\s+/g, " "));
  await page.getByLabel("Tadbir tavsifi").fill("Samarqandda 5-dekabrdan 120 delegatlik konferensiya, 2 kun, 60 ta xona, tarjima kerak");
  await page.getByRole("button", { name: "Tahlil qilish" }).click();
  const brief = page.getByTestId("brief-result");
  await brief.waitFor();
  const bt = await brief.innerText();
  ok("AI Brief: hudud, sana, odam soni, xona ajratildi", /Samarqand/.test(bt) && /5–6-dekabr \(2 kun\)/.test(bt) && /120 kishi/.test(bt) && /60 ta/.test(bt), bt.replace(/\s+/g, " "));
  ok("AI Brief: tarjima xizmati belgilandi, narx yo'q", /Tarjima/.test(bt) && !/so‘m/.test(bt));
  await page.getByRole("button", { name: /Mos maydonlarni ko‘rish/ }).click();
  await page.waitForURL(/\/venues\?.*region=samarqand/);
  ok("brief natijasi katalog filtrlariga o'tdi (viloyat, sana)", /day=5/.test(page.url()) && /region=samarqand/.test(page.url()), page.url());
  await page.getByTestId("venue-v-sam-1").waitFor();
  ok("katalog: faqat Samarqand maydoni ko'rsatildi", (await page.getByRole("list", { name: "Maydonlar ro‘yxati" }).locator("> li").count()) === 1);
  await page.screenshot({ path: `${SHOT}/e2e-1b-dashboard-catalog.png` });

  // ---------- 3. maydon sahifasi: sana, xona, ekspo ----------
  await page.goto(BASE + "/venues/v-far-1");
  await page.getByRole("grid").waitFor();
  await page.getByRole("button", { name: "2 kun" }).click();
  await page.getByRole("gridcell", { name: /^24-dekabr/ }).click();
  await page.getByLabel("Kerakli xonalar soni").fill("120");
  const plus = page.getByRole("button", { name: "3×3 m standart stend: ko‘paytirish" });
  for (let i = 0; i < 10; i++) await plus.click();
  await page.getByRole("button", { name: "1", exact: true }).click();                  // montaj 1 kun
  await page.getByLabel("Xona taqsimoti").waitFor();
  const alloc = await page.getByLabel("Xona taqsimoti").locator("li").count();
  ok("Split Room Block: 120 xona 2 ta mehmonxonaga taqsimlandi (backenddan)", alloc === 2, `alloc=${alloc}`);
  await page.getByRole("progressbar", { name: "Maydon bandligi" }).waitFor();
  ok("Ekspo: m² va kW progress-barlari backend hisobi bilan chiqdi", (await page.getByText(/\/ 1 800 m²/).count()) > 0);
  await page.getByRole("checkbox", { name: /Transfer & Keytering/ }).check();
  await page.screenshot({ path: `${SHOT}/e2e-2-venue.png`, fullPage: true });
  await page.getByRole("link", { name: "Paketga o‘tish" }).click();

  // ---------- 4. smeta va bron ----------
  await page.getByText("Korporativ smeta").waitFor();
  const total = await page.getByTestId("total").innerText();
  ok("smeta backenddan keldi (jami so'm bilan)", /\d[\d ]+ so‘m/.test(total), total);
  ok("komissiya tashkilotchiga ko'rinmaydi", (await page.getByText(/komissiya/i).count()) === 0);
  const sendBtn = page.getByRole("button", { name: "Bron yuborish" });
  ok("STIR va nom to'ldirilmaguncha 'Bron yuborish' o'chiq", await sendBtn.isDisabled());
  await page.getByLabel("Kompaniya / agentlik nomi").fill("E2E Consulting MChJ");
  await page.getByLabel("STIR (9 raqam)").fill("30948abc2715");
  ok("STIR maydoni harflarni qabul qilmaydi", (await page.getByLabel("STIR (9 raqam)").inputValue()) === "309482715");
  await page.screenshot({ path: `${SHOT}/e2e-3-package.png`, fullPage: true });
  await sendBtn.click();
  await page.waitForURL(/\/bookings\/KRV-/);
  const bookingId = page.url().split("/").pop();
  ok("bron yaratildi va holat sahifasi ochildi", /^KRV-2026-\d+$/.test(bookingId), bookingId);
  await page.getByText("Bron yuborildi").waitFor();
  const pendingRows = await page.getByLabel("Hamkorlar").locator("li").count();
  ok("hamkorlarga alohida dispatch'lar yaratildi (zal, mehmonxonalar, ekspo, transfer)", pendingRows >= 5, `rows=${pendingRows}`);
  await page.screenshot({ path: `${SHOT}/e2e-4-booking-pending.png`, fullPage: true });

  // ---------- 5. hamkor javobi: jonli yangilanish (F5 siz) ----------
  const list = await partnerApi("/api/partner/dispatches?status=pending");
  const mine = list.body.items.filter((d) => d.booking_id === bookingId);
  ok("hamkor (Telegram imzosi bilan) o'z buyurtmalarini ko'radi", mine.length === pendingRows, `mine=${mine.length} rows=${pendingRows}`);
  const leaked = JSON.stringify(mine);
  ok("hamkor javobida jami summa/komissiya/mijoz ma'lumoti yo'q", !/total_price|commission|org_inn|E2E Consulting/.test(leaked));
  let approved = 0;
  for (const d of mine) { const r = await partnerApi(`/api/partner/dispatches/${d.id}`, { method: "PATCH", body: JSON.stringify({ decision: "approved" }) }); if (r.status === 200) approved++; }
  ok("hamkor hamma buyurtmani tasdiqladi (API)", approved === mine.length, `approved=${approved}/${mine.length}`);
  await page.getByText("Barcha hamkorlar tasdiqladi: sanalar sizga band qilindi.").waitFor({ timeout: 8000 });
  ok("sahifa F5 siz yangilandi: bron 'Tasdiqlandi'", true);
  ok("hisoblagich: hammasi tasdiqladi", new RegExp(`${mine.length} / ${mine.length} tasdiqladi`).test(await page.locator("body").innerText()));
  await page.screenshot({ path: `${SHOT}/e2e-5-booking-approved.png`, fullPage: true });

  // ---------- 6. ro'yxat va katalogdagi kalendar ----------
  await page.getByRole("navigation", { name: "Asosiy" }).getByRole("link", { name: "Bronlar" }).click();
  await page.getByLabel("Bronlar").waitFor();
  ok("'Bronlar' ro'yxatida faqat o'z broni (seed bronlar ko'rinmaydi)", (await page.getByLabel("Bronlar").locator("a").count()) === 1);
  const cal = await (await ctx.request.get(API + "/api/venues/v-far-1")).json();
  ok("kalendarda 23-26 kunlar band (montaj + 2 kun)", [23, 24, 25].every((d) => cal.booked_days.includes(d)), JSON.stringify(cal.booked_days));

  // ---------- 7. avtorizatsiya: boshqa tashkilotchi ----------
  const B = await newPage("B");
  await B.page.goto(BASE + "/register");
  await B.page.getByLabel("Ism va familiya").fill("Boshqa Tashkilotchi");
  await B.page.getByLabel("Email").fill(`e2e2+${TS}@test.uz`);
  await B.page.getByLabel("Parol").fill(PASS);
  await B.page.getByRole("button", { name: "Ro‘yxatdan o‘tish" }).click();
  await B.page.getByRole("heading", { name: /Xayrli (tun|tong|kun|kech), Boshqa/ }).waitFor();   // ro'yxatdan o'tgach bosh sahifa
  await B.page.goto(`${BASE}/bookings/${bookingId}`);
  await B.page.getByRole("heading", { name: "Bron topilmadi" }).waitFor();
  ok("boshqa tashkilotchi begonaning broniga kira olmaydi (404)", true);
  const direct = await B.page.evaluate(async ([api, id]) => (await fetch(`${api}/api/bookings/${id}`, { credentials: "include" })).status, [API, bookingId]);
  ok("to'g'ridan-to'g'ri API ham 404", direct === 404, String(direct));
  const noCsrf = await B.page.evaluate(async (api) => (await fetch(`${api}/api/bookings`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" })).status, API);
  ok("CSRF sarlavhasiz o'zgartiruvchi so'rov 403", noCsrf === 403, String(noCsrf));
  const adminOnly = await B.page.evaluate(async (api) => (await fetch(`${api}/api/demo/reset`, { method: "POST", credentials: "include", headers: { "content-type": "application/json", "x-karvon-csrf": "1" } })).status, API);
  ok("tashkilotchi demo reset qila olmaydi (403)", adminOnly === 403, String(adminOnly));
  await B.ctx.close();

  // ---------- 8. chiqish ----------
  await page.getByRole("button", { name: "Chiqish" }).click();
  await page.waitForURL(/\/login/);
  await page.goto(`${BASE}/bookings/${bookingId}`);
  await page.waitForURL(/\/login\?next=/);
  ok("chiqishdan keyin himoyalangan sahifa yopiq", true);
  ok("chiqishdan keyin API 401", (await ctx.request.get(API + "/api/bookings")).status() === 401);

  // ---------- 9. administrator ----------
  const adminEmail = `e2e-admin+${TS}@test.uz`;
  execFileSync(REPO + "/backend/.venv/bin/python", ["-m", "app.cli", "create-admin", "--email", adminEmail, "--name", "E2E Admin"], { cwd: REPO + "/backend", env: { ...process.env, KARVON_ADMIN_PASSWORD: PASS } });
  await page.goto(BASE + "/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Parol").fill(PASS);
  await page.getByRole("button", { name: "Kirish" }).click();
  await page.getByText("Administrator", { exact: true }).waitFor();
  await page.getByRole("navigation", { name: "Asosiy" }).getByRole("link", { name: "Bronlar" }).click();
  await page.getByRole("heading", { name: "Barcha bronlar" }).waitFor();
  await page.getByLabel("Bronlar").waitFor();
  const adminCount = await page.getByLabel("Bronlar").locator("a").count();
  ok("administrator hamma bronni ko'radi (seed + E2E)", adminCount >= 2, String(adminCount));
  ok("administrator uchun 'Demo holatni tiklash' tugmasi bor", await page.getByRole("button", { name: "Demo holatni tiklash" }).isVisible());
  await page.getByLabel("Bronlar").locator("a").first().click();
  await page.getByText("Platforma komissiyasi (admin)").waitFor();
  ok("administrator platforma komissiyasini ko'radi", true);
  await page.screenshot({ path: `${SHOT}/e2e-6-admin.png`, fullPage: true });
  // tozalash: avval demo holat (E2E bronlari o'chadi, hisoblar va hamkor ulanishlari qoladi), keyin E2E hisoblari
  execFileSync(REPO + "/backend/.venv/bin/python", ["-c", "from app.seed import reset_data; reset_data()"], { cwd: REPO + "/backend" });
  execFileSync("podman", ["exec", "karvon-pg", "psql", "-U", "karvon", "-d", "karvon", "-c", `DELETE FROM users WHERE email LIKE 'e2e%+${TS}@test.uz'`], { stdio: "ignore" });
  ok("E2E foydalanuvchilari tozalandi", true);
} catch (e) {
  ok("E2E to'xtab qoldi", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
}

const expected = (s) => /401 \(Unauthorized\)|404 \(Not Found\)|403 \(Forbidden\)|422 \(Unprocessable Content\)/.test(s);   // testlar ataylab chaqirgan rad etishlar
const unexpected = consoleErrors.filter((s) => !expected(s));
ok("brauzer konsolida kutilmagan xato yo'q", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));
ok("so'rovlar tarmoq xatosisiz tugadi", failedRequests.filter((s) => !/ws:|wss:|ERR_ABORTED/.test(s)).length === 0, failedRequests.slice(0, 3).join(" | "));
const bad = results.filter((r) => !r.pass);
console.log(`\nNATIJA: ${results.length - bad.length}/${results.length} tekshiruv o'tdi`);
process.exit(bad.length ? 1 : 0);
