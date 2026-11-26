# KARVON tashkilotchi ilovasi

Event agentlik / tashkilotchi uchun veb-ilova (desktop-first, responsive). React 19 + Vite + TypeScript + Tailwind v4.
Backend: `../backend`. Dizayn: prototip (`../index.html`, `../styles.css`) rang va shriftlari (Montserrat, IBM Plex; npm orqali lokal).

## Hozirgi holat
| Ekran | Holat |
|---|---|
| Katalog + interaktiv xarita (14 hudud, "O'zbekiston / Toshkent & Vodiy"), filtrlar (qidiruv, viloyat, sana, format, sig'im; URL bilan sinxron) | tayyor |
| Maydon sahifasi: pasport, jonli kalendar (1-3 kun, montaj kunlari), Split Room Block, Ekspo konfigurator, xizmatlar | tayyor |
| Kirish / ro'yxatdan o'tish, himoyalangan sahifalar, chiqish | tayyor |
| Yagona smeta (backend preview) + bron yuborish (STIR tekshiruvi) | tayyor |
| Bronlar ro'yxati va bron holati (hamkorlar javobi jonli, WebSocket) | tayyor |
| Administrator: barcha bronlar, komissiya, demo reset | tayyor |
| Shartnoma PDF | keyingi qadam |
| AI Brief + korporativ marshrut | keyingi qadam |

Narx va mavjudlik FAQAT backenddan: ilova hech narsa hisoblamaydi, faqat so'rov yuboradi va natijani ko'rsatadi.
Tanlovlar (sana, xona, stend, xizmatlar) `sessionStorage` dagi qoralamada saqlanadi, keyingi bosqichlar shundan foydalanadi.

## Ishga tushirish
```
cd frontend
npm install
cp .env.example .env.local     # VITE_API_URL=http://localhost:8000
npm run dev                    # http://localhost:5173  (backend CORS ruxsat etgan manzil; band bo'lsa to'xtaydi)
npm test                       # 57 ta test
npm run build
```
Backend ishlab turishi kerak (`../scripts/dev-up.sh`). Kirish talab qilinadi (backend `AUTH_SECRET`). Internetga ochish uchun HTTPS va `AUTH_COOKIE_SECURE=true` kerak; hozir ilova `localhost` da ishlaydi, tunnel orqali tashkilotchi yo'llari yopiq.

## Cheklovlar
- Xarita SVG (prototip poligonlari): MapLibre/tile ulanmagan
- Hozircha faqat dekabr 2026 (demo oyi)
- Maydonlar `data_source=demo`: tasdiqlangan hamkor emas (kartada belgilangan)
