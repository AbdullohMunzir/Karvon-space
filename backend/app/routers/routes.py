from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import current_user
from ..database import get_db
from ..schemas import RouteRequest, RouteResponse
from ..services import route_opt

router = APIRouter(prefix="/api/routes", dependencies=[Depends(current_user)])


@router.post("/optimize", response_model=RouteResponse)
def optimize_route(body: RouteRequest, db: Session = Depends(get_db)):
    return route_opt.optimize(db, body)
