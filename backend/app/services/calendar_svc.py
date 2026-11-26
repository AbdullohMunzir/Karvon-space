"""Real kalendar sanasi dvigateli (istalgan oy/yil + eski start_day bilan 100% mos).

Asosiy vazifalar:
- Real ISO sanalar (`YYYY-MM-DD`) yoki eski `start_day` (demo_year/demo_month) ni yagona sana ro'yxatiga o'tkazish.
- Kerakli sanalar uchun `venue_calendar` va `hotel_inventory` qatorlarini PostgreSQL va SQLite da xavfsiz
  avtomatik yaratish (`ON CONFLICT DO NOTHING` / duplicate-safe).
- Maydon egasi / administrator uchun qo'lda sana band qilish yoki bo'shatish (faol bron kunini buzmasdan).
"""
from calendar import monthrange
from datetime import date, timedelta

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .. import events, models as m
from ..config import settings
from ..errors import AppError

MONTHS_UZ = {
    1: "yanvar", 2: "fevral", 3: "mart", 4: "aprel", 5: "may", 6: "iyun",
    7: "iyul", 8: "avgust", 9: "sentabr", 10: "oktabr", 11: "noyabr", 12: "dekabr",
}


def parse_iso_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise AppError(422, "INVALID_DATE", "Sana formati noto‘g‘ri. YYYY-MM-DD ko‘rinishida yuboring.") from None


def resolve_start_date(start_date: str | None, start_day: int | None) -> date:
    """Real ISO `start_date` ustuvor; berilmasa eski `start_day` demo oyiga moslanadi."""
    if start_date:
        return parse_iso_date(start_date)
    if start_day is not None:
        max_day = monthrange(settings.demo_year, settings.demo_month)[1]
        if not (1 <= start_day <= max_day):
            raise AppError(422, "VALIDATION_ERROR", "Tanlangan kun oy chegarasidan tashqarida.")
        return date(settings.demo_year, settings.demo_month, start_day)
    raise AppError(422, "VALIDATION_ERROR", "Boshlanish sanasi (`start_date` yoki `start_day`) ko‘rsatilishi shart.")


def build_date_spans(start: date, duration_days: int, setup_days: int = 0) -> tuple[list[str], list[str]]:
    """Qaytaradi: (all_locked_dates [montaj + tadbir], event_night_dates [faqat tadbir tunlari])."""
    if duration_days < 1 or duration_days > 30:
        raise AppError(422, "VALIDATION_ERROR", "Davomiylik 1 dan 30 kungacha bo‘lishi kerak.")
    if setup_days < 0 or setup_days > 5:
        raise AppError(422, "VALIDATION_ERROR", "Montaj kunlari 0 dan 5 kungacha bo‘lishi kerak.")
    first = start - timedelta(days=setup_days)
    all_dates = [(first + timedelta(days=i)).isoformat() for i in range(setup_days + duration_days)]
    event_dates = [(start + timedelta(days=i)).isoformat() for i in range(duration_days)]
    return all_dates, event_dates


def format_single_date_uz(value: str | date) -> str:
    d = parse_iso_date(value) if isinstance(value, str) else value
    return f"{d.day}-{MONTHS_UZ[d.month]}"


def format_date_range_uz(start: date, duration_days: int) -> str:
    end = start + timedelta(days=duration_days - 1)
    if duration_days == 1:
        return f"{start.day}-{MONTHS_UZ[start.month]}"
    if start.month == end.month and start.year == end.year:
        return f"{start.day}–{end.day}-{MONTHS_UZ[start.month]}"
    return f"{start.day}-{MONTHS_UZ[start.month]} – {end.day}-{MONTHS_UZ[end.month]}"


def _insert_ignore(db: Session, model, rows: list[dict], conflict_cols: tuple[str, ...]) -> None:
    if not rows:
        return
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect == "postgresql":
        stmt = pg_insert(model).values(rows).on_conflict_do_nothing(index_elements=list(conflict_cols))
        db.execute(stmt)
    elif dialect == "sqlite":
        stmt = sqlite_insert(model).values(rows).on_conflict_do_nothing(index_elements=list(conflict_cols))
        db.execute(stmt)
    else:
        for row in rows:
            exists = db.scalar(
                select(model).where(*(getattr(model, c) == row[c] for c in conflict_cols))
            )
            if exists is None:
                db.add(model(**row))
        db.flush()


def ensure_venue_dates(db: Session, venue_id: str, dates: list[str]) -> None:
    """Berilgan sanalar uchun `venue_calendar` yozuvlari yo'q bo'lsa, atomik ravishda `free` qilib ochadi."""
    rows = [{"venue_id": venue_id, "event_date": d, "status": "free", "booking_id": None} for d in dict.fromkeys(dates)]
    _insert_ignore(db, m.VenueCalendar, rows, ("venue_id", "event_date"))


def ensure_hotel_dates(db: Session, hotel_ids: list[str], dates: list[str]) -> None:
    """Berilgan mehmonxona va sanalar uchun `hotel_inventory` yozuvlari yo'q bo'lsa, 0 bilan ochadi."""
    unique_dates = list(dict.fromkeys(dates))
    rows = [
        {"hotel_id": hid, "event_date": d, "rooms_held": 0}
        for hid in dict.fromkeys(hotel_ids)
        for d in unique_dates
    ]
    _insert_ignore(db, m.HotelInventory, rows, ("hotel_id", "event_date"))


def month_dates(year: int, month: int) -> list[str]:
    if not (2025 <= year <= 2035) or not (1 <= month <= 12):
        raise AppError(422, "INVALID_DATE", "Oy yoki yil noto‘g‘ri ko‘rsatildi.")
    days = monthrange(year, month)[1]
    return [f"{year:04d}-{month:02d}-{d:02d}" for d in range(1, days + 1)]


def parse_year_month(month_str: str | None) -> tuple[int, int]:
    if not month_str:
        return settings.demo_year, settings.demo_month
    parts = month_str.split("-")
    if len(parts) != 2 or not (parts[0].isdigit() and parts[1].isdigit()):
        raise AppError(422, "INVALID_DATE", "Oy formati YYYY-MM bo‘lishi kerak (masalan, 2026-12).")
    return int(parts[0]), int(parts[1])


def get_venue_month_calendar(db: Session, venue_id: str, year: int, month: int) -> dict:
    venue = db.get(m.Venue, venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    dates = month_dates(year, month)
    ensure_venue_dates(db, venue_id, dates)
    db.flush()
    rows = list(
        db.scalars(
            select(m.VenueCalendar)
            .where(m.VenueCalendar.venue_id == venue_id, m.VenueCalendar.event_date.in_(dates))
            .order_by(m.VenueCalendar.event_date)
        )
    )
    items = [
        {
            "date": r.event_date,
            "day": int(r.event_date[-2:]),
            "status": r.status,
            "booking_id": r.booking_id,
            "manual_block": r.status == "booked" and r.booking_id is None,
        }
        for r in rows
    ]
    return {
        "venue_id": venue.id,
        "venue_name": venue.name,
        "month": f"{year:04d}-{month:02d}",
        "price_per_day": venue.price_per_day,
        "days": items,
    }


def set_venue_date_status(db: Session, venue_id: str, event_date: str, target_status: str) -> dict:
    """Maydon egasi yoki admin oflayn sanalarni band qiladi (`booked`) yoki bo'shatadi (`free`).
    Faol bron bog'langan kunlarni qo'lda o'zgartirish taqiqlanadi (409 Conflict)."""
    if target_status not in ("free", "booked"):
        raise AppError(422, "VALIDATION_ERROR", "Holat faqat 'free' yoki 'booked' bo‘lishi mumkin.")
    parsed = parse_iso_date(event_date)
    iso = parsed.isoformat()
    venue = db.get(m.Venue, venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")

    ensure_venue_dates(db, venue_id, [iso])
    row = db.scalar(
        select(m.VenueCalendar).where(
            m.VenueCalendar.venue_id == venue_id, m.VenueCalendar.event_date == iso
        )
    )
    if row is None:
        raise AppError(500, "CALENDAR_ERROR", "Kalendar yozuvi topilmadi.")
    if row.booking_id is not None or row.status == "pending":
        raise AppError(
            409,
            "DATE_LINKED_TO_BOOKING",
            f"{iso} sanasida faol korporativ bron (#{row.booking_id or 'pending'}) bor — avval bron bo‘yicha qaror bering.",
        )

    db.execute(
        update(m.VenueCalendar)
        .where(m.VenueCalendar.id == row.id, m.VenueCalendar.booking_id.is_(None))
        .values(status=target_status)
    )
    db.commit()
    events.publish(
        {
            "type": "calendar_updated",
            "venue_id": venue_id,
            "days": [parsed.day],
            "status": target_status,
        }
    )
    return {
        "venue_id": venue_id,
        "date": iso,
        "day": parsed.day,
        "status": target_status,
        "manual_block": target_status == "booked",
    }
