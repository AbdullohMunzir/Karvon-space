from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..database import get_db
from ..schemas import DecisionRequest, DecisionResult
from ..services import dispatch_svc

router = APIRouter(prefix="/api")


@router.patch("/dispatches/{dispatch_id}", response_model=DecisionResult)
def decide(dispatch_id: str, body: DecisionRequest, db: Session = Depends(get_db), _admin=Depends(require_admin)):
    """Administrator uchun qo'lda qaror (sinov/tuzatish). Hamkorlar: Telegram bot yoki /api/partner/dispatches/{id}."""
    return dispatch_svc.apply_decision(db, dispatch_id, body.decision, body.actor_chat_id)
