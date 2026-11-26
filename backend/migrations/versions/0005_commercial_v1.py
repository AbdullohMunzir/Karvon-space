"""commercial v1: venue spaces, pricing rules, proposals & CFO share links, counter-offers,
corporate org roles, payment milestones, change orders, rooming lists, booking hold_type/terms

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-23 16:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005"
down_revision: Union[str, Sequence[str], None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BigInt = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.add_column("bookings", sa.Column("hold_type", sa.String(length=20), nullable=False, server_default="standard"))
    op.add_column("bookings", sa.Column("space_id", sa.String(length=64), nullable=True))
    op.add_column("bookings", sa.Column("pricing_rule_note", sa.String(length=200), nullable=True))
    op.add_column(
        "bookings",
        sa.Column("cancellation_terms", sa.String(length=40), nullable=False, server_default="flexible_30d"),
    )

    op.create_table(
        "venue_spaces",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("venue_id", sa.String(), nullable=False),
        sa.Column("parent_space_id", sa.String(length=64), nullable=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("space_kind", sa.String(length=24), nullable=False, server_default="hall"),
        sa.Column("theater_cap", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("classroom_cap", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("u_shape_cap", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("banquet_cap", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cocktail_cap", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("area_sqm", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ceiling_height_m", sa.Float(), nullable=False, server_default="4.5"),
        sa.Column("max_kw", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("freight_door_cm", sa.String(length=40), nullable=False, server_default="220x240"),
        sa.Column("wifi_mbps", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("parking_spots", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("halal_certified", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("price_per_day", BigInt, nullable=False),
        sa.Column("half_day_price", BigInt, nullable=False, server_default="0"),
        sa.Column("minimum_spend_fb", BigInt, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("space_kind IN ('hall','sub_hall','breakout','pavilion','outdoor')", name="ck_venue_spaces_kind"),
        sa.ForeignKeyConstraint(["venue_id"], ["venues.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_venue_spaces_venue", "venue_spaces", ["venue_id"], unique=False)

    op.create_table(
        "venue_pricing_rules",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("venue_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("rule_type", sa.String(length=32), nullable=False),
        sa.Column("date_from", sa.String(length=10), nullable=True),
        sa.Column("date_to", sa.String(length=10), nullable=True),
        sa.Column("min_days", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("multiplier", sa.Float(), nullable=False, server_default="1.0"),
        sa.Column("fixed_override", BigInt, nullable=True),
        sa.Column("minimum_spend_amount", BigInt, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint(
            "rule_type IN ('seasonal','multi_day_discount','hot_date','minimum_spend','night_setup')",
            name="ck_pricing_rules_type",
        ),
        sa.ForeignKeyConstraint(["venue_id"], ["venues.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pricing_rules_venue", "venue_pricing_rules", ["venue_id"], unique=False)

    op.create_table(
        "proposals",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("share_token", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("org_name", sa.String(length=200), nullable=False),
        sa.Column("org_inn", sa.String(length=20), nullable=False),
        sa.Column("event_format", sa.String(length=60), nullable=False, server_default="Konferensiya & Forum"),
        sa.Column("delegates", sa.Integer(), nullable=False, server_default="100"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="draft"),
        sa.Column("selected_option_id", sa.Integer(), nullable=True),
        sa.Column("cfo_name", sa.String(length=120), nullable=True),
        sa.Column("cfo_decision_note", sa.String(length=400), nullable=True),
        sa.Column("decided_at", sa.String(), nullable=True),
        sa.Column("converted_booking_id", sa.String(), nullable=True),
        sa.Column("expires_at", sa.String(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint(
            "status IN ('draft','shared','approved','changes_requested','converted','expired')",
            name="ck_proposals_status",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("share_token"),
    )
    op.create_index("ix_proposals_user", "proposals", ["user_id"], unique=False)

    op.create_table(
        "proposal_options",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("proposal_id", sa.String(length=40), nullable=False),
        sa.Column("venue_id", sa.String(), nullable=False),
        sa.Column("space_id", sa.String(length=64), nullable=True),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("date_start", sa.String(length=10), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("setup_days", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("required_rooms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("subtotal", BigInt, nullable=False),
        sa.Column("vat_amount", BigInt, nullable=False),
        sa.Column("total_price", BigInt, nullable=False),
        sa.Column("per_delegate_cost", BigInt, nullable=False, server_default="0"),
        sa.Column("snapshot_json", sa.Text(), nullable=False, server_default="{}"),
        sa.ForeignKeyConstraint(["proposal_id"], ["proposals.id"]),
        sa.ForeignKeyConstraint(["venue_id"], ["venues.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_proposal_options_prop", "proposal_options", ["proposal_id"], unique=False)

    op.create_table(
        "dispatch_counter_offers",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("dispatch_id", sa.String(), nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("partner_actor_label", sa.String(length=120), nullable=False),
        sa.Column("proposed_date_start", sa.String(length=10), nullable=True),
        sa.Column("proposed_space_name", sa.String(length=160), nullable=True),
        sa.Column("proposed_amount", BigInt, nullable=False),
        sa.Column("note", sa.String(length=400), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("resolved_at", sa.String(), nullable=True),
        sa.CheckConstraint("status IN ('pending','accepted','declined')", name="ck_counter_offers_status"),
        sa.CheckConstraint("proposed_amount > 0", name="ck_counter_offers_amount"),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["dispatch_id"], ["booking_dispatches.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_counter_offers_booking", "dispatch_counter_offers", ["booking_id"], unique=False)
    op.create_index("ix_counter_offers_dispatch", "dispatch_counter_offers", ["dispatch_id"], unique=False)

    op.create_table(
        "organization_members",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("org_inn", sa.String(length=20), nullable=False),
        sa.Column("org_name", sa.String(length=200), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("org_role", sa.String(length=24), nullable=False),
        sa.Column("approval_limit", BigInt, nullable=False, server_default="0"),
        sa.Column("is_agency", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("agency_markup_pct", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint(
            "org_role IN ('planner','legal','cfo','accountant','agency_admin')",
            name="ck_org_members_role",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_inn", "user_id", name="uq_org_member_user"),
    )
    op.create_index("ix_org_members_inn", "organization_members", ["org_inn"], unique=False)
    op.create_index("ix_org_members_user", "organization_members", ["user_id"], unique=False)

    op.create_table(
        "payment_milestones",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("invoice_id", sa.String(length=40), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("percent", sa.Integer(), nullable=False),
        sa.Column("amount", BigInt, nullable=False),
        sa.Column("due_at", sa.String(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("paid_at", sa.String(), nullable=True),
        sa.CheckConstraint("status IN ('pending','paid','waived')", name="ck_milestones_status"),
        sa.CheckConstraint("amount >= 0 AND percent >= 0 AND percent <= 100", name="ck_milestones_bounds"),
        sa.ForeignKeyConstraint(["invoice_id"], ["invoices.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("invoice_id", "seq", name="uq_milestone_invoice_seq"),
    )
    op.create_index("ix_milestones_invoice", "payment_milestones", ["invoice_id"], unique=False)

    op.create_table(
        "booking_change_orders",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("requested_by_user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("extra_rooms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("extra_addon_amount", BigInt, nullable=False, server_default="0"),
        sa.Column("delta_subtotal", BigInt, nullable=False),
        sa.Column("delta_vat", BigInt, nullable=False),
        sa.Column("delta_total", BigInt, nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("resolved_at", sa.String(), nullable=True),
        sa.CheckConstraint("status IN ('pending','approved','rejected')", name="ck_change_orders_status"),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["requested_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_change_orders_booking", "booking_change_orders", ["booking_id"], unique=False)

    op.create_table(
        "rooming_guests",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("hotel_id", sa.String(), nullable=True),
        sa.Column("full_name", sa.String(length=160), nullable=False),
        sa.Column("passport_masked", sa.String(length=40), nullable=False, server_default=""),
        sa.Column("room_type", sa.String(length=20), nullable=False, server_default="single"),
        sa.Column("dietary", sa.String(length=30), nullable=False, server_default="standard"),
        sa.Column("check_in", sa.String(length=10), nullable=False),
        sa.Column("check_out", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("room_type IN ('single','twin','vip')", name="ck_rooming_type"),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["hotel_id"], ["partner_hotels.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rooming_booking", "rooming_guests", ["booking_id"], unique=False)
    op.create_index("ix_rooming_hotel", "rooming_guests", ["hotel_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_rooming_hotel", table_name="rooming_guests")
    op.drop_index("ix_rooming_booking", table_name="rooming_guests")
    op.drop_table("rooming_guests")
    op.drop_index("ix_change_orders_booking", table_name="booking_change_orders")
    op.drop_table("booking_change_orders")
    op.drop_index("ix_milestones_invoice", table_name="payment_milestones")
    op.drop_table("payment_milestones")
    op.drop_index("ix_org_members_user", table_name="organization_members")
    op.drop_index("ix_org_members_inn", table_name="organization_members")
    op.drop_table("organization_members")
    op.drop_index("ix_counter_offers_dispatch", table_name="dispatch_counter_offers")
    op.drop_index("ix_counter_offers_booking", table_name="dispatch_counter_offers")
    op.drop_table("dispatch_counter_offers")
    op.drop_index("ix_proposal_options_prop", table_name="proposal_options")
    op.drop_table("proposal_options")
    op.drop_index("ix_proposals_user", table_name="proposals")
    op.drop_table("proposals")
    op.drop_index("ix_pricing_rules_venue", table_name="venue_pricing_rules")
    op.drop_table("venue_pricing_rules")
    op.drop_index("ix_venue_spaces_venue", table_name="venue_spaces")
    op.drop_table("venue_spaces")
    op.drop_column("bookings", "cancellation_terms")
    op.drop_column("bookings", "pricing_rule_note")
    op.drop_column("bookings", "space_id")
    op.drop_column("bookings", "hold_type")
