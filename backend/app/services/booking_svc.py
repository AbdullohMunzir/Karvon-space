"""Tranzaksiyali bron dvigateli (yakka maydon + ko'p shaharlik marshrut + bekor qilish + SLA expiry).

Himoya ma'lumotlar bazasi darajasida, atomik:
- sanalar: `UPDATE venue_calendar SET status='pending' WHERE ... AND status='free'` va rowcount tekshiruvi -> 409.
- xonalar: `UPDATE hotel_inventory SET rooms_held = rooms_held + n WHERE ... AND rooms_held + n <= total_rooms` -> 409.
- ko'p shaharlik marshrut: barcha shaharlar BITTA tranzaksiyada qulflanadi; bitta shahar band bo'lsa hammasi rollback!
- har bir bron uchun `booking_events` audit tarixi va `notifications` yoziladi.
"""
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import events, models as m
from ..config import settings
from ..database import engine
from ..errors import AppError
from . import audit_svc, calendar_svc, event_extras_calc, expo_calc, room_block
from .pricing import TAX_NOTE, commission, vat

CONTRACT_NOTE = "Namunaviy shartnoma shabloni. Elektron imzo bilan imzolanmagan, rasmiy hujjat emas."
DEFAULT_HOLD_HOURS = 24
SOFT_HOLD_HOURS = 48


def _next_number(db: Session) -> int:
    """PostgreSQL da alohida qisqa tranzaksiyada (parallel so'rovlar kutmasligi uchun),
    SQLite da esa ayni sessiyada (fayl-darajali qulf deadlokini oldini olish uchun) atomik oshiriladi."""
    stmt = (
        update(m.Counter)
        .where(m.Counter.name == "booking_no")
        .values(value=m.Counter.value + 1)
        .returning(m.Counter.value)
    )
    if db.bind is not None and db.bind.dialect.name == "sqlite":
        return db.execute(stmt).scalar_one()
    with engine.begin() as conn:
        return conn.execute(stmt).scalar_one()


def dispatch_key(d: m.BookingDispatch) -> int:
    return int(d.id.rsplit("-", 1)[1])


def _dispatch_out(d: m.BookingDispatch) -> dict:
    return dict(
        id=d.id,
        venue_id=d.venue_id,
        vendor_type=d.vendor_type,
        vendor_name=d.vendor_name,
        payload_summary=d.payload_summary,
        amount=d.amount,
        status=d.status,
        reassigned_to_id=d.reassigned_to_id,
        is_backup=bool(d.is_backup),
    )


def _resolve_service_partner(db: Session, vendor_type: str) -> tuple[str, int | None]:
    sp = db.scalars(
        select(m.ServicePartner)
        .where(
            m.ServicePartner.vendor_type == vendor_type,
            m.ServicePartner.is_active == 1,
            ~m.ServicePartner.id.contains("-backup"),
        )
        .order_by(m.ServicePartner.id)
    ).first()
    if sp is not None:
        return sp.name, sp.telegram_chat_id
    fallback_name = (
        "Karvon Volunteers Agency (Volontyorlar markazi)"
        if vendor_type == "volunteers"
        else "Karvon Print & Polygraphy Studio"
    )
    return fallback_name, None


def booking_out(
    b: m.Booking,
    dispatches: list[m.BookingDispatch],
    show_commission: bool = True,
    venue_name: str | None = None,
) -> dict:
    stops = json.loads(b.route_stops_json) if b.route_stops_json else None
    poly_raw = getattr(b, "polygraphy_json", None)
    poly_cfg = json.loads(poly_raw) if poly_raw else None
    return dict(
        id=b.id,
        venue_id=b.venue_id,
        venue_name=venue_name or ("Ko‘p shaharlik korporativ marshrut" if b.is_route else None),
        event_title=b.event_title,
        delegates=b.delegates or 0,
        org_name=b.org_name,
        org_inn=b.org_inn,
        date_start=b.date_start,
        duration_days=b.duration_days,
        time_slot=getattr(b, "time_slot", None),
        with_host=bool(getattr(b, "with_host", 0)),
        volunteers_count=getattr(b, "volunteers_count", 0) or 0,
        polygraphy_config=poly_cfg,
        setup_days=b.setup_days,
        is_route=bool(b.is_route),
        route_stops=stops,
        subtotal=b.subtotal,
        vat_amount=b.vat_amount,
        total_price=b.total_price,
        platform_commission=b.platform_commission if show_commission else None,
        contract_hash=b.contract_hash,
        status=b.status,
        hold_type=getattr(b, "hold_type", "standard") or "standard",
        space_id=getattr(b, "space_id", None),
        pricing_rule_note=getattr(b, "pricing_rule_note", None),
        cancellation_terms=getattr(b, "cancellation_terms", "flexible_30d") or "flexible_30d",
        created_at=b.created_at,
        expires_at=b.expires_at,
        cancelled_at=b.cancelled_at,
        cancel_reason=b.cancel_reason,
        dispatches=[_dispatch_out(d) for d in dispatches],
    )


def _visible(user: m.User):
    """Admin hammasini, tashkilotchi faqat o'z bronlarini ko'radi."""
    return select(m.Booking) if user.role == "admin" else select(m.Booking).where(m.Booking.user_id == user.id)


def get_booking(db: Session, booking_id: str, user: m.User) -> dict:
    b = db.scalar(_visible(user).where(m.Booking.id == booking_id))
    if b is None:
        raise AppError(404, "BOOKING_NOT_FOUND", "Bron topilmadi.")
    ds = sorted(db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id == b.id)), key=dispatch_key)
    venue = db.get(m.Venue, b.venue_id) if b.venue_id else None
    return booking_out(b, ds, user.role == "admin", venue.name if venue else None)


def list_bookings(db: Session, user: m.User) -> list[dict]:
    bookings = sorted(db.scalars(_visible(user)), key=lambda b: int(b.id.rsplit("-", 1)[1]), reverse=True)
    by_booking: dict[str, list[m.BookingDispatch]] = {}
    ids = [b.id for b in bookings]
    for d in (db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id.in_(ids))) if ids else []):
        by_booking.setdefault(d.booking_id, []).append(d)
    for ds in by_booking.values():
        ds.sort(key=dispatch_key)
    names = {v.id: v.name for v in db.scalars(select(m.Venue))}
    return [booking_out(b, by_booking.get(b.id, []), user.role == "admin", names.get(b.venue_id)) for b in bookings]


def _validate_org(org_name: str, org_inn: str) -> str:
    name = org_name.strip()
    if not re.fullmatch(r"[0-9]{9}", org_inn):
        raise AppError(422, "INVALID_INN", "STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.")
    if len(name) < 3:
        raise AppError(422, "INVALID_ORG_NAME", "Tashkilot nomi kamida 3 ta belgidan iborat bo‘lishi kerak.")
    return name


def _plan_single_stop(db: Session, req, strict: bool) -> dict:
    """Yagona narx va tarkib hisoblagichi (preview, yakka bron va marshrut bekatlari uchun)."""
    venue = db.get(m.Venue, req.venue_id)
    if venue is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi. Katalogdan boshqa maydonni tanlang.")

    space_id = getattr(req, "space_id", None)
    space: m.VenueSpace | None = None
    if space_id:
        space = db.get(m.VenueSpace, space_id)
        if space is None:
            raise AppError(404, "SPACE_NOT_FOUND", "Tanlangan ichki zal topilmadi.")
        if space.venue_id != venue.id or not space.is_active:
            raise AppError(422, "VALIDATION_ERROR", "Tanlangan ichki zal bu maydonga tegishli emas.")

    cfg = getattr(req, "expo_config", None)
    expo_on = bool(cfg and cfg.std_booths_3x3 + cfg.vip_booths_6x3 > 0)
    setup = cfg.setup_days if expo_on else 0
    dur = req.duration_days
    time_slot = (getattr(req, "time_slot", None) or "").strip() or None
    with_host = bool(getattr(req, "with_host", False))
    start_dt = calendar_svc.resolve_start_date(getattr(req, "start_date", None), getattr(req, "start_day", None))

    # Eski demo oyi bilan start_day ishlatilganda oy chegarasidan chiqmaslikni saqlaymiz (eski testlar uchun)
    if not getattr(req, "start_date", None) and getattr(req, "start_day", None) is not None:
        if req.start_day - setup < 1 or req.start_day + dur - 1 > 31:
            raise AppError(422, "VALIDATION_ERROR", "Tanlangan sanalar (montaj kunlari bilan) dekabr oyidan chiqib ketdi.")

    dates, night_dates = calendar_svc.build_date_spans(start_dt, dur, setup)
    date_label = calendar_svc.format_date_range_uz(start_dt, dur)

    ids = list(dict.fromkeys(req.addon_ids))
    found = {a.id: a for a in db.scalars(select(m.Addon).where(m.Addon.id.in_(ids)))} if ids else {}
    region_vids = set(db.scalars(select(m.Venue.id).where(m.Venue.region_key == venue.region_key)))
    has_own_addons = bool(
        db.scalar(select(m.Addon.id).where(m.Addon.venue_id == venue.id, m.Addon.is_backup == 0).limit(1))
    )
    allowed_addon_vids = {venue.id} if has_own_addons else region_vids
    for i in ids:
        a = found.get(i)
        if a is None or a.venue_id not in allowed_addon_vids or a.is_backup:
            raise AppError(422, "VALIDATION_ERROR", "Tanlangan xizmat topilmadi yoki bu maydonga tegishli emas.")

    rooms = getattr(req, "room_block_override", None) or getattr(req, "required_rooms", 0) or 0
    skipped, addons = [], []
    for i in ids:
        a = found[i]
        if (rooms > 0 and a.vendor_type == "hotel") or (expo_on and a.vendor_type == "expo_av"):
            skipped.append(i)
        else:
            addons.append(a)

    from . import commercial_svc

    addons_cost = sum(a.price_per_day * dur for a in addons)
    rb = room_block.compute(db, venue.id, rooms, dur, start_date=start_dt.isoformat()) if rooms > 0 else None
    blockers: list[str] = []
    if rb and rb["shortage"]:
        msg = f"Tanlangan sanalarda {rb['shortage']} ta xona yetishmaydi. Boshqa sana tanlang yoki xonalar sonini kamaytiring."
        if strict:
            raise AppError(409, "ROOMS_NOT_AVAILABLE", msg)
        blockers.append(msg)

    eff_daily_rate = space.price_per_day if space is not None else venue.price_per_day
    eff_expo_sqm = space.area_sqm if (space is not None and space.area_sqm > 0) else venue.expo_sqm
    eff_max_kw = space.max_kw if (space is not None and space.max_kw > 0) else venue.max_kw

    expo = None
    if expo_on:
        expo = expo_calc.calc(
            cfg.std_booths_3x3, cfg.vip_booths_6x3, setup, eff_daily_rate, eff_expo_sqm, eff_max_kw
        )
        if not expo["is_valid"]:
            if strict:
                raise AppError(422, "EXPO_LIMIT_EXCEEDED", expo["message"])
            blockers.append(expo["message"])

    room_cost = rb["total_room_block_cost"] if rb else 0
    expo_cost = expo["expo_cost"] if expo else 0

    vol_cfg = getattr(req, "volunteers_config", None)
    poly_cfg_in = getattr(req, "polygraphy_config", None)
    vol_count = max(0, vol_cfg.count) if vol_cfg is not None else 0
    ban_count = max(0, poly_cfg_in.banner_count) if poly_cfg_in is not None else 0
    rol_count = max(0, poly_cfg_in.rollup_count) if poly_cfg_in is not None else 0
    xst_count = max(0, poly_cfg_in.x_stand_count) if poly_cfg_in is not None else 0
    pak_count = max(0, poly_cfg_in.delegate_pack_count) if poly_cfg_in is not None else 0
    poly_cfg_norm = (
        dict(
            banner_count=ban_count,
            rollup_count=rol_count,
            x_stand_count=xst_count,
            delegate_pack_count=pak_count,
        )
        if (ban_count + rol_count + xst_count + pak_count) > 0
        else None
    )
    extras = event_extras_calc.calc(
        capacity=venue.capacity,
        duration_days=dur,
        expo_booths_count=(cfg.std_booths_3x3 + cfg.vip_booths_6x3) if expo_on and cfg else 0,
        volunteers_count=vol_count,
        banner_count=ban_count,
        rollup_count=rol_count,
        x_stand_count=xst_count,
        delegate_pack_count=pak_count,
    )
    volunteers_cost = extras["volunteers_cost"]
    polygraphy_cost = extras["polygraphy_cost"]

    apply_rules = bool(getattr(req, "apply_pricing_rules", False)) or (space is not None and space.minimum_spend_fb > 0)
    hall_cost, pricing_rule_note = commercial_svc.evaluate_hall_rate(
        db,
        venue,
        start_dt,
        dur,
        space=space,
        addons_and_rooms_cost=addons_cost + room_cost,
        apply_rules=apply_rules,
    )
    subtotal = hall_cost + addons_cost + room_cost + expo_cost + volunteers_cost + polygraphy_cost
    vat_amount = vat(subtotal)

    venue_label = f"{venue.name} · {space.name}" if space is not None else venue.name
    time_tag = f" · {time_slot}" if time_slot else ""
    venue_time_tag = f", {time_slot}" if time_slot else ""
    host_tag = " · Host bilan" if with_host else ""
    # Tuple: (venue_id, vendor_type, vendor_name, summary, amount, chat_id, src_addon_id, src_hotel_id, fixed_price)
    lines = []
    lines.append(
        (venue.id, "venue", venue_label, f"{date_label} ({dur} kun{venue_time_tag}){host_tag} · zal ijarasi", hall_cost, venue.telegram_chat_id, None, None, 0)
    )
    hotels = {h.id: h for h in db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.near_venue_id == venue.id))}
    if not hotels:
        hotels = {h.id: h for h in db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.region_key == venue.region_key))}
    for al in (rb["allocations"] if rb else []):
        h_obj = hotels[al["hotel_id"]]
        lines.append(
            (
                venue.id,
                "hotel",
                al["hotel_name"],
                f"{date_label} ({dur} tun) · {al['rooms']} ta xona",
                al["subtotal"],
                h_obj.telegram_chat_id,
                None,
                h_obj.id,
                0,
            )
        )
    if expo:
        prov = (
            db.scalars(
                select(m.Addon)
                .where(m.Addon.venue_id == venue.id, m.Addon.vendor_type == "expo_av", m.Addon.is_backup == 0)
                .order_by(m.Addon.id)
            ).first()
        )
        extra = f" + {setup} kun montaj" if setup else ""
        lines.append(
            (
                venue.id,
                "expo_av",
                prov.provider_name if prov else f"{venue.name} (ekspo)",
                f"{date_label}{extra} · {cfg.std_booths_3x3} ta 3×3m + {cfg.vip_booths_6x3} ta 6×3m stend ({expo['used_kw']} kW yuklama)",
                expo_cost,
                prov.telegram_chat_id if prov else venue.telegram_chat_id,
                prov.id if prov else None,
                None,
                1,
            )
        )
    for a in addons:
        addon_host = host_tag if (with_host and a.vendor_type in ("transport", "catering_transfer")) else ""
        lines.append(
            (
                venue.id,
                a.vendor_type,
                a.provider_name,
                f"{date_label}{time_tag}{addon_host} · {a.name}",
                a.price_per_day * dur,
                a.telegram_chat_id,
                a.id,
                None,
                0,
            )
        )
    if volunteers_cost > 0:
        vol_name, vol_chat = _resolve_service_partner(db, "volunteers")
        lines.append(
            (
                venue.id,
                "volunteers",
                vol_name,
                f"{date_label} ({dur} kun{venue_time_tag}) · {venue_label} · {extras['volunteers_summary']}",
                volunteers_cost,
                vol_chat,
                None,
                None,
                1,
            )
        )
    if polygraphy_cost > 0:
        poly_name, poly_chat = _resolve_service_partner(db, "polygraphy")
        lines.append(
            (
                venue.id,
                "polygraphy",
                poly_name,
                f"{date_label}{time_tag} · {venue_label} · {extras['polygraphy_summary']}",
                polygraphy_cost,
                poly_chat,
                None,
                None,
                1,
            )
        )

    if sum(x[4] for x in lines) != subtotal:
        raise RuntimeError("dispatch summalari subtotal ga teng emas")

    return dict(
        venue=venue,
        space=space,
        pricing_rule_note=pricing_rule_note,
        start_dt=start_dt,
        cfg=cfg,
        setup=setup,
        dur=dur,
        time_slot=time_slot,
        with_host=with_host,
        volunteers_count=vol_count,
        polygraphy_cfg=poly_cfg_norm,
        dates=dates,
        night_dates=night_dates,
        addons=addons,
        skipped=skipped,
        rb=rb,
        expo=expo,
        hall_cost=hall_cost,
        addons_cost=addons_cost,
        room_cost=room_cost,
        expo_cost=expo_cost,
        volunteers_cost=volunteers_cost,
        polygraphy_cost=polygraphy_cost,
        subtotal=subtotal,
        vat_amount=vat_amount,
        lines=lines,
        blockers=blockers,
    )


def preview(db: Session, req) -> dict:
    """Bron yaratmasdan to'liq smeta. Hech narsa band qilinmaydi."""
    from . import commercial_svc

    p = _plan_single_stop(db, req, strict=False)
    venue, dates, rb, expo = p["venue"], p["dates"], p["rb"], p["expo"]
    blockers = list(p["blockers"])
    busy = commercial_svc.check_subspace_busy_dates(db, venue.id, p["space"], dates)
    if busy:
        lbl = calendar_svc.format_single_date_uz(busy[0])
        blockers.insert(0, f"{lbl} sanasi band. Boshqa sana tanlang.")
    return dict(
        venue_name=venue.name,
        date_start=p["start_dt"].isoformat(),
        duration_days=p["dur"],
        time_slot=p["time_slot"],
        with_host=p["with_host"],
        setup_days=p["setup"],
        breakdown=dict(
            hall_cost=p["hall_cost"],
            addons_cost=p["addons_cost"],
            room_block_cost=p["room_cost"],
            expo_cost=p["expo_cost"],
        ),
        volunteers_cost=p["volunteers_cost"],
        polygraphy_cost=p["polygraphy_cost"],
        volunteers_count=p["volunteers_count"],
        polygraphy_config=p["polygraphy_cfg"],
        subtotal=p["subtotal"],
        vat_amount=p["vat_amount"],
        total_price=p["subtotal"] + p["vat_amount"],
        tax_note=TAX_NOTE,
        lines=[dict(vendor_type=x[1], vendor_name=x[2], summary=x[3], amount=x[4]) for x in p["lines"]],
        skipped_addon_ids=p["skipped"],
        room_block=rb,
        expo=expo,
        can_submit=not blockers,
        blockers=blockers,
    )


def _lock_stop_resources(db: Session, p: dict) -> None:
    """Bitta bekat (yoki yakka bron) sanalarini va xonalarini atomik qulflaydi (booking_id keyin yoziladi)."""
    from . import commercial_svc

    venue, dates, space = p["venue"], p["dates"], p["space"]
    db.execute(select(m.Venue).where(m.Venue.id == venue.id).with_for_update()).scalar_one()

    busy = commercial_svc.check_subspace_busy_dates(db, venue.id, space, dates)
    if busy:
        msg = f"{calendar_svc.format_single_date_uz(busy[0])} sanasi band. Boshqa sana tanlang."
        raise AppError(409, "DATES_NOT_AVAILABLE", msg)

    if space is not None and space.space_kind in ("sub_hall", "breakout"):
        return  # Ichki sub-hall sibling'lar ayni sanada birga ishlashi mumkin; to'liq zal qulflanmaydi

    calendar_svc.ensure_venue_dates(db, venue.id, dates)
    res = db.execute(
        update(m.VenueCalendar)
        .where(
            m.VenueCalendar.venue_id == venue.id,
            m.VenueCalendar.event_date.in_(dates),
            m.VenueCalendar.status == "free",
        )
        .values(status="pending", booking_id=None)
    )
    if res.rowcount != len(dates):
        raise AppError(409, "DATES_NOT_AVAILABLE", "Tanlangan sanalar band. Boshqa sana tanlang.")


def _lock_stop_rooms(db: Session, booking_id: str, p: dict) -> None:
    rb = p["rb"]
    if not rb or not rb["allocations"]:
        return
    night_dates = p["night_dates"]
    hotel_ids = [al["hotel_id"] for al in rb["allocations"]]
    calendar_svc.ensure_hotel_dates(db, hotel_ids, night_dates)
    for al in sorted(rb["allocations"], key=lambda x: x["hotel_id"]):
        cap = select(m.PartnerHotel.total_rooms).where(m.PartnerHotel.id == al["hotel_id"]).scalar_subquery()
        res = db.execute(
            update(m.HotelInventory)
            .where(
                m.HotelInventory.hotel_id == al["hotel_id"],
                m.HotelInventory.event_date.in_(night_dates),
                m.HotelInventory.rooms_held + al["rooms"] <= cap,
            )
            .values(rooms_held=m.HotelInventory.rooms_held + al["rooms"])
        )
        if res.rowcount != len(night_dates):
            raise AppError(
                409,
                "ROOMS_NOT_AVAILABLE",
                f"{al['hotel_name']} da tanlangan sanalarda xonalar band bo‘lib qoldi. Qayta urinib ko‘ring.",
            )
        for d in night_dates:
            db.add(m.RoomHold(booking_id=booking_id, hotel_id=al["hotel_id"], event_date=d, rooms=al["rooms"]))


def create_booking(db: Session, req, user: m.User | None = None, *, bypass_org_limit: bool = False) -> dict:
    """Yakka maydon uchun tranzaksiyali bron."""
    user_id = user.id if user else None
    show_commission = user is None or user.role == "admin"
    name = _validate_org(req.org_name, req.org_inn)

    try:
        out = _create_single(db, req, name, user, user_id, show_commission, bypass_org_limit=bypass_org_limit)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "CONFLICT", "Bron yaratishda to‘qnashuv yuz berdi. Qayta urinib ko‘ring.") from None
    except Exception:
        db.rollback()
        raise

    out.pop("calendar_dates")
    cal_days = out.pop("calendar_days")
    events.publish(dict(type="booking_created", booking_id=out["id"], status="pending"))
    events.publish(dict(type="calendar_updated", venue_id=out["venue_id"], days=cal_days, status="pending"))
    return out


def _create_single(
    db: Session,
    req,
    name: str,
    user: m.User | None,
    user_id: int | None,
    show_commission: bool,
    *,
    bypass_org_limit: bool = False,
) -> dict:
    p = _plan_single_stop(db, req, strict=True)
    venue, setup, dur, dates, space = p["venue"], p["setup"], p["dur"], p["dates"], p["space"]
    subtotal, vat_amount, lines = p["subtotal"], p["vat_amount"], p["lines"]
    total_price = subtotal + vat_amount

    hold_type = getattr(req, "hold_type", "standard") or "standard"
    limit_triggered_cfo_ids: list[int] = []
    if user_id and not bypass_org_limit:
        org_mem = db.scalar(
            select(m.OrganizationMember).where(
                m.OrganizationMember.org_inn == req.org_inn,
                m.OrganizationMember.user_id == user_id,
            )
        )
        if org_mem and org_mem.org_role == "planner" and org_mem.approval_limit > 0 and total_price > org_mem.approval_limit:
            hold_type = "soft_hold"
            limit_triggered_cfo_ids = list(
                db.scalars(
                    select(m.OrganizationMember.user_id).where(
                        m.OrganizationMember.org_inn == req.org_inn,
                        m.OrganizationMember.org_role.in_(["cfo", "agency_admin"]),
                    )
                )
            )

    _lock_stop_resources(db, p)

    number = _next_number(db)
    bid = f"KRV-{p['start_dt'].year}-{number:03d}"
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat(timespec="seconds")
    hold_hours = SOFT_HOLD_HOURS if hold_type == "soft_hold" else DEFAULT_HOLD_HOURS
    expires_iso = (now_dt + timedelta(hours=hold_hours)).isoformat(timespec="seconds")

    digest = hashlib.sha256(
        json.dumps(
            dict(
                id=bid,
                venue_id=venue.id,
                org_name=name,
                org_inn=req.org_inn,
                date_start=p["start_dt"].isoformat(),
                duration_days=dur,
                **({"time_slot": p["time_slot"]} if p["time_slot"] else {}),
                **({"with_host": True} if p["with_host"] else {}),
                **({"volunteers_count": p["volunteers_count"]} if p["volunteers_count"] else {}),
                **({"polygraphy": p["polygraphy_cfg"]} if p["polygraphy_cfg"] else {}),
                setup_days=setup,
                lines=[(x[1], x[2], x[4]) for x in lines],
                subtotal=subtotal,
                vat_amount=vat_amount,
            ),
            sort_keys=True,
            ensure_ascii=False,
        ).encode()
    ).hexdigest()

    event_title = (getattr(req, "event_title", None) or "").strip() or f"{venue.city} Biznes Tadbir"
    delegates = getattr(req, "delegates", 0) or 0

    booking = m.Booking(
        id=bid,
        venue_id=venue.id,
        event_title=event_title,
        delegates=delegates,
        org_name=name,
        org_inn=req.org_inn,
        date_start=p["start_dt"].isoformat(),
        duration_days=dur,
        time_slot=p["time_slot"],
        with_host=int(p["with_host"]),
        volunteers_count=p["volunteers_count"],
        polygraphy_json=json.dumps(p["polygraphy_cfg"], ensure_ascii=False) if p["polygraphy_cfg"] else None,
        setup_days=setup,
        is_route=0,
        subtotal=subtotal,
        vat_amount=vat_amount,
        total_price=subtotal + vat_amount,
        platform_commission=commission(subtotal),
        contract_hash=f"sha256:{digest}",
        status="pending",
        hold_type=hold_type,
        space_id=space.id if space is not None else None,
        pricing_rule_note=p["pricing_rule_note"],
        cancellation_terms=getattr(req, "cancellation_terms", "flexible_30d") or "flexible_30d",
        user_id=user_id,
        created_at=now_iso,
        expires_at=expires_iso,
    )
    db.add(booking)
    db.flush()

    for cfo_uid in limit_triggered_cfo_ids:
        audit_svc.notify_user(
            db,
            cfo_uid,
            booking_id=bid,
            title=f"Byudjet limitidan yuqori 48s Soft Hold (#{bid})",
            body=f"{name} xodimi limitdan yuqori bron ({total_price:,} so‘m) uchun 48 soatlik bandlov ochdi.",
            tone="gold",
        )

    if space is None or space.space_kind not in ("sub_hall", "breakout"):
        db.execute(
            update(m.VenueCalendar)
            .where(
                m.VenueCalendar.venue_id == venue.id,
                m.VenueCalendar.event_date.in_(dates),
                m.VenueCalendar.status == "pending",
                m.VenueCalendar.booking_id.is_(None),
            )
            .values(booking_id=bid)
        )
    _lock_stop_rooms(db, bid, p)

    dispatches = []
    for k, (vid, vtype, vname, summary, amount, chat, src_addon, src_hotel, fixed) in enumerate(lines, start=1):
        d = m.BookingDispatch(
            id=f"DSP-{number}-{k}",
            booking_id=bid,
            venue_id=vid,
            vendor_type=vtype,
            vendor_name=vname,
            payload_summary=summary,
            amount=amount,
            telegram_chat_id=chat,
            status="pending",
            source_addon_id=src_addon,
            source_hotel_id=src_hotel,
            is_backup=0,
            fixed_price=fixed,
        )
        db.add(d)
        dispatches.append(d)

    slot_sfx = f", {p['time_slot']}" if p["time_slot"] else ""
    host_sfx = ", Host bilan" if p["with_host"] else ""
    audit_svc.log_booking_event(
        db,
        bid,
        actor_type=user.role if user else "system",
        actor_label=user.full_name if user else name,
        event_type="booking_created",
        title=f"Bron #{bid} yaratildi ({len(dispatches)} ta hamkorga so‘rov ketdi)",
        detail=f"{event_title} · {venue.name} · {booking.date_start} ({dur} kun{slot_sfx}{host_sfx})",
        tone="terracotta",
    )
    audit_svc.notify_user(
        db,
        user_id,
        booking_id=bid,
        title=f"Yangi bron #{bid} yuborildi",
        body=f"{event_title} uchun {len(dispatches)} ta hamkorga alohida tasdiq so‘rovi jo‘natildi.",
        tone="terracotta",
    )
    db.flush()

    return dict(
        **booking_out(booking, dispatches, show_commission, venue.name),
        breakdown=dict(
            hall_cost=p["hall_cost"],
            addons_cost=p["addons_cost"],
            room_block_cost=p["room_cost"],
            expo_cost=p["expo_cost"],
        ),
        volunteers_cost=p["volunteers_cost"],
        polygraphy_cost=p["polygraphy_cost"],
        skipped_addon_ids=p["skipped"],
        room_block=p["rb"],
        tax_note=TAX_NOTE,
        contract_note=CONTRACT_NOTE,
        calendar_dates=dates,
        calendar_days=[int(d[-2:]) for d in dates],
    )


def create_route_booking(db: Session, req, user: m.User) -> dict:
    """Ko'p shaharlik korporativ marshrutni BITTA atomik tranzaksiyada bron qilish.
    Har qanday shaharda sana yoki xona to'qnashsa butun marshrut rollback qilinadi (409)."""
    name = _validate_org(req.org_name, req.org_inn)
    show_commission = user.role == "admin"

    try:
        out = _create_route_tx(db, req, name, user, show_commission)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "CONFLICT", "Marshrut bronida to‘qnashuv yuz berdi. Qayta urinib ko‘ring.") from None
    except Exception:
        db.rollback()
        raise

    cal_updates = out.pop("calendar_updates")
    events.publish(dict(type="booking_created", booking_id=out["id"], status="pending"))
    for upd in cal_updates:
        events.publish(upd)
    return out


def _create_route_tx(db: Session, req, name: str, user: m.User, show_commission: bool) -> dict:
    plans = [_plan_single_stop(db, stop, strict=True) for stop in req.stops]

    # Bir xil maydon-sana dublikatini tekshirish
    seen_pairs: set[tuple[str, str]] = set()
    for p in plans:
        for d in p["dates"]:
            pair = (p["venue"].id, d)
            if pair in seen_pairs:
                raise AppError(422, "VALIDATION_ERROR", f"{p['venue'].name} uchun {d} sanasi takrorlangan.")
            seen_pairs.add(pair)

    for p in plans:
        _lock_stop_resources(db, p)

    number = _next_number(db)
    first_dt = min(p["start_dt"] for p in plans)
    bid = f"KRV-{first_dt.year}-{number:03d}"
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat(timespec="seconds")
    expires_iso = (now_dt + timedelta(hours=DEFAULT_HOLD_HOURS)).isoformat(timespec="seconds")

    hall_cost = sum(p["hall_cost"] for p in plans)
    addons_cost = sum(p["addons_cost"] for p in plans)
    room_cost = sum(p["room_cost"] for p in plans)
    expo_cost = sum(p["expo_cost"] for p in plans)
    subtotal = sum(p["subtotal"] for p in plans)
    vat_amount = vat(subtotal)
    all_lines = [line for p in plans for line in p["lines"]]

    route_meta = [
        {
            "step": i + 1,
            "venue_id": p["venue"].id,
            "venue_name": p["venue"].name,
            "city": p["venue"].city,
            "date_start": p["start_dt"].isoformat(),
            "duration_days": p["dur"],
            "setup_days": p["setup"],
            "dates": p["dates"],
            "subtotal": p["subtotal"],
        }
        for i, p in enumerate(plans)
    ]

    digest = hashlib.sha256(
        json.dumps(
            dict(
                id=bid,
                is_route=True,
                org_name=name,
                org_inn=req.org_inn,
                stops=route_meta,
                subtotal=subtotal,
                vat_amount=vat_amount,
            ),
            sort_keys=True,
            ensure_ascii=False,
        ).encode()
    ).hexdigest()

    cities_label = " → ".join(p["venue"].city for p in plans)
    event_title = (req.event_title or "").strip() or f"{cities_label} Korporativ Marshruti"

    booking = m.Booking(
        id=bid,
        venue_id=plans[0]["venue"].id,
        event_title=event_title,
        delegates=req.delegates,
        org_name=name,
        org_inn=req.org_inn,
        date_start=first_dt.isoformat(),
        duration_days=sum(p["dur"] for p in plans),
        setup_days=sum(p["setup"] for p in plans),
        is_route=1,
        route_stops_json=json.dumps(route_meta, ensure_ascii=False),
        subtotal=subtotal,
        vat_amount=vat_amount,
        total_price=subtotal + vat_amount,
        platform_commission=commission(subtotal),
        contract_hash=f"sha256:{digest}",
        status="pending",
        user_id=user.id,
        created_at=now_iso,
        expires_at=expires_iso,
    )
    db.add(booking)
    db.flush()

    cal_updates = []
    for p in plans:
        db.execute(
            update(m.VenueCalendar)
            .where(
                m.VenueCalendar.venue_id == p["venue"].id,
                m.VenueCalendar.event_date.in_(p["dates"]),
                m.VenueCalendar.status == "pending",
                m.VenueCalendar.booking_id.is_(None),
            )
            .values(booking_id=bid)
        )
        _lock_stop_rooms(db, bid, p)
        cal_updates.append(
            dict(
                type="calendar_updated",
                venue_id=p["venue"].id,
                days=[int(d[-2:]) for d in p["dates"]],
                status="pending",
            )
        )

    dispatches = []
    for k, (vid, vtype, vname, summary, amount, chat, src_addon, src_hotel, fixed) in enumerate(all_lines, start=1):
        d = m.BookingDispatch(
            id=f"DSP-{number}-{k}",
            booking_id=bid,
            venue_id=vid,
            vendor_type=vtype,
            vendor_name=vname,
            payload_summary=summary,
            amount=amount,
            telegram_chat_id=chat,
            status="pending",
            source_addon_id=src_addon,
            source_hotel_id=src_hotel,
            is_backup=0,
            fixed_price=fixed,
        )
        db.add(d)
        dispatches.append(d)

    audit_svc.log_booking_event(
        db,
        bid,
        actor_type=user.role,
        actor_label=user.full_name,
        event_type="route_booking_created",
        title=f"Ko‘p shaharlik marshrut broni #{bid} yaratildi ({len(plans)} shahar)",
        detail=f"{event_title} · {len(dispatches)} ta hamkorga so‘rov yuborildi",
        tone="terracotta",
    )
    audit_svc.notify_user(
        db,
        user.id,
        booking_id=bid,
        title=f"Marshrut broni #{bid} yuborildi",
        body=f"{cities_label} bo‘ylab {len(dispatches)} ta hamkorga tasdiq so‘rovi jo‘natildi.",
        tone="terracotta",
    )
    db.flush()

    return dict(
        **booking_out(booking, dispatches, show_commission, f"{len(plans)} shaharlik marshrut ({cities_label})"),
        breakdown=dict(hall_cost=hall_cost, addons_cost=addons_cost, room_block_cost=room_cost, expo_cost=expo_cost),
        volunteers_cost=sum(p["volunteers_cost"] for p in plans),
        polygraphy_cost=sum(p["polygraphy_cost"] for p in plans),
        skipped_addon_ids=[s for p in plans for s in p["skipped"]],
        room_block=plans[0]["rb"],
        tax_note=TAX_NOTE,
        contract_note=CONTRACT_NOTE,
        calendar_updates=cal_updates,
    )


def release_booking_resources(db: Session, booking: m.Booking) -> dict[str, list[str]]:
    """Bron band qilgan BARCHA maydon sanalari (yakka yoki ko'p shaharlik) va mehmonxona xonalarini bo'shatadi."""
    cal_rows = list(db.scalars(select(m.VenueCalendar).where(m.VenueCalendar.booking_id == booking.id)))
    by_venue: dict[str, list[str]] = {}
    for c in cal_rows:
        by_venue.setdefault(c.venue_id, []).append(c.event_date)

    db.execute(
        update(m.VenueCalendar)
        .where(m.VenueCalendar.booking_id == booking.id)
        .values(status="free", booking_id=None)
    )
    for h in db.scalars(select(m.RoomHold).where(m.RoomHold.booking_id == booking.id)):
        db.execute(
            update(m.HotelInventory)
            .where(m.HotelInventory.hotel_id == h.hotel_id, m.HotelInventory.event_date == h.event_date)
            .values(rooms_held=m.HotelInventory.rooms_held - h.rooms)
        )
    db.execute(delete(m.RoomHold).where(m.RoomHold.booking_id == booking.id))
    return {vid: sorted(dates) for vid, dates in by_venue.items()}


def cancel_booking(db: Session, booking_id: str, user: m.User, reason: str | None = None) -> dict:
    """Tashkilotchi (faqat o'z pending/partial broni) yoki admin bronni bekor qilib, barcha sanalarni bo'shatadi."""
    try:
        b = db.execute(
            _visible(user).where(m.Booking.id == booking_id).with_for_update()
        ).scalar_one_or_none()
        if b is None:
            raise AppError(404, "BOOKING_NOT_FOUND", "Bron topilmadi.")
        if b.status in ("rejected", "cancelled", "expired"):
            raise AppError(409, "BOOKING_ALREADY_CLOSED", "Bu bron allaqachon yopilgan.")
        if b.status == "approved" and user.role != "admin":
            raise AppError(
                409,
                "APPROVED_BOOKING_LOCKED",
                "To‘liq tasdiqlangan bronni faqat KARVON administratori bekor qila oladi.",
            )

        released = release_booking_resources(db, b)
        now_iso = audit_svc.utc_now()
        clean_reason = (reason or "").strip() or "Tashkilotchi tomonidan bekor qilindi"
        b.status = "cancelled"
        b.cancelled_at = now_iso
        b.cancel_reason = clean_reason[:300]

        db.execute(
            update(m.BookingDispatch)
            .where(m.BookingDispatch.booking_id == b.id, m.BookingDispatch.status == "pending")
            .values(status="rejected")
        )
        audit_svc.log_booking_event(
            db,
            b.id,
            actor_type=user.role,
            actor_label=user.full_name,
            event_type="booking_cancelled",
            title=f"Bron #{b.id} bekor qilindi",
            detail=f"Sabab: {clean_reason}. Barcha sanalar va xonalar bo‘shatildi.",
            tone="crimson",
        )
        audit_svc.notify_user(
            db,
            b.user_id,
            booking_id=b.id,
            title=f"Bron #{b.id} bekor qilindi",
            body=f"Band qilingan sanalar va xonalar kalendarga qaytarildi. Sabab: {clean_reason}",
            tone="crimson",
        )
        ds = sorted(db.scalars(select(m.BookingDispatch).where(m.BookingDispatch.booking_id == b.id)), key=dispatch_key)
        venue = db.get(m.Venue, b.venue_id) if b.venue_id else None
        out = booking_out(b, ds, user.role == "admin", venue.name if venue else None)
        db.commit()
    except Exception:
        db.rollback()
        raise

    events.publish(dict(type="booking_updated", booking_id=booking_id, status="cancelled"))
    for vid, dates in released.items():
        events.publish(
            dict(type="calendar_updated", venue_id=vid, days=[int(d[-2:]) for d in dates], status="free")
        )
    return out


def expire_stale_bookings(db: Session) -> dict:
    """SLA muddati (expires_at) tugagan pending/partial bronlarni avtomatik yopadi va resurslarni bo'shatadi."""
    now_iso = audit_svc.utc_now()
    expired_ids: list[str] = []
    evs: list[dict] = []
    try:
        stale = list(
            db.scalars(
                select(m.Booking)
                .where(
                    m.Booking.status.in_(["pending", "partial"]),
                    m.Booking.expires_at.is_not(None),
                    m.Booking.expires_at <= now_iso,
                )
                .with_for_update()
            )
        )
        for b in stale:
            released = release_booking_resources(db, b)
            b.status = "expired"
            b.cancelled_at = now_iso
            b.cancel_reason = "Tasdiqlash muddati (SLA) tugadi"
            db.execute(
                update(m.BookingDispatch)
                .where(m.BookingDispatch.booking_id == b.id, m.BookingDispatch.status == "pending")
                .values(status="rejected")
            )
            audit_svc.log_booking_event(
                db,
                b.id,
                actor_type="system",
                actor_label="KARVON SLA Scheduler",
                event_type="booking_expired",
                title=f"Bron #{b.id} muddati tugadi",
                detail="Hamkorlar belgilangan muddatda javob bermadi — sanalar va xonalar avtomatik bo‘shatildi.",
                tone="crimson",
            )
            audit_svc.notify_user(
                db,
                b.user_id,
                booking_id=b.id,
                title=f"Bron #{b.id} muddati tugadi",
                body="Tasdiqlash muddati o‘tgani uchun sanalar avtomatik bo‘shatildi.",
                tone="crimson",
            )
            expired_ids.append(b.id)
            evs.append(dict(type="booking_updated", booking_id=b.id, status="expired"))
            for vid, dates in released.items():
                evs.append(
                    dict(
                        type="calendar_updated",
                        venue_id=vid,
                        days=[int(d[-2:]) for d in dates],
                        status="free",
                    )
                )
        db.commit()
    except Exception:
        db.rollback()
        raise

    for ev in evs:
        events.publish(ev)
    return {"expired_count": len(expired_ids), "expired_booking_ids": expired_ids}
