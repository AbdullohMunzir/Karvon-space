"""volunteers & polygraphy booking fields, service_partners table, dispatch vendor types

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-26 19:20:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008"
down_revision: Union[str, Sequence[str], None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BigInt = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    op.add_column("bookings", sa.Column("volunteers_count", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("bookings", sa.Column("polygraphy_json", sa.Text(), nullable=True))

    op.create_table(
        "service_partners",
        sa.Column("id", sa.String(length=48), nullable=False),
        sa.Column("vendor_type", sa.String(length=24), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("city", sa.String(length=80), nullable=False, server_default="Toshkent / Respublika"),
        sa.Column("telegram_chat_id", BigInt, nullable=True),
        sa.Column("is_active", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("data_source", sa.String(), nullable=False, server_default="demo"),
        sa.CheckConstraint("vendor_type IN ('volunteers','polygraphy')", name="ck_service_partners_type"),
        sa.PrimaryKeyConstraint("id"),
    )

    if is_pg:
        op.execute("ALTER TABLE booking_dispatches DROP CONSTRAINT IF EXISTS booking_dispatches_vendor_type_check")
        op.create_check_constraint(
            "ck_dispatches_vendor_type",
            "booking_dispatches",
            "vendor_type IN ('venue','hotel','catering_transfer','expo_av','volunteers','polygraphy')",
        )

    sp_tbl = sa.table(
        "service_partners",
        sa.column("id", sa.String),
        sa.column("vendor_type", sa.String),
        sa.column("name", sa.String),
        sa.column("city", sa.String),
        sa.column("is_active", sa.Integer),
        sa.column("data_source", sa.String),
    )
    op.bulk_insert(
        sp_tbl,
        [
            {
                "id": "sp-volunteers-uz",
                "vendor_type": "volunteers",
                "name": "Karvon Volunteers Agency (Volontyorlar markazi)",
                "city": "Respublika bo‘ylab",
                "is_active": 1,
                "data_source": "demo",
            },
            {
                "id": "sp-polygraphy-uz",
                "vendor_type": "polygraphy",
                "name": "Karvon Print & Polygraphy Studio",
                "city": "Respublika bo‘ylab",
                "is_active": 1,
                "data_source": "demo",
            },
        ],
    )


def downgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    if is_pg:
        op.execute("ALTER TABLE booking_dispatches DROP CONSTRAINT IF EXISTS ck_dispatches_vendor_type")
        op.create_check_constraint(
            "booking_dispatches_vendor_type_check",
            "booking_dispatches",
            "vendor_type IN ('venue','hotel','catering_transfer','expo_av')",
        )

    op.drop_table("service_partners")
    op.drop_column("bookings", "polygraphy_json")
    op.drop_column("bookings", "volunteers_count")
