"""aiogram ulanishi (nozik qatlam). Mantiq: service.py. Token faqat .env dan; hech qachon loglanmaydi."""
import asyncio
import logging

from aiogram import Bot, Dispatcher, F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import CallbackQuery, MenuButtonWebApp, Message, WebAppInfo

from .. import events
from ..config import settings
from . import messages
from .service import BotService

log = logging.getLogger("karvon.bot")
NOT_PRIVATE = "Botdan faqat shaxsiy chatda foydalaning."
_bot_username: str | None = None


def get_bot_username() -> str | None:
    return _bot_username


async def _say(cb: CallbackQuery, text: str, markup=None) -> None:
    # cb.message 48 soatdan eski bo'lsa InaccessibleMessage bo'ladi (.answer yo'q): bot metodlari ikkalasida ishlaydi
    await cb.bot.send_message(chat_id=cb.message.chat.id, text=text, reply_markup=markup)


async def _set_markup(cb: CallbackQuery, markup=None) -> None:
    try:
        await cb.bot.edit_message_reply_markup(chat_id=cb.message.chat.id, message_id=cb.message.message_id, reply_markup=markup)
    except TelegramBadRequest:  # tugmalar allaqachon o'chirilgan (hodisa yo'li oldinroq bajargan)
        pass


def build_router(service: BotService) -> Router:
    r = Router()

    @r.message(CommandStart())
    async def start(message: Message, command: CommandObject):
        if message.chat.type != "private":
            return await message.answer(NOT_PRIVATE)
        if command.args:
            arg = command.args.strip()
            if settings.bot_open_linking and (arg == "demo" or arg.startswith("demo_")):
                bid = arg[5:].strip() if arg.startswith("demo_") and len(arg) > 5 else None
                reply, pending = await service.link_demo_all(message.chat.id, settings.bot_open_linking, booking_id=bid)
                await message.answer(reply)
                return await service.send_many(pending)
            reply, pending = await service.link_invite(message.chat.id, arg)
            await message.answer(reply, reply_markup=messages.open_app_keyboard() if reply.startswith("Ulandi") else None)
            return await service.send_many(pending)
        if settings.bot_open_linking:
            return await message.answer(
                "KARVON hamkor boti (3 hudud: Toshkent, Samarqand, Farg‘ona · har birida 1 tadan zal, mehmonxona, keytering va transport). Rolingizni tanlang:",
                reply_markup=messages.roles_keyboard(),
            )
        await message.answer("KARVON hamkor boti. Ulanish uchun administrator bergan havolani oching.")

    @r.message(Command("demo"))
    async def demo_cmd(message: Message):
        if message.chat.type != "private":
            return await message.answer(NOT_PRIVATE)
        reply, pending = await service.link_demo_all(message.chat.id, settings.bot_open_linking)
        await message.answer(reply)
        await service.send_many(pending)

    @r.callback_query(F.data.startswith("disp:"))
    async def decision(cb: CallbackQuery):
        _, action, dispatch_id = cb.data.split(":", 2)
        out = await service.decide(cb.from_user.id, action, dispatch_id)
        await cb.answer(out.alert, show_alert=bool(out.alert))
        if cb.message is not None:
            if out.remove_keyboard:
                await _set_markup(cb, None)  # ikki marta bosishdan himoya
            if out.reply:
                await _say(cb, out.reply)

    @r.callback_query(F.data.startswith("lk:"))
    async def link(cb: CallbackQuery):
        if not settings.bot_open_linking or cb.message is None or cb.message.chat.type != "private":
            return await cb.answer("Bu usul o‘chirilgan.", show_alert=True)
        parts = cb.data.split(":", 3)
        if parts[1] == "role":
            kind = parts[2]
            items = await service.entities(kind)
            await _say(cb, f"{messages.ROLES.get(kind, kind)}: tanlang", messages.entities_keyboard(kind, items, 0))
        elif parts[1] == "pg":
            items = await service.entities(parts[2])
            await _set_markup(cb, messages.entities_keyboard(parts[2], items, int(parts[3])))
        elif parts[1] == "set":
            kind, entity_id = parts[2], parts[3]
            reply, pending = await service.link_open(cb.message.chat.id, kind, entity_id, settings.bot_open_linking)
            await _say(cb, reply)
            await service.send_many(pending)
        elif parts[1] == "demo_all":
            reply, pending = await service.link_demo_all(cb.message.chat.id, settings.bot_open_linking)
            await _say(cb, reply)
            await service.send_many(pending)
        await cb.answer()

    return r


async def configure_menu(bot) -> bool:
    """Chat menyusidagi tugmani Mini App'ga ulaydi (MINIAPP_URL https bo'lsa). Xato jarayonni to'xtatmaydi."""
    url = messages.app_url()
    if url is None:
        return False
    try:
        await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="KARVON", web_app=WebAppInfo(url=url)))
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("menyu tugmasi o‘rnatilmadi: %s", type(e).__name__)
        return False


async def start_bot():
    """Token bo'lsa polling'ni FastAPI jarayoni ichida ishga tushiradi. (task, to'xtatish funksiyasi) yoki None."""
    if not (settings.bot_enabled and settings.telegram_bot_token):
        if settings.bot_enabled:
            log.warning("BOT_ENABLED=true, lekin TELEGRAM_BOT_TOKEN bo‘sh: bot ishga tushmadi")
        return None
    bot = Bot(token=settings.telegram_bot_token)
    global _bot_username
    try:
        me = await bot.get_me()
        _bot_username = me.username
    except Exception as e:  # noqa: BLE001
        log.warning("bot username olinmadi: %s", type(e).__name__)
    await configure_menu(bot)
    service = BotService(bot, loop=asyncio.get_running_loop())
    events.subscribe(service.on_event)
    dp = Dispatcher()
    dp.include_router(build_router(service))
    task = asyncio.create_task(dp.start_polling(bot, handle_signals=False))
    task.add_done_callback(lambda t: t.cancelled() or t.exception() and log.error("bot polling to‘xtadi: %s", type(t.exception()).__name__))

    async def stop():
        events.unsubscribe(service.on_event)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await bot.session.close()

    return stop
