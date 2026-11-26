"""Hamkorga yuboriladigan xabarlar. MAXFIYLIK: xabarda faqat shu hamkorning qismi va summasi bor.
Boshqa hamkorlar narxi, mijozning umumiy summasi, komissiya, mijoz STIR/nomi hech qachon chiqmaydi.
Oddiy matn (parse_mode yo'q): nomlardagi maxsus belgilar xabarni buzmaydi."""
import logging
from urllib.parse import urlencode, urlsplit, urlunsplit, parse_qsl

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from ..config import settings

log = logging.getLogger("karvon.bot")


def app_url(dispatch_id: str | None = None) -> str | None:
    """Mini App manzili. Telegram faqat HTTPS qabul qiladi: boshqa bo'lsa tugma chiqarilmaydi."""
    url = settings.miniapp_url.strip()
    if not url:
        return None
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.netloc:
        log.warning("MINIAPP_URL https:// bilan boshlanishi shart: Mini App tugmasi o‘chirildi")
        return None
    if dispatch_id:
        q = parse_qsl(parts.query) + [("d", dispatch_id)]
        parts = parts._replace(query=urlencode(q))
    return urlunsplit(parts)


def contract_url(booking_id: str) -> str | None:
    """Shartnoma (HTML) HTTPS manzili. FRONTEND_ORIGIN HTTPS bo'lsa Telegram tugmasi uchun qaytaradi."""
    for origin in settings.frontend_origins:
        base = origin.strip().rstrip("/")
        if base.startswith("https://"):
            return f"{base}/api/bookings/{booking_id}/contract.html"
    return None


def contract_ready_text(booking_id: str, venue_name: str, url: str | None) -> str:
    msg = (
        f"Bron #{booking_id} BARCHA hamkorlar tomonidan tasdiqlandi!\n"
        f"Maydon: {venue_name}\n"
        f"Didox / E-IMZO loyiha shartnomasi tayyor."
    )
    if url:
        msg += f"\nShartnoma: {url}"
    return msg


def contract_keyboard(url: str | None) -> InlineKeyboardMarkup | None:
    if not url:
        return None
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="Shartnomani ochish", url=url)]])


def open_app_keyboard(dispatch_id: str | None = None) -> InlineKeyboardMarkup | None:
    url = app_url(dispatch_id)
    if url is None:
        return None
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="Ilovada ochish", web_app=WebAppInfo(url=url))]])


def fmt_money(n: int) -> str:
    return f"{n:,}".replace(",", " ") + " so‘m"


def dispatch_text(booking_id: str, venue_name: str, vendor_name: str, summary: str, amount: int, is_backup: bool) -> str:
    head = f"Zaxira hamkor sifatida so‘rov #{booking_id}" if is_backup else f"Yangi bron so‘rovi #{booking_id}"
    return (f"{head}\n"
            f"Maydon: {venue_name}\n"
            f"Hamkor: {vendor_name}\n"
            f"Tafsilot: {summary}\n"
            f"Summa: {fmt_money(amount)}")


def decision_keyboard(dispatch_id: str) -> InlineKeyboardMarkup:
    rows = [[
        InlineKeyboardButton(text="Tasdiqlash", callback_data=f"disp:approve:{dispatch_id}"),
        InlineKeyboardButton(text="Band (Rad etish)", callback_data=f"disp:reject:{dispatch_id}"),
    ]]
    app = open_app_keyboard(dispatch_id)
    if app is not None:
        rows.append(app.inline_keyboard[0])  # Mini App: tafsilot va barcha buyurtmalar
    return InlineKeyboardMarkup(inline_keyboard=rows)


def cancelled_text(booking_id: str) -> str:
    return f"Bron #{booking_id} bekor qilindi. Bu buyurtma bo‘yicha ish kerak emas."


ROLES = {
    "venue": "Zal menejeri",
    "hotel": "Mehmonxona menejeri",
    "catering": "Keytering kompaniyasi",
    "transport": "Transport kompaniyasi",
    "service": "Volontyorlar va poligrafiya",
}
PAGE = 8


def roles_keyboard() -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=t, callback_data=f"lk:role:{k}")] for k, t in ROLES.items()]
    rows.append([InlineKeyboardButton(text="Demo: Barcha hamkorlarni ulash (1-klik)", callback_data="lk:demo_all")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def entities_keyboard(kind: str, items: list[tuple[str, str]], page: int) -> InlineKeyboardMarkup:
    chunk = items[page * PAGE:(page + 1) * PAGE]
    rows = [[InlineKeyboardButton(text=label[:60], callback_data=f"lk:set:{kind}:{eid}")] for eid, label in chunk]
    nav = []
    if page > 0:
        nav.append(InlineKeyboardButton(text="Oldingi", callback_data=f"lk:pg:{kind}:{page - 1}"))
    if (page + 1) * PAGE < len(items):
        nav.append(InlineKeyboardButton(text="Keyingi", callback_data=f"lk:pg:{kind}:{page + 1}"))
    return InlineKeyboardMarkup(inline_keyboard=rows + ([nav] if nav else []))
