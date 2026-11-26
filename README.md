# Karvon Space

**Karvon Space** — O'zbekistondagi tadbirlarni to'liq raqamli boshqarish platformasi.

Tashkilotchilar zal, mehmonxona, keytering va transport xizmatlarini bir joyda izlaydi, smeta tuzadi va bronlaydi. Hamkorlar (zal, hotel, katering, transport) buyurtmalarni Telegram orqali tasdiqlaydi yoki rad etadi — zaxira hamkor avtomatik ishga tushadi.

## Nima qila oladi

- Konferens-zal, hotel, katering, transport — yagona bron
- Smeta va shartnoma avtomatik generatsiya
- Telegram bot orqali hamkor tasdiq/rad (zaxira tizim bilan)
- Real vaqtda WebSocket yangilanishlar
- 3 ta asosiy hub: Toshkent · Samarqand · Farg'ona

## Texnologiyalar

**Frontend:** React · Vite · TypeScript · Tailwind · shadcn/ui  
**Backend:** FastAPI · PostgreSQL · SQLAlchemy · Redis · WebSocket  
**Bot:** aiogram (Telegram)  
**DevOps:** Docker · Alembic · OCI

## Ishga tushirish

```bash
cd backend
cp .env.example .env        # AUTH_SECRET, DATABASE_URL to'ldiring
python -m app.migrate       # migratsiyalar
python -m app.seed          # demo ma'lumot
uvicorn app.main:app --reload

cd ../frontend
npm install && npm run dev
```

## Rollar

| Rol | Kirish | Vakolat |
|---|---|---|
| Tashkilotchi | Email + parol | Katalog, smeta, bron yaratish |
| Admin | CLI | Barcha bronlar, platform boshqaruvi |
| Hamkor | Telegram bot | Faqat o'z buyurtmalari: tasdiq / rad |

---

> Prototip rejimi. Haqiqiy to'lov va routing API ulanmagan.
