"""production core: invoices, payments, partner payouts, venue media, partner onboarding, password resets, token revocation

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-23 15:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BigInt = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.add_column("users", sa.Column("token_version", sa.Integer(), nullable=False, server_default="1"))

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("org_name", sa.String(length=200), nullable=False),
        sa.Column("org_inn", sa.String(length=20), nullable=False),
        sa.Column("subtotal", BigInt, nullable=False),
        sa.Column("vat_amount", BigInt, nullable=False),
        sa.Column("total_amount", BigInt, nullable=False),
        sa.Column("paid_amount", BigInt, nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="issued"),
        sa.Column("due_at", sa.String(), nullable=False),
        sa.Column("paid_at", sa.String(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint(
            "status IN ('issued','partially_paid','paid','cancelled','refunded')",
            name="ck_invoices_status",
        ),
        sa.CheckConstraint("paid_amount >= 0 AND paid_amount <= total_amount", name="ck_invoices_paid_bounds"),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("booking_id"),
    )
    op.create_index("ix_invoices_user", "invoices", ["user_id"], unique=False)
    op.create_index("ix_invoices_status", "invoices", ["status"], unique=False)

    op.create_table(
        "payments",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("invoice_id", sa.String(length=40), nullable=False),
        sa.Column("provider", sa.String(length=24), nullable=False),
        sa.Column("external_ref", sa.String(length=128), nullable=False),
        sa.Column("amount", BigInt, nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="succeeded"),
        sa.Column("recorded_by_user_id", sa.Integer(), nullable=True),
        sa.Column("note", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("provider IN ('bank_transfer','payme','click','uzum')", name="ck_payments_provider"),
        sa.CheckConstraint("status IN ('succeeded','refunded','failed')", name="ck_payments_status"),
        sa.CheckConstraint("amount > 0", name="ck_payments_amount"),
        sa.ForeignKeyConstraint(["invoice_id"], ["invoices.id"]),
        sa.ForeignKeyConstraint(["recorded_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("external_ref"),
    )
    op.create_index("ix_payments_invoice", "payments", ["invoice_id"], unique=False)

    op.create_table(
        "partner_payouts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("dispatch_id", sa.String(), nullable=False),
        sa.Column("vendor_type", sa.String(length=24), nullable=False),
        sa.Column("vendor_name", sa.String(length=200), nullable=False),
        sa.Column("gross_amount", BigInt, nullable=False),
        sa.Column("commission_rate", sa.Float(), nullable=False, server_default="0.08"),
        sa.Column("commission_amount", BigInt, nullable=False),
        sa.Column("net_amount", BigInt, nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("payment_ref", sa.String(length=128), nullable=True),
        sa.Column("paid_at", sa.String(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("status IN ('pending','scheduled','paid')", name="ck_payouts_status"),
        sa.CheckConstraint(
            "gross_amount >= 0 AND commission_amount >= 0 AND net_amount >= 0", name="ck_payouts_amounts"
        ),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["dispatch_id"], ["booking_dispatches.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("dispatch_id"),
    )
    op.create_index("ix_payouts_booking", "partner_payouts", ["booking_id"], unique=False)
    op.create_index("ix_payouts_status", "partner_payouts", ["status"], unique=False)

    op.create_table(
        "venue_media",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("venue_id", sa.String(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False, server_default="photo"),
        sa.Column("title", sa.String(length=160), nullable=False, server_default=""),
        sa.Column("file_key", sa.String(length=255), nullable=False),
        sa.Column("url", sa.String(length=300), nullable=False),
        sa.Column("content_type", sa.String(length=80), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_cover", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("kind IN ('photo','floorplan','brochure')", name="ck_venue_media_kind"),
        sa.ForeignKeyConstraint(["venue_id"], ["venues.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("file_key"),
    )
    op.create_index("ix_venue_media_venue", "venue_media", ["venue_id"], unique=False)

    op.create_table(
        "partner_applications",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("applicant_name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("phone", sa.String(length=40), nullable=False),
        sa.Column("company_name", sa.String(length=200), nullable=False),
        sa.Column("org_inn", sa.String(length=20), nullable=False),
        sa.Column("entity_kind", sa.String(length=16), nullable=False),
        sa.Column("region_key", sa.String(), nullable=False),
        sa.Column("city", sa.String(length=80), nullable=False),
        sa.Column("entity_name", sa.String(length=200), nullable=False),
        sa.Column("capacity", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("base_rooms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("price_per_day", BigInt, nullable=False, server_default="0"),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("reviewed_by_user_id", sa.Integer(), nullable=True),
        sa.Column("review_note", sa.String(length=300), nullable=True),
        sa.Column("created_entity_id", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("reviewed_at", sa.String(), nullable=True),
        sa.CheckConstraint("entity_kind IN ('venue','hotel','addon')", name="ck_partner_apps_kind"),
        sa.CheckConstraint("status IN ('pending','approved','rejected')", name="ck_partner_apps_status"),
        sa.ForeignKeyConstraint(["region_key"], ["regions.key"]),
        sa.ForeignKeyConstraint(["reviewed_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_partner_apps_status", "partner_applications", ["status"], unique=False)

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.String(), nullable=False),
        sa.Column("used_at", sa.String(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_reset_tokens_user", "password_reset_tokens", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_reset_tokens_user", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")
    op.drop_index("ix_partner_apps_status", table_name="partner_applications")
    op.drop_table("partner_applications")
    op.drop_index("ix_venue_media_venue", table_name="venue_media")
    op.drop_table("venue_media")
    op.drop_index("ix_payouts_status", table_name="partner_payouts")
    op.drop_index("ix_payouts_booking", table_name="partner_payouts")
    op.drop_table("partner_payouts")
    op.drop_index("ix_payments_invoice", table_name="payments")
    op.drop_table("payments")
    op.drop_index("ix_invoices_status", table_name="invoices")
    op.drop_index("ix_invoices_user", table_name="invoices")
    op.drop_table("invoices")
    op.drop_column("users", "token_version")
