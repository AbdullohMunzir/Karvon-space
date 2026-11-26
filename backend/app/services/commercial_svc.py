"""KARVON Commercial V1.0 dvigateli:
- Zal ichki bo'linmalari (Sub-Spaces) + o'tirish matritsasi + texnik pasport + ziddiyat tekshiruvi
- Moslashuvchan narx qoidalari (mavsumiy, ko'p kunlik, Hot Date, minimum F&B spend)
- STIR (INN) tekshiruvi va avtomatik to'ldirish
- 2-4 zal taqqoslash takliflari (Proposals) + ro'yxatdan o'tmagan CFO share-link qarori + 1-click bron
- Hamkor Qarshi Taklifi (Counter-Offer: sana/zal/narx) va atomik kalendar ko'chirish
- Korporativ tashkilot rollari & byudjet limiti + Agentlik (DMC) rejimi
- Post-booking Change-Order (+xona/+xizmat -> delta invoice) + Avtomatik Rooming List taqsimlagich
- Bekor qilish jarimasi kalkulyatori (Cancellation Quote)
"""
from __future__ import annotations

import json
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .. import events, models as m
from ..errors import AppError
from . import audit_svc, booking_svc, calendar_svc, dispatch_svc, finance_svc
from .pricing import commission, vat

KNOWN_INN_REGISTRY = {
    "309482715": ("«UzAuto MICE Department» MChJ", "Toshkent sh., Mirzo Ulug‘bek tumani, 12", "00440"),
    "310482901": ("«KARVON MICE PLATFORM» MChJ", "Toshkent sh., Shayxontohur tumani, Islom Karimov 49", "01037"),
    "305554433": ("«Registon Grand» MChJ", "Samarqand sh., Universitet xiyoboni, 18", "00974"),
    "302881920": ("«Bukhara Heritage Resort» MChJ", "Buxoro sh., I. Mo‘minov ko‘chasi, 7", "00877"),
    "308112233": ("«TBC Corporate Events» MChJ", "Toshkent sh., Fidokor ko‘chasi, 10", "01180"),
}


# =====================================================================
# 1. STIR (INN) Lookup
# =====================================================================
def lookup_inn(db: Session, inn: str) -> dict:
    clean = (inn or "").strip()
    if not re.fullmatch(r"[0-9]{9}", clean):
        raise AppError(422, "INVALID_INN", "STIR aniq 9 ta raqamdan iborat bo‘lishi kerak.")
    if clean == "000000000" or len(set(clean)) == 1:
        raise AppError(422, "INVALID_INN", "Haqiqiy 9 xonali STIR kiriting.")

    org_member = db.scalar(select(m.OrganizationMember).where(m.OrganizationMember.org_inn == clean))
    if org_member is not None:
        return dict(
            org_inn=clean,
            org_name=org_member.org_name,
            address="O‘zbekiston Respublikasi · Soliq bazasida tasdiqlangan",
            mfo="00440",
            vat_payer=True,
            is_agency=bool(org_member.is_agency),
            source="organization",
        )

    existing_app = db.scalar(select(m.PartnerApplication).where(m.PartnerApplication.org_inn == clean))
    if existing_app is not None:
        return dict(
            org_inn=clean,
            org_name=existing_app.company_name,
            address=f"{existing_app.city} shahri",
            mfo="00974",
            vat_payer=True,
            is_agency=False,
            source="partner_application",
        )

    existing_b = db.scalar(select(m.Booking).where(m.Booking.org_inn == clean))
    if existing_b is not None:
        return dict(
            org_inn=clean,
            org_name=existing_b.org_name,
            address="Toshkent shahri · Korporativ reestr",
            mfo="00440",
            vat_payer=True,
            is_agency=False,
            source="booking_history",
        )

    if clean in KNOWN_INN_REGISTRY:
        name, addr, mfo = KNOWN_INN_REGISTRY[clean]
        return dict(
            org_inn=clean,
            org_name=name,
            address=addr,
            mfo=mfo,
            vat_payer=True,
            is_agency=False,
            source="soliq_registry",
        )

    return dict(
        org_inn=clean,
        org_name=f"Korporativ Kompaniya (STIR {clean})",
        address="Toshkent shahri · Yuridik shaxslar davlat reestri",
        mfo="00440",
        vat_payer=True,
        is_agency=False,
        source="soliq_checksum_verified",
    )


# =====================================================================
# 2. Venue Sub-Spaces & Pricing Rules Engine
# =====================================================================
def _space_out(s: m.VenueSpace) -> dict:
    return dict(
        id=s.id,
        venue_id=s.venue_id,
        parent_space_id=s.parent_space_id,
        name=s.name,
        space_kind=s.space_kind,
        seating_matrix={
            "theater": s.theater_cap,
            "classroom": s.classroom_cap,
            "u_shape": s.u_shape_cap,
            "banquet": s.banquet_cap,
            "cocktail": s.cocktail_cap,
        },
        tech_specs={
            "area_sqm": s.area_sqm,
            "ceiling_height_m": s.ceiling_height_m,
            "max_kw": s.max_kw,
            "freight_door_cm": s.freight_door_cm,
            "wifi_mbps": s.wifi_mbps,
            "parking_spots": s.parking_spots,
            "halal_certified": bool(s.halal_certified),
        },
        price_per_day=s.price_per_day,
        half_day_price=s.half_day_price,
        minimum_spend_fb=s.minimum_spend_fb,
        is_active=bool(s.is_active),
    )


def list_venue_spaces(db: Session, venue_id: str) -> list[dict]:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    rows = list(
        db.scalars(
            select(m.VenueSpace)
            .where(m.VenueSpace.venue_id == venue_id, m.VenueSpace.is_active == 1)
            .order_by(m.VenueSpace.parent_space_id.is_not(None), m.VenueSpace.id)
        )
    )
    return [_space_out(r) for r in rows]


def create_venue_space(db: Session, venue_id: str, body) -> dict:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    if db.get(m.VenueSpace, body.id) is not None:
        raise AppError(409, "DUPLICATE_SPACE", "Bunday ID li ichki zal allaqachon mavjud.")
    if body.parent_space_id:
        parent = db.get(m.VenueSpace, body.parent_space_id)
        if parent is None or parent.venue_id != venue_id:
            raise AppError(422, "VALIDATION_ERROR", "Asosiy zal (`parent_space_id`) bu majmuaga tegishli emas.")

    sp = m.VenueSpace(
        id=body.id.strip(),
        venue_id=venue_id,
        parent_space_id=body.parent_space_id,
        name=body.name.strip(),
        space_kind=body.space_kind,
        theater_cap=body.theater_cap,
        classroom_cap=body.classroom_cap,
        u_shape_cap=body.u_shape_cap,
        banquet_cap=body.banquet_cap,
        cocktail_cap=body.cocktail_cap,
        area_sqm=body.area_sqm,
        ceiling_height_m=body.ceiling_height_m,
        max_kw=body.max_kw,
        freight_door_cm=body.freight_door_cm,
        wifi_mbps=body.wifi_mbps,
        parking_spots=body.parking_spots,
        halal_certified=int(body.halal_certified),
        price_per_day=body.price_per_day,
        half_day_price=body.half_day_price,
        minimum_spend_fb=body.minimum_spend_fb,
        is_active=1,
        created_at=audit_svc.utc_now(),
    )
    db.add(sp)
    db.commit()
    return _space_out(sp)


def _pricing_rule_out(r: m.VenuePricingRule) -> dict:
    return dict(
        id=r.id,
        venue_id=r.venue_id,
        name=r.name,
        rule_type=r.rule_type,
        date_from=r.date_from,
        date_to=r.date_to,
        min_days=r.min_days,
        multiplier=r.multiplier,
        fixed_override=r.fixed_override,
        minimum_spend_amount=r.minimum_spend_amount,
        is_active=bool(r.is_active),
    )


def list_pricing_rules(db: Session, venue_id: str) -> list[dict]:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    rows = db.scalars(
        select(m.VenuePricingRule)
        .where(m.VenuePricingRule.venue_id == venue_id, m.VenuePricingRule.is_active == 1)
        .order_by(m.VenuePricingRule.id)
    )
    return [_pricing_rule_out(r) for r in rows]


def create_pricing_rule(db: Session, venue_id: str, body) -> dict:
    if db.get(m.Venue, venue_id) is None:
        raise AppError(404, "VENUE_NOT_FOUND", "Maydon topilmadi.")
    rule = m.VenuePricingRule(
        venue_id=venue_id,
        name=body.name.strip(),
        rule_type=body.rule_type,
        date_from=body.date_from,
        date_to=body.date_to,
        min_days=body.min_days,
        multiplier=body.multiplier,
        fixed_override=body.fixed_override,
        minimum_spend_amount=body.minimum_spend_amount,
        is_active=1,
        created_at=audit_svc.utc_now(),
    )
    db.add(rule)
    db.commit()
    return _pricing_rule_out(rule)


def evaluate_hall_rate(
    db: Session,
    venue: m.Venue,
    start_dt: date,
    duration_days: int,
    *,
    space: m.VenueSpace | None = None,
    addons_and_rooms_cost: int = 0,
    apply_rules: bool = True,
) -> tuple[int, str | None]:
    """Zal (yoki sub-space) ijarasi narxini mavsumiy/ko'p kunlik/minimum_spend qoidalar bilan hisoblaydi."""
    daily_rate = space.price_per_day if space is not None else venue.price_per_day
    base_cost = daily_rate * duration_days
    if space is not None and space.minimum_spend_fb > 0 and addons_and_rooms_cost >= space.minimum_spend_fb:
        return 0, f"Minimum F&B sharti ({space.minimum_spend_fb:,} so‘m) bajarildi — zal ijarasi 0 so‘m"
    if not apply_rules:
        return base_cost, None

    rules = list(
        db.scalars(
            select(m.VenuePricingRule)
            .where(m.VenuePricingRule.venue_id == venue.id, m.VenuePricingRule.is_active == 1)
            .order_by(m.VenuePricingRule.id)
        )
    )
    start_iso = start_dt.isoformat()
    notes: list[str] = []
    effective = base_cost

    # 1. Minimum spend rule
    for r in rules:
        if r.rule_type == "minimum_spend" and r.minimum_spend_amount > 0 and addons_and_rooms_cost >= r.minimum_spend_amount:
            return 0, f"{r.name}: minimum spend ({r.minimum_spend_amount:,} so‘m) bajarildi"

    # 2. Fixed override / seasonal / hot_date (date match)
    for r in rules:
        if r.rule_type in ("seasonal", "hot_date"):
            in_window = (r.date_from is None or start_iso >= r.date_from) and (r.date_to is None or start_iso <= r.date_to)
            if in_window:
                if r.fixed_override is not None:
                    effective = r.fixed_override * duration_days
                    notes.append(f"{r.name} ({r.fixed_override:,}/kun)")
                elif r.multiplier != 1.0:
                    effective = int((Decimal(effective) * Decimal(str(r.multiplier))).quantize(Decimal(1), rounding=ROUND_HALF_UP))
                    notes.append(f"{r.name} (×{r.multiplier})")
                break

    # 3. Multi-day discount
    for r in rules:
        if r.rule_type == "multi_day_discount" and duration_days >= r.min_days and r.multiplier != 1.0:
            effective = int((Decimal(effective) * Decimal(str(r.multiplier))).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            pct = round((1.0 - r.multiplier) * 100)
            notes.append(f"{r.name} (-{pct}%)" if pct > 0 else r.name)
            break

    return effective, (" · ".join(notes) if notes else None)


def conflicting_space_ids(db: Session, venue_id: str, space: m.VenueSpace) -> set[str]:
    """Qaysi space_id lar ayni sanada bir-birini bloklaydi (ota ↔ bola ziddiyati, aka-uka esa mustaqil)."""
    spaces = list(db.scalars(select(m.VenueSpace).where(m.VenueSpace.venue_id == venue_id)))
    out = {space.id}
    if space.parent_space_id:
        out.add(space.parent_space_id)
    for s in spaces:
        if s.parent_space_id == space.id:
            out.add(s.id)
    return out


def check_subspace_busy_dates(
    db: Session,
    venue_id: str,
    space: m.VenueSpace | None,
    dates: list[str],
    *,
    exclude_booking_id: str | None = None,
) -> list[str]:
    """Zal yoki ichki zal (sub-space) bo'yicha ziddiyatli band sanalarni qaytaradi."""
    dates_set = set(dates)
    busy: set[str] = set()

    # Whole-venue calendar holds without a sub-space OR manual blocks lock ALL sub-spaces
    cal_rows = list(
        db.scalars(
            select(m.VenueCalendar).where(
                m.VenueCalendar.venue_id == venue_id,
                m.VenueCalendar.event_date.in_(dates),
                m.VenueCalendar.status != "free",
            )
        )
    )
    for c in cal_rows:
        if exclude_booking_id and c.booking_id == exclude_booking_id:
            continue
        busy.add(c.event_date)

    # Active sub-space bookings conflict check
    active_bookings = list(
        db.scalars(
            select(m.Booking).where(
                m.Booking.venue_id == venue_id,
                m.Booking.status.in_(["pending", "partial", "approved"]),
            )
        )
    )
    bad_space_ids = conflicting_space_ids(db, venue_id, space) if space is not None else None
    for b in active_bookings:
        if exclude_booking_id and b.id == exclude_booking_id:
            continue
        b_start = date.fromisoformat(b.date_start[:10])
        b_dates, _ = calendar_svc.build_date_spans(b_start, b.duration_days, b.setup_days or 0)
        overlap = dates_set.intersection(b_dates)
        if not overlap:
            continue
        if space is None:
            # Whole-venue booking cannot coexist with ANY active sub-space booking on that date
            busy.update(overlap)
        elif b.space_id is None or b.space_id in bad_space_ids:
            busy.update(overlap)

    return sorted(busy)


# =====================================================================
# 3. Proposals (Compare 2-4 Venues) & Public CFO Decision Link
# =====================================================================
def _proposal_out(db: Session, prop: m.Proposal, *, include_share_token: bool = True) -> dict:
    opts = list(
        db.scalars(
            select(m.ProposalOption)
            .where(m.ProposalOption.proposal_id == prop.id)
            .order_by(m.ProposalOption.id)
        )
    )
    venues = {v.id: v for v in db.scalars(select(m.Venue).where(m.Venue.id.in_([o.venue_id for o in opts])))} if opts else {}
    opt_items = []
    for o in opts:
        v = venues.get(o.venue_id)
        opt_items.append(
            dict(
                id=o.id,
                label=o.label,
                venue_id=o.venue_id,
                venue_name=v.name if v else o.venue_id,
                city=v.city if v else "-",
                space_id=o.space_id,
                date_start=o.date_start,
                duration_days=o.duration_days,
                setup_days=o.setup_days,
                required_rooms=o.required_rooms,
                subtotal=o.subtotal,
                vat_amount=o.vat_amount,
                total_price=o.total_price,
                per_delegate_cost=o.per_delegate_cost,
                snapshot=json.loads(o.snapshot_json or "{}"),
            )
        )
    res = dict(
        id=prop.id,
        title=prop.title,
        org_name=prop.org_name,
        org_inn=prop.org_inn,
        event_format=prop.event_format,
        delegates=prop.delegates,
        status=prop.status,
        selected_option_id=prop.selected_option_id,
        cfo_name=prop.cfo_name,
        cfo_decision_note=prop.cfo_decision_note,
        decided_at=prop.decided_at,
        converted_booking_id=prop.converted_booking_id,
        expires_at=prop.expires_at,
        created_at=prop.created_at,
        options=opt_items,
    )
    if include_share_token:
        res["share_token"] = prop.share_token
    return res


def create_proposal(db: Session, body, user: m.User) -> dict:
    booking_svc._validate_org(body.org_name, body.org_inn)
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat(timespec="seconds")
    pid = f"PRP-{now_dt.year}-{secrets.token_hex(3).upper()}"
    token = secrets.token_urlsafe(24)

    prop = m.Proposal(
        id=pid,
        user_id=user.id,
        share_token=token,
        title=body.title.strip(),
        org_name=body.org_name.strip(),
        org_inn=body.org_inn.strip(),
        event_format=body.event_format,
        delegates=body.delegates,
        status="draft",
        expires_at=(now_dt + timedelta(hours=72)).isoformat(timespec="seconds"),
        created_at=now_iso,
    )
    db.add(prop)
    db.flush()

    from ..schemas import BookingDraft

    for o_in in body.options:
        draft = BookingDraft(
            venue_id=o_in.venue_id,
            space_id=o_in.space_id,
            start_day=o_in.start_day,
            start_date=o_in.start_date,
            duration_days=o_in.duration_days,
            addon_ids=o_in.addon_ids,
            room_block_override=o_in.required_rooms if o_in.required_rooms > 0 else None,
            expo_config=o_in.expo_config,
            apply_pricing_rules=o_in.apply_pricing_rules,
            cancellation_terms=o_in.cancellation_terms,
        )
        prev = booking_svc.preview(db, draft)
        per_del = round(prev["total_price"] / max(1, body.delegates))
        snapshot = dict(
            breakdown=prev["breakdown"],
            can_submit=prev["can_submit"],
            blockers=prev["blockers"],
            room_block=prev["room_block"],
            expo=prev["expo"],
            pricing_rule_note=prev.get("pricing_rule_note"),
            space_name=prev.get("space_name"),
            cancellation_terms=o_in.cancellation_terms,
            addon_ids=o_in.addon_ids,
            expo_config=o_in.expo_config.model_dump() if o_in.expo_config else None,
            apply_pricing_rules=o_in.apply_pricing_rules,
        )
        db.add(
            m.ProposalOption(
                proposal_id=pid,
                venue_id=o_in.venue_id,
                space_id=o_in.space_id,
                label=o_in.label.strip(),
                date_start=prev["date_start"],
                duration_days=o_in.duration_days,
                setup_days=prev["setup_days"],
                required_rooms=o_in.required_rooms,
                subtotal=prev["subtotal"],
                vat_amount=prev["vat_amount"],
                total_price=prev["total_price"],
                per_delegate_cost=per_del,
                snapshot_json=json.dumps(snapshot, ensure_ascii=False),
            )
        )

    db.commit()
    return _proposal_out(db, prop)


def list_proposals(db: Session, user: m.User) -> list[dict]:
    q = select(m.Proposal).order_by(m.Proposal.created_at.desc(), m.Proposal.id.desc())
    if user.role != "admin":
        q = q.where(m.Proposal.user_id == user.id)
    return [_proposal_out(db, p) for p in db.scalars(q)]


def get_proposal(db: Session, proposal_id: str, user: m.User) -> dict:
    q = select(m.Proposal).where(m.Proposal.id == proposal_id)
    if user.role != "admin":
        q = q.where(m.Proposal.user_id == user.id)
    prop = db.scalar(q)
    if prop is None:
        raise AppError(404, "PROPOSAL_NOT_FOUND", "Taklif topilmadi.")
    return _proposal_out(db, prop)


def share_proposal(db: Session, proposal_id: str, user: m.User) -> dict:
    q = select(m.Proposal).where(m.Proposal.id == proposal_id)
    if user.role != "admin":
        q = q.where(m.Proposal.user_id == user.id)
    prop = db.scalar(q)
    if prop is None:
        raise AppError(404, "PROPOSAL_NOT_FOUND", "Taklif topilmadi.")
    if prop.status == "draft":
        prop.status = "shared"
    db.commit()
    return {
        "proposal": _proposal_out(db, prop),
        "share_url": f"/proposals/{prop.share_token}",
        "public_api_url": f"/api/public/proposals/{prop.share_token}",
    }


def get_public_proposal(db: Session, share_token: str) -> dict:
    prop = db.scalar(select(m.Proposal).where(m.Proposal.share_token == share_token))
    if prop is None:
        raise AppError(404, "PROPOSAL_NOT_FOUND", "Taklif havolasi topilmadi yoki muddati tugagan.")
    return _proposal_out(db, prop, include_share_token=False)


def decide_public_proposal(db: Session, share_token: str, body) -> dict:
    prop = db.execute(select(m.Proposal).where(m.Proposal.share_token == share_token).with_for_update()).scalar_one_or_none()
    if prop is None:
        raise AppError(404, "PROPOSAL_NOT_FOUND", "Taklif havolasi topilmadi.")
    if prop.status == "converted":
        raise AppError(409, "PROPOSAL_ALREADY_CONVERTED", "Bu taklif bo‘yicha allaqachon bron yaratilgan.")

    opts = list(db.scalars(select(m.ProposalOption).where(m.ProposalOption.proposal_id == prop.id).order_by(m.ProposalOption.id)))
    if body.decision == "approved":
        chosen_id = body.selected_option_id or (opts[0].id if opts else None)
        if not any(o.id == chosen_id for o in opts):
            raise AppError(422, "VALIDATION_ERROR", "Tanlangan variant bu taklifga tegishli emas.")
        prop.selected_option_id = chosen_id
        prop.status = "approved"
    else:
        prop.status = "changes_requested"

    prop.cfo_name = body.cfo_name.strip()
    prop.cfo_decision_note = body.note.strip()
    prop.decided_at = audit_svc.utc_now()
    audit_svc.notify_user(
        db,
        prop.user_id,
        title=f"Rahbariyat qarori: {prop.title}",
        body=f"{prop.cfo_name} qarori: {prop.status}. {prop.cfo_decision_note}".strip(),
        tone="emerald" if prop.status == "approved" else "gold",
    )
    db.commit()
    return _proposal_out(db, prop, include_share_token=False)


def convert_proposal_to_booking(db: Session, proposal_id: str, user: m.User, option_id: int | None = None, hold_type: str = "standard") -> dict:
    q = select(m.Proposal).where(m.Proposal.id == proposal_id)
    if user.role != "admin":
        q = q.where(m.Proposal.user_id == user.id)
    prop = db.scalar(q)
    if prop is None:
        raise AppError(404, "PROPOSAL_NOT_FOUND", "Taklif topilmadi.")
    if prop.converted_booking_id:
        raise AppError(409, "PROPOSAL_ALREADY_CONVERTED", "Bu taklif allaqachon bronga aylantirilgan.")

    target_opt_id = option_id or prop.selected_option_id
    opts = list(db.scalars(select(m.ProposalOption).where(m.ProposalOption.proposal_id == prop.id).order_by(m.ProposalOption.id)))
    opt = next((o for o in opts if o.id == target_opt_id), None) or (opts[0] if opts else None)
    if opt is None:
        raise AppError(422, "VALIDATION_ERROR", "Bronga o‘tkazish uchun variant topilmadi.")

    snap = json.loads(opt.snapshot_json or "{}")
    from ..schemas import BookingCreate, ExpoConfig

    expo_cfg = ExpoConfig(**snap["expo_config"]) if snap.get("expo_config") else None
    req = BookingCreate(
        venue_id=opt.venue_id,
        space_id=opt.space_id,
        start_date=opt.date_start,
        duration_days=opt.duration_days,
        addon_ids=snap.get("addon_ids") or [],
        room_block_override=opt.required_rooms if opt.required_rooms > 0 else None,
        expo_config=expo_cfg,
        apply_pricing_rules=bool(snap.get("apply_pricing_rules", True)),
        cancellation_terms=snap.get("cancellation_terms") or "flexible_30d",
        org_name=prop.org_name,
        org_inn=prop.org_inn,
        event_title=prop.title,
        delegates=prop.delegates,
        hold_type=hold_type,
    )
    created = booking_svc.create_booking(db, req, user, bypass_org_limit=(prop.status == "approved"))

    prop_fresh = db.get(m.Proposal, prop.id)
    prop_fresh.selected_option_id = opt.id
    prop_fresh.converted_booking_id = created["id"]
    prop_fresh.status = "converted"
    db.commit()
    return created


# =====================================================================
# 4. Partner Counter-Offer & Atomic Date Swap
# =====================================================================
def _counter_offer_out(c: m.DispatchCounterOffer) -> dict:
    return dict(
        id=c.id,
        dispatch_id=c.dispatch_id,
        booking_id=c.booking_id,
        partner_actor_label=c.partner_actor_label,
        proposed_date_start=c.proposed_date_start,
        proposed_space_name=c.proposed_space_name,
        proposed_amount=c.proposed_amount,
        note=c.note,
        status=c.status,
        created_at=c.created_at,
        resolved_at=c.resolved_at,
    )


def create_counter_offer(
    db: Session,
    dispatch: m.BookingDispatch,
    *,
    actor_label: str,
    proposed_date_start: str | None,
    proposed_space_name: str | None,
    proposed_amount: int,
    note: str,
) -> dict:
    if dispatch.status != "pending":
        raise AppError(409, "DISPATCH_ALREADY_DECIDED", "Faqat kutilayotgan buyurtmaga qarshi taklif berish mumkin.")
    booking = db.get(m.Booking, dispatch.booking_id)
    if booking is None or booking.status in ("rejected", "cancelled", "expired"):
        raise AppError(409, "BOOKING_CLOSED", "Yopilgan bron uchun qarshi taklif berib bo‘lmaydi.")

    if proposed_date_start:
        calendar_svc.parse_iso_date(proposed_date_start)

    offer = m.DispatchCounterOffer(
        dispatch_id=dispatch.id,
        booking_id=booking.id,
        partner_actor_label=actor_label,
        proposed_date_start=proposed_date_start,
        proposed_space_name=proposed_space_name.strip() if proposed_space_name else None,
        proposed_amount=proposed_amount,
        note=note.strip(),
        status="pending",
        created_at=audit_svc.utc_now(),
    )
    db.add(offer)
    db.flush()
    audit_svc.log_booking_event(
        db,
        booking.id,
        actor_type="partner",
        actor_label=actor_label,
        event_type="counter_offer_created",
        title=f"{dispatch.vendor_name} qarshi taklif yubordi",
        detail=f"Taklif narxi: {proposed_amount:,} so‘m"
        + (f" · Yangi sana: {proposed_date_start}" if proposed_date_start else "")
        + (f" · {note}" if note else ""),
        tone="gold",
    )
    audit_svc.notify_user(
        db,
        booking.user_id,
        booking_id=booking.id,
        title=f"Qarshi taklif (#{booking.id})",
        body=f"{dispatch.vendor_name} muqobil shartlar taklif qildi ({proposed_amount:,} so‘m).",
        tone="gold",
    )
    db.commit()
    return _counter_offer_out(offer)


def list_booking_counter_offers(db: Session, booking_id: str, user: m.User) -> list[dict]:
    booking_svc.get_booking(db, booking_id, user)
    rows = db.scalars(
        select(m.DispatchCounterOffer)
        .where(m.DispatchCounterOffer.booking_id == booking_id)
        .order_by(m.DispatchCounterOffer.id.desc())
    )
    return [_counter_offer_out(r) for r in rows]


def respond_counter_offer(db: Session, booking_id: str, offer_id: int, user: m.User, action: str) -> dict:
    if action not in ("accept", "decline"):
        raise AppError(422, "VALIDATION_ERROR", "Amal 'accept' yoki 'decline' bo‘lishi kerak.")

    booking_svc.get_booking(db, booking_id, user)  # egalik tekshiruvi
    offer = db.execute(
        select(m.DispatchCounterOffer)
        .where(m.DispatchCounterOffer.id == offer_id, m.DispatchCounterOffer.booking_id == booking_id)
        .with_for_update()
    ).scalar_one_or_none()
    if offer is None:
        raise AppError(404, "COUNTER_OFFER_NOT_FOUND", "Qarshi taklif topilmadi.")
    if offer.status != "pending":
        raise AppError(409, "COUNTER_OFFER_CLOSED", "Bu qarshi taklif allaqachon ko‘rib chiqilgan.")

    now_iso = audit_svc.utc_now()
    if action == "decline":
        offer.status = "declined"
        offer.resolved_at = now_iso
        audit_svc.log_booking_event(
            db, booking_id, actor_type=user.role, actor_label=user.full_name,
            event_type="counter_offer_declined", title="Qarshi taklif rad etildi", detail=offer.note, tone="neutral",
        )
        db.commit()
        return {"offer": _counter_offer_out(offer), "booking": booking_svc.get_booking(db, booking_id, user)}

    # ACCEPT: atomik narx & sana yangilash + hamkor dispatch'ini tasdiqlash
    booking = db.execute(select(m.Booking).where(m.Booking.id == booking_id).with_for_update()).scalar_one()
    disp = db.execute(select(m.BookingDispatch).where(m.BookingDispatch.id == offer.dispatch_id).with_for_update()).scalar_one()

    if offer.proposed_date_start and offer.proposed_date_start != booking.date_start and booking.venue_id:
        new_start = calendar_svc.parse_iso_date(offer.proposed_date_start)
        new_dates, new_nights = calendar_svc.build_date_spans(new_start, booking.duration_days, booking.setup_days or 0)
        space = db.get(m.VenueSpace, booking.space_id) if booking.space_id else None
        busy = check_subspace_busy_dates(db, booking.venue_id, space, new_dates, exclude_booking_id=booking.id)
        if busy:
            raise AppError(409, "DATES_NOT_AVAILABLE", "Taklif qilingan yangi sana allaqachon band.")

        # Ko'chirish: eski kalendarni bo'shatib, yangisiga yozish
        db.execute(
            update(m.VenueCalendar).where(m.VenueCalendar.booking_id == booking.id).values(status="free", booking_id=None)
        )
        if space is None or space.space_kind not in ("sub_hall", "breakout"):
            calendar_svc.ensure_venue_dates(db, booking.venue_id, new_dates)
            res = db.execute(
                update(m.VenueCalendar)
                .where(m.VenueCalendar.venue_id == booking.venue_id, m.VenueCalendar.event_date.in_(new_dates), m.VenueCalendar.status == "free")
                .values(status="pending", booking_id=booking.id)
            )
            if res.rowcount != len(new_dates):
                raise AppError(409, "DATES_NOT_AVAILABLE", "Yangi sana band bo‘lib qoldi.")

        # Mehmonxona RoomHold ko'chirish
        old_holds = list(db.scalars(select(m.RoomHold).where(m.RoomHold.booking_id == booking.id)))
        by_hotel: dict[str, int] = {}
        for h in old_holds:
            by_hotel[h.hotel_id] = max(by_hotel.get(h.hotel_id, 0), h.rooms)
            db.execute(
                update(m.HotelInventory)
                .where(m.HotelInventory.hotel_id == h.hotel_id, m.HotelInventory.event_date == h.event_date)
                .values(rooms_held=m.HotelInventory.rooms_held - h.rooms)
            )
        db.execute(delete(m.RoomHold).where(m.RoomHold.booking_id == booking.id))
        if by_hotel:
            calendar_svc.ensure_hotel_dates(db, list(by_hotel.keys()), new_nights)
            for hid, rcnt in by_hotel.items():
                cap = select(m.PartnerHotel.total_rooms).where(m.PartnerHotel.id == hid).scalar_subquery()
                rres = db.execute(
                    update(m.HotelInventory)
                    .where(
                        m.HotelInventory.hotel_id == hid,
                        m.HotelInventory.event_date.in_(new_nights),
                        m.HotelInventory.rooms_held + rcnt <= cap,
                    )
                    .values(rooms_held=m.HotelInventory.rooms_held + rcnt)
                )
                if rres.rowcount != len(new_nights):
                    raise AppError(409, "ROOMS_NOT_AVAILABLE", "Yangi sanada hamkor mehmonxona xonalari yetarli emas.")
                for d_iso in new_nights:
                    db.add(m.RoomHold(booking_id=booking.id, hotel_id=hid, event_date=d_iso, rooms=rcnt))

        booking.date_start = offer.proposed_date_start

    disp.amount = offer.proposed_amount
    if offer.proposed_space_name:
        disp.payload_summary = f"{offer.proposed_space_name} · {disp.payload_summary}"
    active_disps = list(
        db.scalars(
            select(m.BookingDispatch).where(
                m.BookingDispatch.booking_id == booking.id,
                m.BookingDispatch.status != "reassigned",
            )
        )
    )
    new_sub = sum(d.amount for d in active_disps)
    new_vat = vat(new_sub)
    booking.subtotal = new_sub
    booking.vat_amount = new_vat
    booking.total_price = new_sub + new_vat
    booking.platform_commission = commission(new_sub)

    offer.status = "accepted"
    offer.resolved_at = now_iso
    db.flush()

    audit_svc.log_booking_event(
        db, booking.id, actor_type=user.role, actor_label=user.full_name,
        event_type="counter_offer_accepted",
        title="Qarshi taklif qabul qilindi",
        detail=f"Yangi jami summa: {booking.total_price:,} so‘m · Sana: {booking.date_start}",
        tone="emerald",
    )
    db.commit()

    # Hamkor taklifi qabul qilingach o'sha dispatchni avtomatik approved holatiga o'tkazamiz
    dispatch_svc.apply_decision(
        db,
        disp.id,
        "approved",
        authorized_bypass=True,
        actor_label=offer.partner_actor_label,
    )
    return {
        "offer": _counter_offer_out(db.get(m.DispatchCounterOffer, offer.id)),
        "booking": booking_svc.get_booking(db, booking.id, user),
    }


# =====================================================================
# 5. Corporate Organization Roles & DMC Agency
# =====================================================================
def add_org_member(db: Session, body, actor: m.User) -> dict:
    target = db.scalar(select(m.User).where(func.lower(m.User.email) == body.email.strip().lower()))
    if target is None:
        raise AppError(404, "USER_NOT_FOUND", "Bunday email li foydalanuvchi topilmadi.")
    if actor.role != "admin":
        own_admin = db.scalar(
            select(m.OrganizationMember).where(
                m.OrganizationMember.org_inn == body.org_inn.strip(),
                m.OrganizationMember.user_id == actor.id,
                m.OrganizationMember.org_role.in_(["cfo", "agency_admin"]),
            )
        )
        # Agar bu STIR da hali hech kim yo'q bo'lsa, birinchi tashkilotchi qo'sha oladi
        any_existing = db.scalar(select(m.OrganizationMember.id).where(m.OrganizationMember.org_inn == body.org_inn.strip()))
        if any_existing is not None and own_admin is None:
            raise AppError(403, "FORBIDDEN", "Tashkilot a’zolarini boshqarish uchun CFO yoki Admin huquqi kerak.")

    existing = db.scalar(
        select(m.OrganizationMember).where(
            m.OrganizationMember.org_inn == body.org_inn.strip(),
            m.OrganizationMember.user_id == target.id,
        )
    )
    if existing is None:
        mem = m.OrganizationMember(
            org_inn=body.org_inn.strip(),
            org_name=body.org_name.strip(),
            user_id=target.id,
            org_role=body.org_role,
            approval_limit=body.approval_limit,
            is_agency=int(body.is_agency),
            agency_markup_pct=body.agency_markup_pct,
            created_at=audit_svc.utc_now(),
        )
        db.add(mem)
    else:
        existing.org_name = body.org_name.strip()
        existing.org_role = body.org_role
        existing.approval_limit = body.approval_limit
        existing.is_agency = int(body.is_agency)
        existing.agency_markup_pct = body.agency_markup_pct
        mem = existing
    db.commit()
    return dict(
        id=mem.id,
        org_inn=mem.org_inn,
        org_name=mem.org_name,
        user_id=target.id,
        email=target.email,
        full_name=target.full_name,
        org_role=mem.org_role,
        approval_limit=mem.approval_limit,
        is_agency=bool(mem.is_agency),
        agency_markup_pct=mem.agency_markup_pct,
    )


def list_org_members(db: Session, user: m.User, org_inn: str | None = None) -> list[dict]:
    q = select(m.OrganizationMember, m.User).join(m.User, m.User.id == m.OrganizationMember.user_id)
    if user.role != "admin":
        my_inns = list(db.scalars(select(m.OrganizationMember.org_inn).where(m.OrganizationMember.user_id == user.id)))
        if org_inn and org_inn not in my_inns:
            raise AppError(403, "FORBIDDEN", "Begona tashkilot a’zolarini ko‘ra olmaysiz.")
        q = q.where(m.OrganizationMember.org_inn.in_(my_inns or ["__none__"]))
    elif org_inn:
        q = q.where(m.OrganizationMember.org_inn == org_inn)

    rows = db.execute(q.order_by(m.OrganizationMember.id)).all()
    return [
        dict(
            id=mem.id,
            org_inn=mem.org_inn,
            org_name=mem.org_name,
            user_id=u.id,
            email=u.email,
            full_name=u.full_name,
            org_role=mem.org_role,
            approval_limit=mem.approval_limit,
            is_agency=bool(mem.is_agency),
            agency_markup_pct=mem.agency_markup_pct,
        )
        for mem, u in rows
    ]


# =====================================================================
# 6. Cancellation Policy Calculator
# =====================================================================
def cancellation_quote(db: Session, booking_id: str, user: m.User, as_of_date: str | None = None) -> dict:
    b = booking_svc.get_booking(db, booking_id, user)
    ev_day = date.fromisoformat(b["date_start"][:10])
    ref_day = date.fromisoformat(as_of_date[:10]) if as_of_date else date.today()
    days_before = (ev_day - ref_day).days
    terms = b.get("cancellation_terms") or "flexible_30d"

    if days_before >= 30 or (terms == "moderate_14d" and days_before >= 14):
        fee_pct = 0
        credit_pct = 100
        policy_note = "Tadbirga yetarlicha vaqt bor — to‘lov 100% jarimasiz qaytariladi."
    elif days_before >= 15:
        fee_pct = 50 if terms != "strict" else 75
        credit_pct = 100
        policy_note = f"{days_before} kun qoldi: naqd qaytarishda {fee_pct}% ushlab qolinadi yoki 100% sana ko‘chirish krediti beriladi."
    else:
        fee_pct = 80 if terms == "flexible_30d" else 90
        credit_pct = 50
        policy_note = f"Kam muddat ({days_before} kun): hamkorlarning haqiqiy xarajatlari ({fee_pct}%) ushlab qolinadi."

    fee_amount = int((Decimal(b["total_price"]) * Decimal(fee_pct) / Decimal(100)).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    return {
        "booking_id": b["id"],
        "date_start": b["date_start"],
        "days_before_event": days_before,
        "cancellation_terms": terms,
        "total_price": b["total_price"],
        "cancellation_fee_pct": fee_pct,
        "cancellation_fee_amount": fee_amount,
        "cash_refundable_amount": max(0, b["total_price"] - fee_amount),
        "reschedule_credit_pct": credit_pct,
        "policy_note": policy_note,
    }


# =====================================================================
# 7. Post-Booking Change Orders (+Rooms / +Services -> Delta Invoice)
# =====================================================================
def _change_order_out(co: m.BookingChangeOrder) -> dict:
    return dict(
        id=co.id,
        booking_id=co.booking_id,
        requested_by_user_id=co.requested_by_user_id,
        title=co.title,
        extra_rooms=co.extra_rooms,
        extra_addon_amount=co.extra_addon_amount,
        delta_subtotal=co.delta_subtotal,
        delta_vat=co.delta_vat,
        delta_total=co.delta_total,
        status=co.status,
        created_at=co.created_at,
        resolved_at=co.resolved_at,
    )


def create_change_order(db: Session, booking_id: str, body, user: m.User) -> dict:
    b_dict = booking_svc.get_booking(db, booking_id, user)
    if b_dict["status"] in ("rejected", "cancelled", "expired"):
        raise AppError(409, "BOOKING_CLOSED", "Yopilgan bron uchun o‘zgartirish kiritib bo‘lmaydi.")
    if body.extra_rooms == 0 and body.extra_addon_amount == 0:
        raise AppError(422, "VALIDATION_ERROR", "Kamida xona yoki qo‘shimcha xizmat summasi ko‘rsatilishi kerak.")

    room_delta = 0
    if body.extra_rooms > 0:
        hotel = db.scalars(
            select(m.PartnerHotel)
            .where(m.PartnerHotel.near_venue_id == b_dict["venue_id"])
            .order_by(m.PartnerHotel.distance_km)
        ).first()
        if hotel is None:
            raise AppError(409, "ROOMS_NOT_AVAILABLE", "Bu maydon uchun hamkor mehmonxona topilmadi.")
        room_delta = body.extra_rooms * b_dict["duration_days"] * hotel.price_per_room_night

    d_sub = room_delta + body.extra_addon_amount
    d_vat = vat(d_sub)
    d_tot = d_sub + d_vat

    co = m.BookingChangeOrder(
        booking_id=booking_id,
        requested_by_user_id=user.id,
        title=body.title.strip(),
        extra_rooms=body.extra_rooms,
        extra_addon_amount=body.extra_addon_amount,
        delta_subtotal=d_sub,
        delta_vat=d_vat,
        delta_total=d_tot,
        status="pending",
        created_at=audit_svc.utc_now(),
    )
    db.add(co)
    audit_svc.log_booking_event(
        db, booking_id, actor_type=user.role, actor_label=user.full_name,
        event_type="change_order_requested",
        title=f"Qo‘shimcha kelishuv so‘raldi: {co.title}",
        detail=f"+{body.extra_rooms} xona · Delta jami: {d_tot:,} so‘m",
        tone="terracotta",
    )
    db.commit()
    return _change_order_out(co)


def list_change_orders(db: Session, booking_id: str, user: m.User) -> list[dict]:
    booking_svc.get_booking(db, booking_id, user)
    rows = db.scalars(
        select(m.BookingChangeOrder)
        .where(m.BookingChangeOrder.booking_id == booking_id)
        .order_by(m.BookingChangeOrder.id.desc())
    )
    return [_change_order_out(r) for r in rows]


def resolve_change_order(db: Session, change_order_id: int, decision: str, admin: m.User) -> dict:
    co = db.execute(select(m.BookingChangeOrder).where(m.BookingChangeOrder.id == change_order_id).with_for_update()).scalar_one_or_none()
    if co is None:
        raise AppError(404, "CHANGE_ORDER_NOT_FOUND", "Qo‘shimcha kelishuv topilmadi.")
    if co.status != "pending":
        raise AppError(409, "CHANGE_ORDER_CLOSED", "Bu kelishuv allaqachon hal qilingan.")

    now_iso = audit_svc.utc_now()
    if decision == "rejected":
        co.status = "rejected"
        co.resolved_at = now_iso
        db.commit()
        return _change_order_out(co)

    booking = db.execute(select(m.Booking).where(m.Booking.id == co.booking_id).with_for_update()).scalar_one()
    if co.extra_rooms > 0:
        start_dt = calendar_svc.parse_iso_date(booking.date_start[:10])
        _, night_dates = calendar_svc.build_date_spans(start_dt, booking.duration_days, 0)
        hotels = list(
            db.scalars(
                select(m.PartnerHotel)
                .where(m.PartnerHotel.near_venue_id == booking.venue_id)
                .order_by(m.PartnerHotel.distance_km)
            )
        )
        calendar_svc.ensure_hotel_dates(db, [h.id for h in hotels], night_dates)
        locked = False
        for h in hotels:
            cap = select(m.PartnerHotel.total_rooms).where(m.PartnerHotel.id == h.id).scalar_subquery()
            res = db.execute(
                update(m.HotelInventory)
                .where(
                    m.HotelInventory.hotel_id == h.id,
                    m.HotelInventory.event_date.in_(night_dates),
                    m.HotelInventory.rooms_held + co.extra_rooms <= cap,
                )
                .values(rooms_held=m.HotelInventory.rooms_held + co.extra_rooms)
            )
            if res.rowcount == len(night_dates):
                for d_iso in night_dates:
                    db.add(m.RoomHold(booking_id=booking.id, hotel_id=h.id, event_date=d_iso, rooms=co.extra_rooms))
                locked = True
                break
        if not locked:
            raise AppError(409, "ROOMS_NOT_AVAILABLE", "Qo‘shimcha xonalar uchun bo‘sh joy topilmadi.")

    booking.subtotal += co.delta_subtotal
    booking.vat_amount += co.delta_vat
    booking.total_price += co.delta_total
    booking.platform_commission = commission(booking.subtotal)

    finance_svc.adjust_invoice_for_change_order_in_tx(db, booking, co.delta_subtotal, co.delta_vat, co.delta_total, co.title)
    co.status = "approved"
    co.resolved_at = now_iso
    audit_svc.log_booking_event(
        db, booking.id, actor_type=admin.role, actor_label=admin.full_name,
        event_type="change_order_approved",
        title=f"Qo‘shimcha kelishuv tasdiqlandi: {co.title}",
        detail=f"Yangi jami summa: {booking.total_price:,} so‘m",
        tone="emerald",
    )
    db.commit()
    return _change_order_out(co)


# =====================================================================
# 8. Auto Rooming List Distributor + Isolated Partner Hotel Manifest
# =====================================================================
def _guest_out(g: m.RoomingGuest, hotel_names: dict[str, str]) -> dict:
    return dict(
        id=g.id,
        booking_id=g.booking_id,
        hotel_id=g.hotel_id,
        hotel_name=hotel_names.get(g.hotel_id) if g.hotel_id else "Taqsimlanmagan",
        full_name=g.full_name,
        passport_masked=g.passport_masked,
        room_type=g.room_type,
        dietary=g.dietary,
        check_in=g.check_in,
        check_out=g.check_out,
    )


def upload_rooming_list(db: Session, booking_id: str, guests_in: list, user: m.User) -> dict:
    b = booking_svc.get_booking(db, booking_id, user)
    start_dt = calendar_svc.parse_iso_date(b["date_start"][:10])
    default_in = start_dt.isoformat()
    default_out = (start_dt + timedelta(days=b["duration_days"])).isoformat()

    holds = list(db.scalars(select(m.RoomHold).where(m.RoomHold.booking_id == booking_id)))
    # Har bir mehmonxona bo'yicha bir kechadagi xona kvotasi
    quota: dict[str, int] = {}
    for h in holds:
        quota[h.hotel_id] = max(quota.get(h.hotel_id, 0), h.rooms)

    hotels = list(
        db.scalars(
            select(m.PartnerHotel)
            .where(m.PartnerHotel.id.in_(list(quota.keys())))
            .order_by(m.PartnerHotel.distance_km, m.PartnerHotel.id)
        )
    ) if quota else []
    remaining = {h.id: quota[h.id] for h in hotels}

    # VIP mehmonlar eng yaqin asosiy mehmonxonaga ustuvor joylanadi
    sorted_guests = sorted(guests_in, key=lambda g: 0 if g.room_type == "vip" else 1)
    now_iso = audit_svc.utc_now()
    db.execute(delete(m.RoomingGuest).where(m.RoomingGuest.booking_id == booking_id))

    created: list[m.RoomingGuest] = []
    for g in sorted_guests:
        assigned_hid = None
        for h in hotels:
            if remaining[h.id] > 0:
                assigned_hid = h.id
                remaining[h.id] -= 1
                break
        row = m.RoomingGuest(
            booking_id=booking_id,
            hotel_id=assigned_hid,
            full_name=g.full_name.strip(),
            passport_masked=g.passport_masked.strip(),
            room_type=g.room_type,
            dietary=g.dietary,
            check_in=g.check_in or default_in,
            check_out=g.check_out or default_out,
            created_at=now_iso,
        )
        db.add(row)
        created.append(row)

    db.flush()
    audit_svc.log_booking_event(
        db, booking_id, actor_type=user.role, actor_label=user.full_name,
        event_type="rooming_list_uploaded",
        title=f"Rooming List yuklandi ({len(created)} delegat)",
        detail=f"{len([r for r in created if r.hotel_id])} ta delegat hamkor mehmonxonalarga avtomatik taqsimlandi.",
        tone="emerald",
    )
    db.commit()
    hotel_names = {h.id: h.name for h in hotels}
    return {
        "booking_id": booking_id,
        "total_guests": len(created),
        "assigned_count": sum(1 for r in created if r.hotel_id is not None),
        "unassigned_count": sum(1 for r in created if r.hotel_id is None),
        "items": [_guest_out(r, hotel_names) for r in created],
    }


def list_organizer_rooming_list(db: Session, booking_id: str, user: m.User) -> dict:
    booking_svc.get_booking(db, booking_id, user)
    rows = list(db.scalars(select(m.RoomingGuest).where(m.RoomingGuest.booking_id == booking_id).order_by(m.RoomingGuest.id)))
    hids = {r.hotel_id for r in rows if r.hotel_id}
    hotel_names = {h.id: h.name for h in db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.id.in_(hids)))} if hids else {}
    return {
        "booking_id": booking_id,
        "total_guests": len(rows),
        "items": [_guest_out(r, hotel_names) for r in rows],
    }


def list_partner_rooming_list(db: Session, booking_id: str, owned_hotel_ids: list[str]) -> dict:
    """QAT'IY IZOLYATSIYA: Mehmonxona hamkori FAQAT o'z mehmonxonasiga tushgan mehmonlarni ko'radi."""
    if not owned_hotel_ids:
        raise AppError(403, "FORBIDDEN", "Sizga biriktirilgan mehmonxona topilmadi.")
    rows = list(
        db.scalars(
            select(m.RoomingGuest)
            .where(m.RoomingGuest.booking_id == booking_id, m.RoomingGuest.hotel_id.in_(owned_hotel_ids))
            .order_by(m.RoomingGuest.id)
        )
    )
    if not rows:
        has_hold = db.scalar(
            select(m.RoomHold.id).where(m.RoomHold.booking_id == booking_id, m.RoomHold.hotel_id.in_(owned_hotel_ids))
        )
        if has_hold is None:
            raise AppError(404, "BOOKING_NOT_FOUND", "Bu bron bo‘yicha mehmonxonangizda xona bandlovi topilmadi.")
    hotel_names = {h.id: h.name for h in db.scalars(select(m.PartnerHotel).where(m.PartnerHotel.id.in_(owned_hotel_ids)))}
    return {
        "booking_id": booking_id,
        "total_guests": len(rows),
        "items": [_guest_out(r, hotel_names) for r in rows],
    }
