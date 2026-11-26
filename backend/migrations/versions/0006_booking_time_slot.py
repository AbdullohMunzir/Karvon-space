"""add booking.time_slot for event time window selection

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-26 17:35:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006"
down_revision: Union[str, Sequence[str], None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("bookings", sa.Column("time_slot", sa.String(length=40), nullable=True))


def downgrade() -> None:
    op.drop_column("bookings", "time_slot")
