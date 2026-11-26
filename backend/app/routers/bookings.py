from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import require_organizer_or_admin
from ..database import get_db
from ..schemas import (
    BookingCancelRequest,
    BookingCreate,
    BookingCreated,
    BookingDraft,
    BookingListResponse,
    BookingOut,
    BookingPreview,
    BookingTimelineResponse,
    RouteBookingCreate,
)
from ..services import audit_svc, booking_svc

router = APIRouter(prefix="/api")


@router.post("/bookings", response_model=BookingCreated, status_code=201)
def create_booking(
    body: BookingCreate,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return booking_svc.create_booking(db, body, user)


@router.post("/bookings/route", response_model=BookingCreated, status_code=201)
def create_route_booking(
    body: RouteBookingCreate,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    """Ko'p shaharlik korporativ marshrutni BITTA atomik tranzaksiyada bron qiladi."""
    return booking_svc.create_route_booking(db, body, user)


@router.post("/bookings/preview", response_model=BookingPreview)
def preview_booking(
    body: BookingDraft,
    db: Session = Depends(get_db),
    _user: m.User = Depends(require_organizer_or_admin),
):
    """Bron yaratmasdan to'liq smeta (narx faqat serverda hisoblanadi)."""
    return booking_svc.preview(db, body)


@router.get("/bookings", response_model=BookingListResponse)
def list_bookings(db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return {"items": booking_svc.list_bookings(db, user)}


@router.get("/bookings/{booking_id}", response_model=BookingOut)
def get_booking(booking_id: str, db: Session = Depends(get_db), user: m.User = Depends(require_organizer_or_admin)):
    return booking_svc.get_booking(db, booking_id, user)


@router.post("/bookings/{booking_id}/cancel", response_model=BookingOut)
def cancel_booking(
    booking_id: str,
    body: BookingCancelRequest,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return booking_svc.cancel_booking(db, booking_id, user, body.reason)


@router.get("/bookings/{booking_id}/timeline", response_model=BookingTimelineResponse)
def booking_timeline(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    booking_svc.get_booking(db, booking_id, user)  # egalik tekshiruvi (404 begonaga)
    return {"items": audit_svc.list_booking_timeline(db, booking_id)}
