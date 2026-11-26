"""Hamkor qarori (00-hujjat 10.5; 01-hujjat 4.7). Telegram bot, Mini App va Veb-hamkor shu funksiyani chaqiradi.

Qoidalar:
- approved: barcha faol (reassigned bo'lmagan) dispatch approved -> bron `approved`, kalendar `booked`;
  kamida bittasi approved -> `partial`; aks holda `pending`.
- rejected (ko'p bosqichli zaxira zanjiri — barcha 7 rol uchun):
  1) Zal (venue) -> ayni viloyatdagi bo'sh zaxira zalga kalendar atomik ko'chiriladi.
  2) Mehmonxona (hotel) -> ayni viloyatdagi bo'sh xonali eng yaqin zaxira `PartnerHotel` ga atomik ko'chiriladi.
  3) Addon (catering / transport / expo_av) -> ayni viloyatdagi keyingi ishlatilmagan zaxira hamkorga o'tadi.
  4) Servis (volunteers / polygraphy) -> keyingi ishlatilmagan zaxira `ServicePartner` ga o'tadi.
  5) Faqat o'sha rol bo'yicha boshqa bo'sh zaxira qolmagandagina bron `rejected`, BARCHA sanalar va xonalar bo'shatiladi.
- Har bir qarorda `booking_events` audit tarixi va `notifications` yoziladi.
"""
import json
import re
import threading

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .. import events, models as m
from ..config import settings
from ..errors import AppError
from . import audit_svc, calendar_svc, finance_svc
from .booking_svc import booking_out, dispatch_key, release_booking_resources

# SQLite row-level `SELECT ... FOR UPDATE` ni qo'llab-quvvatlamagani uchun parallel threadlarda
# snapshot poygasini oldini oladi (PostgreSQL da DB o'zi qulflaydi).
_sqlite_decision_lock = threading.RLock()


def _booking_status(dispatches: list[m.BookingDispatch]) -> str:
    active = [d for d in dispatches if d.status != "reassigned"]
    approved = [d for d in active if d.status == "approved"]
    if active and len(approved) == len(active):
        return "approved"
    return "partial" if approved else "pending"


def _build_backup_dispatch(
    db: Session,
    booking: m.Booking,
    disp: m.BookingDispatch,
    dispatches: list[m.BookingDispatch],
    *,
    target_venue_id: str,
    vendor_name: str,
    summary_suffix: str,
    amount: int,
    telegram_chat_id: int | None,
    source_addon_id: str | None = None,
    source_hotel_id: str | None = None,
    fixed_price: int = 0,
) -> m.BookingDispatch:
    """Rad etilgan asosiy hamkor o'rniga yangi zaxira dispatch yozuvini yaratadi."""
    nxt = max(dispatch_key(d) for d in dispatches) + 1
    base_summary = re.sub(r"\s*\(Zaxira[^)]*\)\s*$", "", disp.payload_summary).strip()
    new_disp = m.BookingDispatch(
        id=f"DSP-{booking.id.rsplit('-', 1)[1]}-{nxt}",
        booking_id=booking.id,
        venue_id=target_venue_id,
        vendor_type=disp.vendor_type,
        vendor_name=vendor_name,
        payload_summary=f"{base_summary} ({summary_suffix})",
        amount=amount,
        telegram_chat_id=telegram_chat_id,
        status="pending",
        source_addon_id=source_addon_id,
        source_hotel_id=source_hotel_id,
        is_backup=1,
        fixed_price=fixed_price,
    )
    db.add(new_disp)
    return new_disp


def _try_venue_backup(
    db: Session,
    booking: m.Booking,
    disp: m.BookingDispatch,
    dispatches: list[m.BookingDispatch],
) -> tuple[m.BookingDispatch | None, list[dict]]:
    """Rad etgan zal o'rniga ayni viloyatdagi bo'sh zaxira zalga kalendarni atomik ko'chiradi."""
    old_venue_id = disp.venue_id or booking.venue_id
    if not old_venue_id:
        return None, []
    old_venue = db.get(m.Venue, old_venue_id)
    if old_venue is None:
        return None, []

    cal_rows = list(
        db.scalars(
            select(m.VenueCalendar).where(
                m.VenueCalendar.booking_id == booking.id,
                m.VenueCalendar.venue_id == old_venue_id,
            )
        )
    )
    if cal_rows:
        dates = sorted({c.event_date for c in cal_rows})
    elif booking.date_start:
        dates, _ = calendar_svc.build_date_spans(
            calendar_svc.parse_iso_date(booking.date_start), booking.duration_days, booking.setup_days
        )
    else:
        return None, []

    used_venues = {d.venue_id for d in dispatches if d.vendor_type == "venue" and d.venue_id}
    all_cands = list(
        db.scalars(
            select(m.Venue)
            .where(m.Venue.region_key == old_venue.region_key, m.Venue.id.not_in(used_venues))
            .order_by(m.Venue.capacity.desc(), m.Venue.id)
        )
    )
    if not all_cands:
        return None, []

    delegates = booking.delegates or 0
    candidates = [c for c in all_cands if c.capacity >= delegates] + [c for c in all_cands if c.capacity < delegates]

    chosen: m.Venue | None = None
    for cand in candidates:
        calendar_svc.ensure_venue_dates(db, cand.id, dates)
        res = db.execute(
            update(m.VenueCalendar)
            .where(
                m.VenueCalendar.venue_id == cand.id,
                m.VenueCalendar.event_date.in_(dates),
                m.VenueCalendar.status == "free",
            )
            .values(status="pending", booking_id=booking.id)
        )
        if res.rowcount == len(dates):
            chosen = cand
            break
        if res.rowcount > 0:
            db.execute(
                update(m.VenueCalendar)
                .where(
                    m.VenueCalendar.venue_id == cand.id,
                    m.VenueCalendar.event_date.in_(dates),
                    m.VenueCalendar.booking_id == booking.id,
                )
                .values(status="free", booking_id=None)
            )

    if chosen is None:
        return None, []

    db.execute(
        update(m.VenueCalendar)
        .where(m.VenueCalendar.booking_id == booking.id, m.VenueCalendar.venue_id == old_venue_id)
        .values(status="free", booking_id=None)
    )
    if not booking.is_route:
        booking.venue_id = chosen.id
        booking.space_id = None
    elif booking.route_stops_json:
        try:
            stops = json.loads(booking.route_stops_json)
            for s in stops:
                if s.get("venue_id") == old_venue_id:
                    s["venue_id"] = chosen.id
                    s["venue_name"] = chosen.name
            booking.route_stops_json = json.dumps(stops, ensure_ascii=False)
        except Exception:
            pass

    days_int = [int(d[-2:]) for d in dates]
    cal_evs = [
        dict(type="calendar_updated", venue_id=old_venue_id, days=days_int, status="free"),
        dict(type="calendar_updated", venue_id=chosen.id, days=days_int, status="pending"),
    ]
    new_disp = _build_backup_dispatch(
        db,
        booking,
        disp,
        dispatches,
        target_venue_id=chosen.id,
        vendor_name=chosen.name,
        summary_suffix=f"Zaxira zal · {chosen.capacity} o‘rin",
        amount=disp.amount if disp.fixed_price else chosen.price_per_day * booking.duration_days,
        telegram_chat_id=chosen.telegram_chat_id,
        fixed_price=disp.fixed_price,
    )
    return new_disp, cal_evs


def _try_addon_backup(
    db: Session,
    booking: m.Booking,
    disp: m.BookingDispatch,
    dispatches: list[m.BookingDispatch],
    target_venue_id: str | None,
) -> m.BookingDispatch | None:
    """Rad etgan addon hamkor o'rniga ayni viloyatdagi keyingi bo'sh zaxirani tanlaydi."""
    if not target_venue_id:
        return None
    used_ids = {d.source_addon_id for d in dispatches if d.source_addon_id}
    used_names = {d.vendor_name for d in dispatches if d.vendor_type == disp.vendor_type}

    backup_addon: m.Addon | None = None
    if disp.source_addon_id:
        direct = db.get(m.Addon, f"{disp.source_addon_id}-backup")
        if (
            direct is not None
            and direct.is_backup
            and direct.id not in used_ids
            and direct.provider_name not in used_names
        ):
            backup_addon = direct

    if backup_addon is None:
        venue = db.get(m.Venue, target_venue_id)
        region_vids = (
            list(db.scalars(select(m.Venue.id).where(m.Venue.region_key == venue.region_key)))
            if venue is not None
            else [target_venue_id]
        )
        cands = list(
            db.scalars(
                select(m.Addon)
                .where(
                    m.Addon.venue_id.in_(region_vids),
                    m.Addon.vendor_type == disp.vendor_type,
                    m.Addon.is_backup == 1,
                )
                .order_by(m.Addon.id)
            )
        )
        for cand in cands:
            if cand.id not in used_ids and cand.provider_name not in used_names:
                backup_addon = cand
                break

    if backup_addon is None:
        return None

    return _build_backup_dispatch(
        db,
        booking,
        disp,
        dispatches,
        target_venue_id=target_venue_id,
        vendor_name=backup_addon.provider_name,
        summary_suffix="Zaxira hamkor",
        amount=disp.amount if disp.fixed_price else backup_addon.price_per_day * booking.duration_days,
        telegram_chat_id=backup_addon.telegram_chat_id,
        source_addon_id=backup_addon.id,
        fixed_price=disp.fixed_price,
    )


def _try_service_backup(
    db: Session,
    booking: m.Booking,
    disp: m.BookingDispatch,
    dispatches: list[m.BookingDispatch],
    target_venue_id: str | None,
) -> m.BookingDispatch | None:
    """Volontyorlar va poligrafiya uchun keyingi ishlatilmagan zaxira hamkorni tanlaydi."""
    used_names = {d.vendor_name for d in dispatches if d.vendor_type == disp.vendor_type}
    sp_backup = db.scalars(
        select(m.ServicePartner)
        .where(
            m.ServicePartner.vendor_type == disp.vendor_type,
            m.ServicePartner.is_active == 1,
            m.ServicePartner.name.not_in(used_names),
        )
        .order_by(m.ServicePartner.id)
    ).first()
    if sp_backup is None:
        return None
    return _build_backup_dispatch(
        db,
        booking,
        disp,
        dispatches,
        target_venue_id=target_venue_id,
        vendor_name=sp_backup.name,
        summary_suffix="Zaxira hamkor",
        amount=disp.amount,
        telegram_chat_id=sp_backup.telegram_chat_id,
        fixed_price=1,
    )


def _try_hotel_backup(
    db: Session,
    booking: m.Booking,
    disp: m.BookingDispatch,
    dispatches: list[m.BookingDispatch],
) -> m.BookingDispatch | None:
    """Rad etgan mehmonxona xonalarini atomik ravishda yaqin atrofdagi bo'sh hamkor mehmonxonaga ko'chiradi."""
    if not disp.source_hotel_id:
        return None
    holds = list(
        db.scalars(
            select(m.RoomHold).where(
                m.RoomHold.booking_id == booking.id, m.RoomHold.hotel_id == disp.source_hotel_id
            )
        )
    )
    if holds:
        dates = sorted({h.event_date for h in holds})
        rooms_needed = max(h.rooms for h in holds)
    elif booking.date_start:
        src_hotel = db.get(m.PartnerHotel, disp.source_hotel_id)
        if src_hotel is None:
            return None
        _, dates = calendar_svc.build_date_spans(
            calendar_svc.parse_iso_date(booking.date_start), booking.duration_days, booking.setup_days
        )
        rooms_needed = max(1, disp.amount // max(1, len(dates) * src_hotel.price_per_room_night))
    else:
        return None
    target_venue_id = disp.venue_id or booking.venue_id
    if not target_venue_id:
        return None

    used_hotels = {d.source_hotel_id for d in dispatches if d.source_hotel_id}
    target_venue = db.get(m.Venue, target_venue_id)

    candidates = list(
        db.scalars(
            select(m.PartnerHotel)
            .where(
                m.PartnerHotel.near_venue_id == target_venue_id,
                m.PartnerHotel.id.not_in(used_hotels),
            )
            .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)
        )
    )
    if not candidates and target_venue is not None:
        candidates = list(
            db.scalars(
                select(m.PartnerHotel)
                .where(
                    m.PartnerHotel.region_key == target_venue.region_key,
                    m.PartnerHotel.id.not_in(used_hotels),
                )
                .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)
            )
        )
    if not candidates:
        return None

    calendar_svc.ensure_hotel_dates(db, [c.id for c in candidates], dates)
    held_rows = db.execute(
        select(m.HotelInventory.hotel_id, func.max(m.HotelInventory.rooms_held))
        .where(
            m.HotelInventory.hotel_id.in_([c.id for c in candidates]),
            m.HotelInventory.event_date.in_(dates),
        )
        .group_by(m.HotelInventory.hotel_id)
    )
    held_map = {hid: int(v) for hid, v in held_rows}

    chosen: m.PartnerHotel | None = None
    for cand in candidates:
        if cand.total_rooms - held_map.get(cand.id, 0) >= rooms_needed:
            cap = select(m.PartnerHotel.total_rooms).where(m.PartnerHotel.id == cand.id).scalar_subquery()
            res = db.execute(
                update(m.HotelInventory)
                .where(
                    m.HotelInventory.hotel_id == cand.id,
                    m.HotelInventory.event_date.in_(dates),
                    m.HotelInventory.rooms_held + rooms_needed <= cap,
                )
                .values(rooms_held=m.HotelInventory.rooms_held + rooms_needed)
            )
            if res.rowcount == len(dates):
                chosen = cand
                break

    if chosen is None:
        return None

    # Eski mehmonxona hold'ini qaytarish va yangisiga yozish
    for h in holds:
        db.execute(
            update(m.HotelInventory)
            .where(m.HotelInventory.hotel_id == h.hotel_id, m.HotelInventory.event_date == h.event_date)
            .values(rooms_held=m.HotelInventory.rooms_held - h.rooms)
        )
    db.execute(
        delete(m.RoomHold).where(
            m.RoomHold.booking_id == booking.id, m.RoomHold.hotel_id == disp.source_hotel_id
        )
    )
    for d_iso in dates:
        db.add(m.RoomHold(booking_id=booking.id, hotel_id=chosen.id, event_date=d_iso, rooms=rooms_needed))

    nxt_amount = rooms_needed * len(dates) * chosen.price_per_room_night
    return _build_backup_dispatch(
        db,
        booking,
        disp,
        dispatches,
        target_venue_id=target_venue_id,
        vendor_name=chosen.name,
        summary_suffix=f"Zaxira mehmonxona · {chosen.distance_km} km",
        amount=nxt_amount,
        telegram_chat_id=chosen.telegram_chat_id,
        source_hotel_id=chosen.id,
        fixed_price=0,
    )


def apply_decision(
    db: Session,
    dispatch_id: str,
    decision: str,
    actor_chat_id: int | None = None,
    *,
    authorized_bypass: bool = False,
    actor_label: str | None = None,
) -> dict:
    is_sqlite = db.bind is not None and db.bind.dialect.name == "sqlite"
    if is_sqlite:
        with _sqlite_decision_lock:
            return _commit_decision(
                db,
                dispatch_id,
                decision,
                actor_chat_id,
                authorized_bypass=authorized_bypass,
                actor_label=actor_label,
            )
    return _commit_decision(
        db,
        dispatch_id,
        decision,
        actor_chat_id,
        authorized_bypass=authorized_bypass,
        actor_label=actor_label,
    )


def _commit_decision(
    db: Session,
    dispatch_id: str,
    decision: str,
    actor_chat_id: int | None = None,
    *,
    authorized_bypass: bool = False,
    actor_label: str | None = None,
) -> dict:
    try:
        db.expire_all()
        result = _apply(
            db,
            dispatch_id,
            decision,
            actor_chat_id,
            authorized_bypass=authorized_bypass,
            actor_label=actor_label,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    for ev in result.pop("events"):
        events.publish(ev)
    return result


def _apply(
    db: Session,
    dispatch_id: str,
    decision: str,
    actor: int | None,
    *,
    authorized_bypass: bool,
    actor_label: str | None,
) -> dict:
    probe = db.get(m.BookingDispatch, dispatch_id)
    if probe is None:
        raise AppError(404, "DISPATCH_NOT_FOUND", "Buyurtma topilmadi.")
    booking = db.execute(select(m.Booking).where(m.Booking.id == probe.booking_id).with_for_update()).scalar_one()
    disp = db.execute(
        select(m.BookingDispatch)
        .where(m.BookingDispatch.id == dispatch_id)
        .execution_options(populate_existing=True)
    ).scalar_one()

    if not authorized_bypass:
        if disp.telegram_chat_id is None:
            if not settings.allow_unlinked_decisions:
                raise AppError(403, "FORBIDDEN", "Bu buyurtma uchun hamkor hali ulanmagan.")
        elif disp.telegram_chat_id != actor:
            raise AppError(403, "FORBIDDEN", "Bu buyurtma sizga tegishli emas.")

    dispatches = sorted(
        db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id == booking.id)), key=dispatch_key
    )
    same = disp.status == decision or (decision == "rejected" and disp.status == "reassigned")
    if same:
        return _result(
            db,
            booking,
            disp,
            dispatches,
            changed=False,
            events=[],
            reassigned=None,
            message="Qaror avvalroq qabul qilingan.",
        )
    if disp.status != "pending":
        raise AppError(409, "DISPATCH_ALREADY_DECIDED", "Bu buyurtma bo‘yicha qaror allaqachon qabul qilingan.")
    if booking.status in ("rejected", "cancelled", "expired"):
        raise AppError(409, "BOOKING_CLOSED", "Bu bron bekor qilingan, qaror qabul qilib bo‘lmaydi.")

    actor_name = actor_label or disp.vendor_name
    evs: list[dict] = []
    reassigned = None

    if decision == "approved":
        disp.status = "approved"
        evs.append(
            dict(
                type="dispatch_updated",
                booking_id=booking.id,
                dispatch_id=disp.id,
                vendor_type=disp.vendor_type,
                status="approved",
            )
        )
        new_status = _booking_status(dispatches)
        booking.status = new_status
        n_active = len([d for d in dispatches if d.status != "reassigned"])
        n_ok = len([d for d in dispatches if d.status == "approved"])

        audit_svc.log_booking_event(
            db,
            booking.id,
            actor_type="partner",
            actor_label=actor_name,
            event_type="dispatch_approved",
            title=f"{disp.vendor_name} tasdiqladi ({n_ok}/{n_active})",
            detail=disp.payload_summary,
            tone="emerald",
        )
        if new_status == "approved":
            cal_rows = list(db.scalars(select(m.VenueCalendar).where(m.VenueCalendar.booking_id == booking.id)))
            by_venue: dict[str, list[str]] = {}
            for c in cal_rows:
                by_venue.setdefault(c.venue_id, []).append(c.event_date)
            db.execute(
                update(m.VenueCalendar).where(m.VenueCalendar.booking_id == booking.id).values(status="booked")
            )
            for vid, vdates in by_venue.items():
                s_dates = sorted(vdates)
                evs.append(
                    dict(
                        type="calendar_updated",
                        venue_id=vid,
                        days=[int(d[-2:]) for d in s_dates],
                        status="booked",
                    )
                )
            audit_svc.log_booking_event(
                db,
                booking.id,
                actor_type="system",
                actor_label="KARVON Core",
                event_type="booking_approved",
                title=f"Bron #{booking.id} to‘liq tasdiqlandi",
                detail="Barcha hamkorlar rozilik berdi — kalendar band qilindi va Didox shartnomasi tayyor.",
                tone="emerald",
            )
            finance_svc.ensure_invoice_in_tx(db, booking)
            audit_svc.notify_user(
                db,
                booking.user_id,
                booking_id=booking.id,
                title=f"Bron #{booking.id} to‘liq tasdiqlandi!",
                body="Barcha hamkorlar tasdiqladi. Didox / E-IMZO shartnomangiz tayyor.",
                tone="emerald",
            )
            message = "Barcha hamkorlar tasdiqladi: bron tasdiqlandi."
        else:
            audit_svc.notify_user(
                db,
                booking.user_id,
                booking_id=booking.id,
                title=f"{disp.vendor_name} so‘rovni tasdiqladi",
                body=f"#{booking.id}: {n_ok}/{n_active} hamkor tasdiqladi.",
                tone="emerald",
            )
            message = f"{n_ok}/{n_active} hamkor tasdiqladi."
        evs.append(dict(type="booking_updated", booking_id=booking.id, status=booking.status))
    else:
        new_backup: m.BookingDispatch | None = None
        extra_cal_evs: list[dict] = []
        target_venue_id = disp.venue_id or booking.venue_id

        # Ko'p bosqichli zaxira zanjiri: barcha 7 rol uchun ketma-ket bo'sh hamkorga o'tadi
        if disp.vendor_type == "venue":
            new_backup, extra_cal_evs = _try_venue_backup(db, booking, disp, dispatches)
        elif disp.vendor_type == "hotel" and disp.source_hotel_id:
            new_backup = _try_hotel_backup(db, booking, disp, dispatches)
        elif disp.vendor_type in ("volunteers", "polygraphy"):
            new_backup = _try_service_backup(db, booking, disp, dispatches, target_venue_id)
        else:
            new_backup = _try_addon_backup(db, booking, disp, dispatches, target_venue_id)

        if new_backup is not None:
            disp.status, disp.reassigned_to_id = "reassigned", new_backup.id
            dispatches.append(new_backup)
            reassigned = new_backup
            booking.status = _booking_status(dispatches)
            audit_svc.log_booking_event(
                db,
                booking.id,
                actor_type="system",
                actor_label="KARVON Auto-Fallback",
                event_type="dispatch_reassigned",
                title=f"{disp.vendor_name} band — avtomatik zaxiraga o‘tdi",
                detail=f"Yangi hamkor: {new_backup.vendor_name} (#{new_backup.id})",
                tone="gold",
            )
            audit_svc.notify_user(
                db,
                booking.user_id,
                booking_id=booking.id,
                title=f"Avtomatik zaxira hamkorga o‘tkazildi (#{booking.id})",
                body=f"{disp.vendor_name} band bo‘lgani uchun so‘rov {new_backup.vendor_name} ga yuborildi.",
                tone="gold",
            )
            evs += extra_cal_evs + [
                dict(
                    type="dispatch_updated",
                    booking_id=booking.id,
                    dispatch_id=disp.id,
                    vendor_type=disp.vendor_type,
                    status="reassigned",
                ),
                dict(
                    type="dispatch_reassigned",
                    booking_id=booking.id,
                    from_dispatch_id=disp.id,
                    to_dispatch_id=new_backup.id,
                ),
                dict(type="booking_updated", booking_id=booking.id, status=booking.status),
            ]
            message = "Hamkor band, so‘rov avtomatik zaxira hamkorga yuborildi."
        else:
            disp.status = "rejected"
            booking.status = "rejected"
            released = release_booking_resources(db, booking)
            audit_svc.log_booking_event(
                db,
                booking.id,
                actor_type="partner",
                actor_label=actor_name,
                event_type="booking_rejected",
                title=f"{disp.vendor_name} rad etdi — bron bekor qilindi",
                detail="Barcha band qilingan sanalar va xonalar kalendarga qaytarildi.",
                tone="crimson",
            )
            audit_svc.notify_user(
                db,
                booking.user_id,
                booking_id=booking.id,
                title=f"Bron #{booking.id} rad etildi",
                body=f"{disp.vendor_name} tasdiqlamadi. Sanalar kalendarga bo‘sh holatda qaytarildi.",
                tone="crimson",
            )
            evs += [
                dict(
                    type="dispatch_updated",
                    booking_id=booking.id,
                    dispatch_id=disp.id,
                    vendor_type=disp.vendor_type,
                    status="rejected",
                ),
                dict(type="booking_updated", booking_id=booking.id, status="rejected"),
            ]
            for vid, vdates in released.items():
                evs.append(
                    dict(
                        type="calendar_updated",
                        venue_id=vid,
                        days=[int(d[-2:]) for d in vdates],
                        status="free",
                    )
                )
            message = (
                "Boshqa bo‘sh zaxira zal yo‘q: bron bekor qilindi, sanalar va xonalar bo‘shatildi."
                if disp.vendor_type == "venue"
                else "Zaxira hamkor yo‘q: bron bekor qilindi, sanalar va xonalar bo‘shatildi."
            )

    db.flush()
    return _result(db, booking, disp, dispatches, changed=True, events=evs, reassigned=reassigned, message=message)


def _venue_name(db: Session, booking: m.Booking) -> str | None:
    v = db.get(m.Venue, booking.venue_id) if booking.venue_id else None
    return v.name if v else None


def _result(db: Session, booking, disp, dispatches, *, changed, events, reassigned, message) -> dict:
    from .booking_svc import _dispatch_out

    return dict(
        changed=changed,
        message=message,
        dispatch=_dispatch_out(disp),
        booking=booking_out(booking, sorted(dispatches, key=dispatch_key), True, _venue_name(db, booking)),
        reassigned_dispatch_id=reassigned.id if reassigned else None,
        events=events,
    )
