# KARVON Mini App (hamkorlar uchun)

Telegram ichida ochiladigan ilova: hamkor o'z buyurtmalarini ko'radi, **Tasdiqlash** yoki **Band** qiladi.
React 19 + Vite + TypeScript + Tailwind v4. Backend: `../backend` (`/api/partner/*`, WebSocket).

## Xususiyatlar
- Telegram `initData` bilan kirish (backend imzoni tekshiradi); hamkor faqat o'z qismini ko'radi
- Kutilmoqda / Hammasi, tasdiqlash va rad etish (tasdiq so'raladi, ikki marta bosishdan himoya)
- WebSocket orqali jonli yangilanish (uzilsa 3 soniyada qayta ulanadi)
- Bot xabaridagi "Ilovada ochish" tugmasi `?d=<dispatch>` bilan kerakli buyurtmani ajratib ochadi
- Telegram mavzusi (och/to'q) va brend rangi; 44px tugmalar; uz tilidagi xatolar

## Ishga tushirish
```
cd miniapp
npm install
cp .env.example .env.local      # VITE_API_URL, ixtiyoriy VITE_DEV_USER_ID
npm run dev                     # http://localhost:5173
npm test                        # 20 ta test
npm run build                   # dist/
```

## Brauzerda Telegram'siz sinash (faqat dev)
1. Backend `.env`: `MINIAPP_DEV_AUTH=true`
2. `miniapp/.env.local`: `VITE_DEV_USER_ID=<hamkorning chat_id si>` (botga ulangan hamkor)
3. `npm run dev`. Build'da bu kalit va sarlavha bundle'ga kirmaydi (tekshirilgan).

## Telegram ichida (HTTPS shart): eng oson yo'l
Repo ildizidan: `TUNNEL=1 ./scripts/dev-up.sh` (Mini App backend bilan bitta manzilda xizmat qilinadi, tunnel va `.env` avtomatik). Quyida qo'lda usul:

## Qo'lda sozlash (ikkita tunnel, dev server)
Telegram Mini App'ni faqat HTTPS manzilda ochadi. Sinash uchun ikkita tunnel kerak (frontend va backend), masalan:
```
cloudflared tunnel --url http://localhost:5173     # -> https://AAA.trycloudflare.com  (Mini App)
cloudflared tunnel --url http://localhost:8000     # -> https://BBB.trycloudflare.com  (API)
```
1. `miniapp/.env.local`: `VITE_API_URL=https://BBB.trycloudflare.com`, so'ng `npm run dev` ni qayta ishga tushiring
2. Backend `.env`:
   `MINIAPP_URL=https://AAA.trycloudflare.com`
   `FRONTEND_ORIGIN=http://localhost:5173,https://AAA.trycloudflare.com`
3. Backendni qayta ishga tushiring: botda "Ilovada ochish" tugmasi va chat menyusida KARVON tugmasi paydo bo'ladi
4. Doimiy variant: `npm run build` va `dist/` ni Vercel/Netlify'ga joylash, backendni ham HTTPS manzilga qo'yish

## Cheklovlar
- Hozircha faqat hamkor ko'rinishi (ro'yxat + qaror). Hamkorning bandlik kalendari va inventarini yuritish keyingi qadam
- Telegram ichida hali sinalmagan (HTTPS tunnel kerak): mantiq testlar va haqiqiy token bilan imzolangan so'rovlar orqali tekshirilgan
- shadcn/ui ishlatilmagan (3 ta oddiy komponent uchun ortiqcha); kerak bo'lganda qo'shiladi
