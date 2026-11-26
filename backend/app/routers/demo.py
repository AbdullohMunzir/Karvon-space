from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import events, models as m
from ..auth import require_admin, require_organizer_or_admin
from ..bot import linking
from ..bot.main import get_bot_username
from ..config import settings
from ..database import get_db
from ..errors import AppError
from ..schemas import DecisionResult, DemoDecisionRequest
from ..seed import reset_data
from ..services import dispatch_svc

router = APIRouter(prefix="/api/demo")


@router.get("/bot-state")
def demo_bot_state(
    db: Session = Depends(get_db),
    _user: m.User = Depends(require_organizer_or_admin),
):
    """Jonli Telegram Bot Demo bo'limi uchun hamkorlar holati va bot havolasi."""
    return {
        "open_linking": bool(settings.bot_open_linking),
        "bot_enabled": bool(settings.bot_enabled and settings.telegram_bot_token),
        "bot_username": get_bot_username(),
        "partners": linking.list_demo_partners(db),
    }


@router.post("/dispatches/{dispatch_id}/decide", response_model=DecisionResult)
def demo_decide_dispatch(
    dispatch_id: str,
    body: DemoDecisionRequest,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    """Demo rejimda hakamlar sayt ichidagi Telegram Bot oynasidan hamkor nomidan tasdiqlashi/rad etishi uchun."""
    if not settings.bot_open_linking:
        raise AppError(403, "DEMO_BOT_DISABLED", "Demo Telegram rejimi o‘chirilgan.")
    disp = db.get(m.BookingDispatch, dispatch_id)
    if disp is None:
        raise AppError(404, "DISPATCH_NOT_FOUND", "Buyurtma topilmadi.")
    booking = db.get(m.Booking, disp.booking_id)
    if booking is None:
        raise AppError(404, "BOOKING_NOT_FOUND", "Bron topilmadi.")
    if user.role != "admin" and booking.user_id not in (None, user.id):
        raise AppError(403, "FORBIDDEN", "Bu bron bo‘yicha ruxsatingiz yo‘q.")
    return dispatch_svc.apply_decision(
        db,
        dispatch_id,
        body.decision,
        actor_chat_id=None,
        authorized_bypass=True,
        actor_label=f"{disp.vendor_name} (Telegram Bot Demo)",
    )


@router.post("/reset")
def reset(_admin=Depends(require_admin)):
    """Demo oldidan bazani boshlang'ich holatga qaytaradi (hamkorlarning Telegram ulanishlari saqlanadi)."""
    if not settings.demo_reset_enabled:
        raise AppError(403, "DEMO_RESET_DISABLED", "Demo holatni tiklash o‘chirilgan.")
    reset_data()
    events.publish({"type": "demo_reset"})
    return {"status": "reset"}
