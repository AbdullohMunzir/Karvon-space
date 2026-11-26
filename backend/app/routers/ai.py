import asyncio

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from .. import models as m
from ..ai import brief_parser
from ..ai.ratelimit import RateLimiter
from ..auth import current_user
from ..config import settings
from ..database import SessionLocal
from ..errors import AppError
from ..schemas import BriefRequest, ParsedBrief

router = APIRouter(prefix="/api/ai")
limiter = RateLimiter(lambda: settings.ai_rate_limit_per_minute)


def _refs() -> tuple[set[str], set[str]]:
    with SessionLocal() as db:
        return set(db.scalars(select(m.Region.key))), set(db.scalars(select(m.Venue.id)))


@router.post("/parse-brief", response_model=ParsedBrief)
async def parse_brief(body: BriefRequest, request: Request, user: m.User = Depends(current_user)):
    if not limiter.allow(f"user:{user.id}"):
        raise AppError(429, "RATE_LIMITED", "So‘rovlar juda ko‘p. Bir daqiqadan keyin qayta urinib ko‘ring.")
    text = body.text.strip()
    if not text:
        raise AppError(422, "VALIDATION_ERROR", "Tadbir matnini yozing.")
    regions, venues = await asyncio.to_thread(_refs)
    return await brief_parser.parse_brief(text, regions, venues)
