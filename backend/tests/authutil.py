"""Anonim va tashkilotchi mijozlari (standart `TestClient` admin sifatida kiradi: conftest.py)."""
import starlette.testclient as _st

from app.auth import COOKIE, CSRF_HEADER
from app.main import app
from app.security import make_token

CSRF = {CSRF_HEADER: "1"}


def anon(**kw):
    """Kirmagan mijoz (CSRF sarlavhasi bor, shuning uchun 403 emas, 401 tekshiriladi)."""
    c = _st.TestClient(app, **kw)
    c.headers.update(CSRF)
    return c


def as_user(user_id: int, role: str = "organizer"):
    c = anon()
    c.cookies.set(COOKIE, make_token(user_id, role))
    return c
