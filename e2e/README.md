# E2E (haqiqiy brauzer)

To'liq jarayon: kirmagan foydalanuvchi -> ro'yxatdan o'tish -> katalog/maydon -> sana, xona, stend -> backend smetasi -> bron ->
hamkor tasdig'i (Telegram imzosi bilan) -> sahifa F5 siz yangilanadi -> avtorizatsiya (begona bron 404, CSRF 403, admin-only 403) ->
chiqish -> administrator ko'rinishi. Brauzer konsoli va tarmoq xatolari ham tekshiriladi.

```
cd e2e && npm install
CHROME=/yo'l/chrome  npm test        # Chromium/Chrome ijro fayli (masalan ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome)
```
Oldindan: `./scripts/dev-up.sh` (backend + tashkilotchi ilovasi ishlab turishi, `.env` da bot tokeni), demo hamkorlar bitta Telegram ID ga
(`900001`) ulangan bo'lishi kerak. Skript oxirida E2E bronlarini (demo reset) va o'z foydalanuvchilarini tozalaydi.
Diqqat: `reset` BARCHA bronlarni o'chiradi: faqat demo bazada yuriting.
