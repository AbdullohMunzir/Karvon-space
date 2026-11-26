import json

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..database import get_db
from ..schemas import RegionList

router = APIRouter(prefix="/api")

# Poligon koordinatalari shu viewBox da chizilgan (prototip data.js)
VIEW_BOX = "0 0 760 440"


@router.get("/regions", response_model=RegionList)
def list_regions(db: Session = Depends(get_db)):
    items = [dict(key=r.key, name=r.name, lat=r.lat, lon=r.lon, map_x=r.map_x, map_y=r.map_y, polygon_svg=r.polygon_svg,
                  label=json.loads(r.map_json or "{}")) for r in db.scalars(select(m.Region).order_by(m.Region.key))]
    return {"view_box": VIEW_BOX, "items": items}
