"""Audit tarixi (booking_events) va foydalanuvchi bildirishnomalari (notifications)."""
from datetime import datetime, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import models as m


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def log_booking_event(
    db: Session,
    booking_id: str,
    *,
    actor_type: str,
    actor_label: str,
    event_type: str,
    title: str,
    detail: str = "",
    tone: str = "neutral",
) -> m.BookingEvent:
    ev = m.BookingEvent(
        booking_id=booking_id,
        actor_type=actor_type,
        actor_label=actor_label[:140],
        event_type=event_type[:48],
        title=title[:220],
        detail=detail,
        tone=tone,
        created_at=utc_now(),
    )
    db.add(ev)
    return ev


def notify_user(
    db: Session,
    user_id: int | None,
    *,
    title: str,
    body: str = "",
    tone: str = "neutral",
    booking_id: str | None = None,
) -> m.Notification | None:
    if user_id is None:
        return None
    n = m.Notification(
        user_id=user_id,
        booking_id=booking_id,
        title=title[:200],
        body=body,
        tone=tone,
        is_read=0,
        created_at=utc_now(),
    )
    db.add(n)
    return n


def list_booking_timeline(db: Session, booking_id: str) -> list[dict]:
    rows = db.scalars(
        select(m.BookingEvent)
        .where(m.BookingEvent.booking_id == booking_id)
        .order_by(m.BookingEvent.id.desc())
    )
    return [
        {
            "id": r.id,
            "booking_id": r.booking_id,
            "actor_type": r.actor_type,
            "actor_label": r.actor_label,
            "event_type": r.event_type,
            "title": r.title,
            "detail": r.detail,
            "tone": r.tone,
            "created_at": r.created_at,
        }
        for r in rows
    ]


def list_user_notifications(db: Session, user_id: int, limit: int = 30) -> dict:
    rows = list(
        db.scalars(
            select(m.Notification)
            .where(m.Notification.user_id == user_id)
            .order_by(m.Notification.id.desc())
            .limit(limit)
        )
    )
    unread = sum(1 for r in rows if not r.is_read)
    return {
        "unread_count": unread,
        "items": [
            {
                "id": r.id,
                "booking_id": r.booking_id,
                "title": r.title,
                "body": r.body,
                "tone": r.tone,
                "is_read": bool(r.is_read),
                "created_at": r.created_at,
            }
            for r in rows
        ],
    }


def mark_all_read(db: Session, user_id: int) -> int:
    res = db.execute(
        update(m.Notification)
        .where(m.Notification.user_id == user_id, m.Notification.is_read == 0)
        .values(is_read=1)
    )
    db.commit()
    return int(res.rowcount or 0)
