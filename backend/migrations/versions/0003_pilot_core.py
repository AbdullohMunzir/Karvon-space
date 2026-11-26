"""pilot core: partner memberships, real booking lifecycle, audit events, notifications

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-23 14:45:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    # 1. Users: company requisites + 3-role constraint ('organizer','partner','admin')
    op.add_column("users", sa.Column("org_name", sa.String(length=200), nullable=True))
    op.add_column("users", sa.Column("org_inn", sa.String(length=20), nullable=True))
    op.add_column("users", sa.Column("phone", sa.String(length=40), nullable=True))
    if is_pg:
        op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check")
        op.create_check_constraint("ck_users_role", "users", "role IN ('organizer','partner','admin')")

    # 2. Partner memberships (strict web partner ownership)
    op.create_table(
        "partner_memberships",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("entity_kind", sa.String(length=16), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.CheckConstraint("entity_kind IN ('venue','hotel','addon')", name="ck_partner_memberships_kind"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "entity_kind", "entity_id", name="uq_partner_membership"),
    )
    op.create_index("ix_partner_memberships_user", "partner_memberships", ["user_id"], unique=False)
    op.create_index(
        "ix_partner_memberships_entity", "partner_memberships", ["entity_kind", "entity_id"], unique=False
    )

    # 3. Bookings: event metadata, SLA expiry, cancellation fields, expanded status check
    op.add_column("bookings", sa.Column("event_title", sa.String(length=200), nullable=True))
    op.add_column("bookings", sa.Column("delegates", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("bookings", sa.Column("expires_at", sa.String(), nullable=True))
    op.add_column("bookings", sa.Column("cancelled_at", sa.String(), nullable=True))
    op.add_column("bookings", sa.Column("cancel_reason", sa.String(length=300), nullable=True))
    op.create_index("ix_bookings_status_expires", "bookings", ["status", "expires_at"], unique=False)
    if is_pg:
        op.execute("ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check")
        op.create_check_constraint(
            "ck_bookings_status",
            "bookings",
            "status IN ('pending','approved','partial','rejected','cancelled','expired')",
        )

    # 4. Booking dispatches: hotel & stop venue tracking for hotel fallback + multi-city routes
    op.add_column("booking_dispatches", sa.Column("venue_id", sa.String(), nullable=True))
    op.add_column("booking_dispatches", sa.Column("source_hotel_id", sa.String(), nullable=True))

    # 5. Booking audit events (timeline)
    op.create_table(
        "booking_events",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("booking_id", sa.String(), nullable=False),
        sa.Column("actor_type", sa.String(length=20), nullable=False),
        sa.Column("actor_label", sa.String(length=140), nullable=False),
        sa.Column("event_type", sa.String(length=48), nullable=False),
        sa.Column("title", sa.String(length=220), nullable=False),
        sa.Column("detail", sa.Text(), nullable=False),
        sa.Column("tone", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_booking_events_booking", "booking_events", ["booking_id"], unique=False)

    # 6. User notifications
    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("booking_id", sa.String(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("tone", sa.String(length=20), nullable=False),
        sa.Column("is_read", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(["booking_id"], ["bookings.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_notifications_user_read", "notifications", ["user_id", "is_read"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    op.drop_index("ix_notifications_user_read", table_name="notifications")
    op.drop_table("notifications")
    op.drop_index("ix_booking_events_booking", table_name="booking_events")
    op.drop_table("booking_events")
    op.drop_column("booking_dispatches", "source_hotel_id")
    op.drop_column("booking_dispatches", "venue_id")
    if is_pg:
        op.drop_constraint("ck_bookings_status", "bookings", type_="check")
        op.create_check_constraint(
            "bookings_status_check", "bookings", "status IN ('pending','approved','partial','rejected')"
        )
    op.drop_index("ix_bookings_status_expires", table_name="bookings")
    op.drop_column("bookings", "cancel_reason")
    op.drop_column("bookings", "cancelled_at")
    op.drop_column("bookings", "expires_at")
    op.drop_column("bookings", "delegates")
    op.drop_column("bookings", "event_title")
    op.drop_index("ix_partner_memberships_entity", table_name="partner_memberships")
    op.drop_index("ix_partner_memberships_user", table_name="partner_memberships")
    op.drop_table("partner_memberships")
    if is_pg:
        op.drop_constraint("ck_users_role", "users", type_="check")
        op.create_check_constraint("users_role_check", "users", "role IN ('organizer','admin')")
    op.drop_column("users", "phone")
    op.drop_column("users", "org_inn")
    op.drop_column("users", "org_name")
