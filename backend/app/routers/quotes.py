from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import require_organizer_or_admin
from ..database import get_db
from ..schemas import (
    EventExtrasQuoteRequest,
    EventExtrasQuoteResponse,
    ExpoRequest,
    ExpoResponse,
    RoomBlockRequest,
    RoomBlockResponse,
)
from ..services import event_extras_calc, expo_calc, room_block

router = APIRouter(prefix="/api/quote", dependencies=[Depends(require_organizer_or_admin)])


@router.post("/room-block", response_model=RoomBlockResponse)
def quote_room_block(body: RoomBlockRequest, db: Session = Depends(get_db)):
    return room_block.compute(
        db, body.venue_id, body.required_rooms, body.nights, body.start_day, body.start_date
    )


@router.post("/expo", response_model=ExpoResponse)
def quote_expo(body: ExpoRequest, db: Session = Depends(get_db)):
    return expo_calc.quote(db, body.venue_id, body.std_booths_3x3, body.vip_booths_6x3, body.setup_days)


@router.post("/extras", response_model=EventExtrasQuoteResponse)
def quote_event_extras(body: EventExtrasQuoteRequest, db: Session = Depends(get_db)):
    return event_extras_calc.quote(
        db,
        venue_id=body.venue_id,
        duration_days=body.duration_days,
        expo_booths_count=body.expo_booths_count,
        volunteers_count=body.volunteers_count,
        banner_count=body.banner_count,
        rollup_count=body.rollup_count,
        x_stand_count=body.x_stand_count,
        delegate_pack_count=body.delegate_pack_count,
    )
