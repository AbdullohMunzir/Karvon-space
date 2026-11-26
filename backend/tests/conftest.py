"""Test izolyatsiyasi. `.env` dagi HAQIQIY sozlamalar (bot tokeni, jonli baza) testlarga tushmasligi shart:
muhit o'zgaruvchilari .env faylidan ustun, shuning uchun ular `app` import qilinishidan OLDIN o'rnatiladi.

PostgreSQL ishlab tursa `karvon_test` bazasidan foydalanadi; PostgreSQL bo'lmasa lokal/CI muhit uchun
avtomatik alohida vaqtinchalik SQLite bazasiga o'tadi.
"""
import atexit
import os
import shutil
import tempfile

import psycopg

TEST_DB = "karvon_test"
base = os.environ.get("TEST_DATABASE_ADMIN_URL", "postgresql://karvon:karvon_dev@localhost:5432/karvon")
media_dir = tempfile.mkdtemp(prefix="karvon_test_media_")
atexit.register(lambda: shutil.rmtree(media_dir, ignore_errors=True))

try:
    with psycopg.connect(base, autocommit=True, connect_timeout=2) as conn:
        if not conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (TEST_DB,)).fetchone():
            conn.execute(f'CREATE DATABASE "{TEST_DB}"')
    db_url = base.replace("postgresql://", "postgresql+psycopg://").rsplit("/", 1)[0] + f"/{TEST_DB}"
    PG_AVAILABLE = True
except psycopg.OperationalError:
    tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp_db.close()
    atexit.register(lambda p=tmp_db.name: os.path.exists(p) and os.unlink(p))
    db_url = f"sqlite:///{tmp_db.name}"
    PG_AVAILABLE = False

os.environ.update({
    "DATABASE_URL": db_url,
    "BOT_ENABLED": "false", "TELEGRAM_BOT_TOKEN": "", "BOT_INVITE_SECRET": "", "BOT_OPEN_LINKING": "false",
    "ALLOW_UNLINKED_DECISIONS": "true", "DEMO_RESET_ENABLED": "true",
    "MINIAPP_DEV_AUTH": "false", "MINIAPP_URL": "", "PUBLIC_ALLOWLIST_ENABLED": "false", "MINIAPP_DIST": "/nonexistent",
    "AUTH_SECRET": "test-secret-test-secret-test-secret-0123456789", "AUTH_FAST_HASH": "true", "AUTH_COOKIE_SECURE": "false",
    "WS_AUTH_TIMEOUT_SECONDS": "0.4", "FRONTEND_ORIGIN": "http://localhost:5173",
    "PAYMENT_WEBHOOK_SECRET": "", "MEDIA_STORAGE_DIR": media_dir, "SLA_SWEEP_INTERVAL_SECONDS": "0",
})


# ---- test foydalanuvchilari va avtomatik kirgan mijoz ----
# Oddiy `TestClient(app)` admin sifatida kiradi (eski testlar o'zgarmasin); anonim/tashkilotchi: tests/authutil.py
from datetime import datetime, timezone  # noqa: E402

import fastapi.testclient as _ft  # noqa: E402
import starlette.testclient as _st  # noqa: E402

import app.seed as _seed  # noqa: E402
from app import models as _m  # noqa: E402
from app.auth import COOKIE, CSRF_HEADER  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.security import hash_password, make_token  # noqa: E402

PASSWORD = "Parol12345"
ADMIN_EMAIL, ORG_EMAIL, ORG2_EMAIL = "admin@test.uz", "org@test.uz", "org2@test.uz"
_original_reset = _seed.reset_and_seed


def _reset_with_users():
    _original_reset()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with SessionLocal() as db:   # id: 1 admin, 2 tashkilotchi, 3 ikkinchi tashkilotchi
        for email, name, role in (
            (ADMIN_EMAIL, "Admin", "admin"),
            (ORG_EMAIL, "Tashkilotchi Bir", "organizer"),
            (ORG2_EMAIL, "Tashkilotchi Ikki", "organizer"),
        ):
            db.add(
                _m.User(
                    email=email,
                    password_hash=hash_password(PASSWORD),
                    full_name=name,
                    role=role,
                    token_version=1,
                    is_active=1,
                    created_at=now,
                )
            )
        db.commit()


_seed.reset_and_seed = _reset_with_users


class AdminClient(_st.TestClient):
    """Standart test mijozi: admin (id=1) sessiyasi va CSRF sarlavhasi bilan."""
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.cookies.set(COOKIE, make_token(1, "admin"))
        self.headers[CSRF_HEADER] = "1"


_ft.TestClient = AdminClient
