"""Didox / E-IMZO hujjatlar arxivi va A4 chop etiladigan B2B shartnoma endpointlari."""
from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import require_organizer_or_admin
from ..database import get_db
from ..schemas import DocumentList
from ..services import contract_svc

router = APIRouter(prefix="/api")


@router.get("/documents", response_model=DocumentList)
def list_documents(db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return contract_svc.list_documents(db, user)


@router.get("/bookings/{booking_id}/contract")
def get_contract_json(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return contract_svc.build_contract_data(db, booking_id, user)


@router.get("/bookings/{booking_id}/contract.html", response_class=HTMLResponse)
def get_contract_html(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    data = contract_svc.build_contract_data(db, booking_id, user)
    return HTMLResponse(content=contract_svc.render_contract_html(data))
