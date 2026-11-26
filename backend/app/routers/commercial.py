"""Commercial V1.0 API routeri:
- Bo'linadigan ichki zallar (Sub-Spaces) + texnik pasport + o'tirish matritsasi
- Moslashuvchan narx qoidalari (mavsumiy, ko'p kunlik, minimum F&B)
- STIR (INN) avtomatik to'ldirish reestri
- 2-4 zal taqqoslash takliflari (Proposals) + ro'yxatdan o'tmagan CFO share-link qarori + 1-click bron
- Hamkor Qarshi Taklifi (Counter-Offer) va atomik sana/narx yangilash
- Korporativ tashkilot rollari (Planner / Legal / CFO) va DMC Agency rejimi
- Bosqichli to'lovlar (30/50/20 Milestones), Change-Order (+xona/+xizmat), Cancellation Quote & Rooming List
"""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import models as m
from ..auth import PartnerActor, current_user, partner_actor, partner_owned_entities, require_admin, require_organizer_or_admin
from ..database import get_db
from ..errors import AppError
from ..schemas import (
    ChangeOrderCreate,
    ChangeOrderResolve,
    CounterOfferCreate,
    CounterOfferRespond,
    OrgMemberCreate,
    ProposalConvertRequest,
    ProposalCreate,
    PublicProposalDecide,
    RoomingListUpload,
    VenuePricingRuleCreate,
    VenueSpaceCreate,
)
from ..services import commercial_svc, finance_svc
from .partner import _owned_dispatch_query

router = APIRouter(prefix="/api")


# =====================================================================
# 1. Venue Sub-Spaces, Technical Specs & Pricing Rules
# =====================================================================
@router.get("/venues/{venue_id}/spaces")
def list_venue_spaces(venue_id: str, db: Session = Depends(get_db)):
    return {"items": commercial_svc.list_venue_spaces(db, venue_id)}


@router.post("/admin/venues/{venue_id}/spaces", status_code=201)
def admin_create_venue_space(
    venue_id: str,
    body: VenueSpaceCreate,
    db: Session = Depends(get_db),
    _admin: m.User = Depends(require_admin),
):
    return commercial_svc.create_venue_space(db, venue_id, body)


@router.get("/venues/{venue_id}/pricing-rules")
def list_venue_pricing_rules(venue_id: str, db: Session = Depends(get_db)):
    return {"items": commercial_svc.list_pricing_rules(db, venue_id)}


@router.post("/admin/venues/{venue_id}/pricing-rules", status_code=201)
def admin_create_pricing_rule(
    venue_id: str,
    body: VenuePricingRuleCreate,
    db: Session = Depends(get_db),
    _admin: m.User = Depends(require_admin),
):
    return commercial_svc.create_pricing_rule(db, venue_id, body)


# =====================================================================
# 2. STIR (INN) Auto-Lookup Registry
# =====================================================================
@router.get("/registry/inn/{inn}")
def registry_inn_lookup(
    inn: str,
    db: Session = Depends(get_db),
    _user: m.User = Depends(current_user),
):
    return commercial_svc.lookup_inn(db, inn)


# =====================================================================
# 3. Proposals (Compare 2-4 Venues) & Public CFO Share-Link
# =====================================================================
@router.post("/proposals", status_code=201)
def create_proposal(
    body: ProposalCreate,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.create_proposal(db, body, user)


@router.get("/proposals")
def list_proposals(
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return {"items": commercial_svc.list_proposals(db, user)}


@router.get("/proposals/{proposal_id}")
def get_proposal(
    proposal_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.get_proposal(db, proposal_id, user)


@router.post("/proposals/{proposal_id}/share")
def share_proposal(
    proposal_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.share_proposal(db, proposal_id, user)


@router.post("/proposals/{proposal_id}/convert-booking", status_code=201)
def convert_proposal_to_booking(
    proposal_id: str,
    body: ProposalConvertRequest,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.convert_proposal_to_booking(
        db,
        proposal_id,
        user,
        option_id=body.option_id,
        hold_type=body.hold_type,
    )


@router.get("/public/proposals/{share_token}")
def public_get_proposal(share_token: str, db: Session = Depends(get_db)):
    """Ro'yxatdan o'tmagan CFO / Rahbariyat uchun board-ready taqqoslash sahifasi (komissiyasiz)."""
    return commercial_svc.get_public_proposal(db, share_token)


@router.post("/public/proposals/{share_token}/decide")
def public_decide_proposal(share_token: str, body: PublicProposalDecide, db: Session = Depends(get_db)):
    return commercial_svc.decide_public_proposal(db, share_token, body)


# =====================================================================
# 4. Partner Counter-Offers & Atomic Date/Price Negotiation
# =====================================================================
@router.post("/partner/dispatches/{dispatch_id}/counter-offer", status_code=201)
def partner_create_counter_offer(
    dispatch_id: str,
    body: CounterOfferCreate,
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    owned = db.scalar(_owned_dispatch_query(db, actor).where(m.BookingDispatch.id == dispatch_id))
    if owned is None:
        raise AppError(404, "DISPATCH_NOT_FOUND", "Buyurtma topilmadi.")
    return commercial_svc.create_counter_offer(
        db,
        owned,
        actor_label=actor.display_name,
        proposed_date_start=body.proposed_date_start,
        proposed_space_name=body.proposed_space_name,
        proposed_amount=body.proposed_amount,
        note=body.note,
    )


@router.get("/bookings/{booking_id}/counter-offers")
def organizer_list_counter_offers(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return {"items": commercial_svc.list_booking_counter_offers(db, booking_id, user)}


@router.post("/bookings/{booking_id}/counter-offers/{offer_id}/respond")
def organizer_respond_counter_offer(
    booking_id: str,
    offer_id: int,
    body: CounterOfferRespond,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.respond_counter_offer(db, booking_id, offer_id, user, body.action)


# =====================================================================
# 5. Corporate Organization Roles, Approval Limits & Agency Workspace
# =====================================================================
@router.get("/organization/members")
def list_org_members(
    org_inn: str | None = Query(None, max_length=20),
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return {"items": commercial_svc.list_org_members(db, user, org_inn=org_inn)}


@router.post("/organization/members", status_code=201)
def add_org_member(
    body: OrgMemberCreate,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.add_org_member(db, body, user)


# =====================================================================
# 6. Cancellation Policy Calculator, Payment Milestones, Change Orders, Rooming List
# =====================================================================
@router.get("/bookings/{booking_id}/cancellation-quote")
def get_cancellation_quote(
    booking_id: str,
    as_of_date: str | None = Query(None, max_length=10),
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.cancellation_quote(db, booking_id, user, as_of_date=as_of_date)


@router.get("/invoices/{invoice_id}/milestones")
def list_invoice_milestones(
    invoice_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return {"items": finance_svc.list_invoice_milestones(db, invoice_id, user)}


@router.post("/bookings/{booking_id}/change-orders", status_code=201)
def create_change_order(
    booking_id: str,
    body: ChangeOrderCreate,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.create_change_order(db, booking_id, body, user)


@router.get("/bookings/{booking_id}/change-orders")
def list_change_orders(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return {"items": commercial_svc.list_change_orders(db, booking_id, user)}


@router.post("/admin/change-orders/{change_order_id}/resolve")
def resolve_change_order(
    change_order_id: int,
    body: ChangeOrderResolve,
    db: Session = Depends(get_db),
    admin: m.User = Depends(require_admin),
):
    return commercial_svc.resolve_change_order(db, change_order_id, body.decision, admin)


@router.post("/bookings/{booking_id}/rooming-list", status_code=201)
def upload_rooming_list(
    booking_id: str,
    body: RoomingListUpload,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.upload_rooming_list(db, booking_id, body.guests, user)


@router.get("/bookings/{booking_id}/rooming-list")
def organizer_rooming_list(
    booking_id: str,
    db: Session = Depends(get_db),
    user: m.User = Depends(require_organizer_or_admin),
):
    return commercial_svc.list_organizer_rooming_list(db, booking_id, user)


@router.get("/partner/bookings/{booking_id}/rooming-list")
def partner_rooming_list(
    booking_id: str,
    actor: PartnerActor = Depends(partner_actor),
    db: Session = Depends(get_db),
):
    """QAT'IY IZOLYATSIYA: Mehmonxona hamkori faqat o'z mehmonxonasiga tushgan mehmonlarni oladi."""
    owned_hotels = [e["id"] for e in partner_owned_entities(db, actor) if e["kind"] == "hotel"]
    return commercial_svc.list_partner_rooming_list(db, booking_id, owned_hotels)
