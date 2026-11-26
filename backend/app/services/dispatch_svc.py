"""Hamkor qarori (00-hujjat 10.5; 01-hujjat 4.7). Telegram bot, Mini App va Veb-hamkor shu funksiyani chaqiradi.

Qoidalar:
- approved: barcha faol (reassigned bo'lmagan) dispatch approved -> bron `approved`, kalendar `booked`;
  kamida bittasi approved -> `partial`; aks holda `pending`.
- rejected:
  1) Addon (expo_av / catering_transfer) bo'lsa -> `{source_addon_id}-backup` ga avtomatik o'tadi.
  2) Mehmonxona (hotel) bo'lsa -> ayni maydon atrofidagi bo'sh xonali eng yaqin zaxira `PartnerHotel` ga
     atomik `RoomHold` ko'chirilib avtomatik qayta yo'naltiriladi!
  3) Zal rad etsa yoki zaxira topilmasa -> bron `rejected`, BARCHA sanalar va xonalar bo'shatiladi.
- Har bir qarorda `booking_events` audit tarixi va `notifications` yoziladi.
"""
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
    new_disp = m.BookingDispatch(
        id=f"DSP-{booking.id.rsplit('-', 1)[1]}-{nxt}",
        booking_id=booking.id,
        venue_id=target_venue_id,
        vendor_type=disp.vendor_type,
        vendor_name=vendor_name,
        payload_summary=f"{disp.payload_summary} ({summary_suffix})",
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
        target_venue_id = disp.venue_id or booking.venue_id

        # 1) Addon, mehmonxona yoki respublika servis hamkorlari zaxirasi (Zal rad etsa bekor qilinadi)
        if disp.vendor_type != "venue" and not disp.is_backup:
            backup_addon = db.get(m.Addon, f"{disp.source_addon_id}-backup") if disp.source_addon_id else None
            if (
                backup_addon is None
                and disp.source_addon_id is None
                and disp.vendor_type == "expo_av"
            ):
                backup_addon = db.scalars(
                    select(m.Addon)
                    .where(
                        m.Addon.venue_id == target_venue_id,
                        m.Addon.vendor_type == "expo_av",
                        m.Addon.is_backup == 1,
                    )
                    .order_by(m.Addon.id)
                ).first()

            if backup_addon is not None and backup_addon.is_backup and backup_addon.venue_id == target_venue_id:
                new_backup = _build_backup_dispatch(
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
            elif disp.vendor_type == "hotel" and disp.source_hotel_id:
                new_backup = _try_hotel_backup(db, booking, disp, dispatches)
            elif disp.vendor_type in ("volunteers", "polygraphy"):
                sp_backup = db.scalars(
                    select(m.ServicePartner)
                    .where(
                        m.ServicePartner.vendor_type == disp.vendor_type,
                        m.ServicePartner.is_active == 1,
                        m.ServicePartner.name != disp.vendor_name,
                    )
                    .order_by(m.ServicePartner.id)
                ).first()
                if sp_backup is not None:
                    new_backup = _build_backup_dispatch(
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
            evs += [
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
            message = "Asosiy hamkor band, so‘rov avtomatik zaxira hamkorga yuborildi."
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
                "Zal rad etdi: bron bekor qilindi, sanalar va xonalar bo‘shatildi."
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
