"""Migratsiyalar: bo'sh PostgreSQL bazada hammasi qo'llanadi, sxema modellar bilan to'liq mos,
offline PostgreSQL DDL 0001 -> 0004 ham doim tekshiriladi."""
import os
import subprocess
import sys

import psycopg
import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect

from app.config import settings
from app.database import Base
from app.migrate import alembic_config
from .conftest import PG_AVAILABLE

ADMIN = settings.database_url.replace("postgresql+psycopg://", "postgresql://").rsplit("/", 1)[0] + "/postgres"
NAME = "karvon_migration_test"
URL = settings.database_url.rsplit("/", 1)[0] + f"/{NAME}"


@pytest.fixture()
def empty_db():
    if not PG_AVAILABLE:
        pytest.skip("PostgreSQL server ishlamayapti (offline DDL testi baribir o'tadi)")
    with psycopg.connect(ADMIN, autocommit=True) as c:
        c.execute(f'DROP DATABASE IF EXISTS "{NAME}" WITH (FORCE)')
        c.execute(f'CREATE DATABASE "{NAME}"')
    yield
    with psycopg.connect(ADMIN, autocommit=True) as c:
        c.execute(f'DROP DATABASE IF EXISTS "{NAME}" WITH (FORCE)')


def test_offline_postgres_ddl_0001_to_0005():
    """PostgreSQL serversiz ham 0001 -> 0005 DDL va downgrade xatosiz tuzilishini tekshiradi."""
    env = os.environ.copy()
    env["DATABASE_URL"] = "postgresql+psycopg://karvon:karvon_dev@localhost:5432/karvon"
    up_sql = subprocess.check_output(
        [sys.executable, "-m", "alembic", "upgrade", "head", "--sql"], env=env, text=True
    )
    for tbl in (
        "users",
        "partner_memberships",
        "venues",
        "bookings",
        "booking_dispatches",
        "booking_events",
        "notifications",
        "invoices",
        "payments",
        "partner_payouts",
        "venue_media",
        "partner_applications",
        "password_reset_tokens",
        "venue_spaces",
        "venue_pricing_rules",
        "proposals",
        "proposal_options",
        "dispatch_counter_offers",
        "organization_members",
        "payment_milestones",
        "booking_change_orders",
        "rooming_guests",
        "service_partners",
    ):
        assert f"CREATE TABLE {tbl}" in up_sql, f"Missing {tbl}"
    assert "ADD COLUMN time_slot" in up_sql
    assert "ADD COLUMN with_host" in up_sql
    assert "ADD COLUMN volunteers_count" in up_sql
    assert "ADD COLUMN polygraphy_json" in up_sql
    down_sql = subprocess.check_output(
        [sys.executable, "-m", "alembic", "downgrade", "0005:0002", "--sql"], env=env, text=True
    )
    assert "DROP TABLE partner_memberships" in down_sql
    assert "DROP TABLE invoices" in down_sql
    assert "DROP TABLE venue_spaces" in down_sql
    assert "DROP TABLE rooming_guests" in down_sql


def test_upgrade_matches_models_and_downgrade_is_clean(empty_db):
    cfg = alembic_config(URL)
    command.upgrade(cfg, "head")
    eng = create_engine(URL)
    with eng.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), Base.metadata)
    assert diff == [], diff                                   # migratsiyalar == modellar
    tables = set(inspect(eng).get_table_names())
    assert {"users", "bookings", "venues", "booking_dispatches", "invoices", "payments", "partner_payouts"} <= tables
    command.downgrade(cfg, "base")
    assert set(inspect(eng).get_table_names()) == {"alembic_version"}
    command.upgrade(cfg, "head")                              # qayta ko'tarish ham ishlaydi
    eng.dispose()


def test_legacy_schema_is_stamped_not_recreated(empty_db):
    """Migratsiyasiz yaratilgan (0001 chizig'idagi) eski bazada ma'lumot saqlanadi."""
    cfg = alembic_config(URL)
    command.upgrade(cfg, "0001")
    eng = create_engine(URL)
    with eng.begin() as conn:
        conn.exec_driver_sql("INSERT INTO regions (key, name, lat, lon) VALUES ('x', 'Sinov', 1, 1)")
        conn.exec_driver_sql("DROP TABLE alembic_version")      # 'eski baza' holati
    from app import migrate
    from unittest import mock
    with mock.patch.object(migrate, "engine", eng), mock.patch.object(migrate, "alembic_config", lambda url=None: alembic_config(URL)):
        msg = migrate.ensure_schema()
    assert "0001 deb belgilandi" in msg
    with eng.connect() as conn:
        assert conn.exec_driver_sql("SELECT count(*) FROM regions").scalar() == 1      # ma'lumot saqlandi
    assert "users" in set(inspect(eng).get_table_names())
    eng.dispose()
