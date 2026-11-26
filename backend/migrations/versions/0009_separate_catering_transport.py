"""separate catering and transport vendor types

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-26 20:20:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE addons DROP CONSTRAINT IF EXISTS addons_vendor_type_check")
        op.execute("ALTER TABLE addons DROP CONSTRAINT IF EXISTS ck_addons_vendor_type")
        op.create_check_constraint(
            "ck_addons_vendor_type",
            "addons",
            "vendor_type IN ('hotel','expo_av','catering','transport','catering_transfer')",
        )
        op.execute("ALTER TABLE booking_dispatches DROP CONSTRAINT IF EXISTS ck_dispatches_vendor_type")
        op.create_check_constraint(
            "ck_dispatches_vendor_type",
            "booking_dispatches",
            "vendor_type IN ('venue','hotel','catering','transport','catering_transfer','expo_av','volunteers','polygraphy')",
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE addons DROP CONSTRAINT IF EXISTS ck_addons_vendor_type")
        op.create_check_constraint(
            "addons_vendor_type_check",
            "addons",
            "vendor_type IN ('hotel','expo_av','catering_transfer')",
        )
        op.execute("ALTER TABLE booking_dispatches DROP CONSTRAINT IF EXISTS ck_dispatches_vendor_type")
        op.create_check_constraint(
            "ck_dispatches_vendor_type",
            "booking_dispatches",
            "vendor_type IN ('venue','hotel','catering_transfer','expo_av','volunteers','polygraphy')",
        )
