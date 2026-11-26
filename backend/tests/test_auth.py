"""Kirish, rollar, egalik va WebSocket avtorizatsiyasi."""
import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import jwt
import pytest
from sqlalchemy import select
from starlette.websockets import WebSocketDisconnect

from app import cli, models as m, security
from app.auth import COOKIE, CSRF_HEADER
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.routers import auth as auth_router
from app.seed import reset_and_seed
from .authutil import CSRF, anon, as_user
from .botfakes import DEMO, link_demo_partners
from .conftest import ORG_EMAIL, PASSWORD

TOKEN = "123456:TEST-TOKEN-ONLY"
GOOD = {"email": "yangi@test.uz", "password": "Parol12345", "full_name": "Yangi Foydalanuvchi"}


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    reset_and_seed()
    for rl in (auth_router.login_by_ip, auth_router.login_by_email, auth_router.register_by_ip):
        rl.hits.clear()
    monkeypatch.setattr(settings, "telegram_bot_token", TOKEN)


def db_user(email):
    with SessionLocal() as db:
        return db.scalar(select(m.User).where(m.User.email == email))


# ---------------- ro'yxatdan o'tish ----------------
def test_register_creates_organizer_logs_in_and_never_returns_secrets():
    c = anon()
    r = c.post("/api/auth/register", json=GOOD)
    assert r.status_code == 201
    assert set(r.json()) == {"id", "email", "full_name", "role"} and r.json()["role"] == "organizer"
    assert "password" not in r.text.lower()
    assert c.get("/api/auth/me").json()["email"] == "yangi@test.uz"          # sessiya o'rnatildi
    u = db_user("yangi@test.uz")
    assert u.password_hash.startswith("$argon2id$") and GOOD["password"] not in u.password_hash


def test_session_cookie_is_httponly_samesite_and_secure_only_when_configured(monkeypatch):
    r = anon().post("/api/auth/register", json=GOOD)
    cookie = r.headers["set-cookie"].lower()
    assert COOKIE in cookie and "httponly" in cookie and "samesite=lax" in cookie and "secure" not in cookie
    monkeypatch.setattr(settings, "auth_cookie_secure", True)
    r2 = anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD})
    assert "secure" in r2.headers["set-cookie"].lower()


def test_email_is_normalized_and_unique_case_insensitively():
    c = anon()
    assert c.post("/api/auth/register", json={**GOOD, "email": "  Yangi@TEST.uz "}).json()["email"] == "yangi@test.uz"
    dup = anon().post("/api/auth/register", json={**GOOD, "email": "YANGI@test.uz"})
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "EMAIL_TAKEN"
    assert anon().post("/api/auth/login", json={"email": "Yangi@Test.UZ", "password": GOOD["password"]}).status_code == 200


@pytest.mark.parametrize("body,code", [
    ({"email": "notanemail"}, "INVALID_EMAIL"), ({"email": "a@b"}, "INVALID_EMAIL"), ({"email": "x" * 250 + "@t.uz"}, "VALIDATION_ERROR"),
    ({"password": "short1"}, "WEAK_PASSWORD"), ({"password": "onlyletterslong"}, "WEAK_PASSWORD"),
    ({"password": "1234567890123"}, "WEAK_PASSWORD"), ({"email": "same1234567@test.uz", "password": "same1234567@test.uz"}, "WEAK_PASSWORD"),
    ({"full_name": "A"}, "VALIDATION_ERROR"), ({"password": "x1" * 70}, "VALIDATION_ERROR"),
])
def test_registration_validation(body, code):
    r = anon().post("/api/auth/register", json={**GOOD, **body})
    assert r.status_code == 422 and r.json()["error"]["code"] == code
    assert db_user(GOOD["email"]) is None


def test_registration_cannot_create_admin():
    r = anon().post("/api/auth/register", json={**GOOD, "role": "admin"})
    assert r.status_code == 201 and r.json()["role"] == "organizer"         # role maydoni e'tiborsiz


# ---------------- kirish / chiqish ----------------
def test_login_logout_flow():
    c = anon()
    assert c.get("/api/auth/me").status_code == 401
    r = c.post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD})
    assert r.status_code == 200 and r.json()["role"] == "organizer"
    assert c.get("/api/auth/me").json()["id"] == 2
    assert db_user(ORG_EMAIL).last_login_at
    out = c.post("/api/auth/logout")
    assert out.status_code == 204 and "max-age=0" in out.headers["set-cookie"].lower()
    assert c.get("/api/auth/me").status_code == 401


def test_wrong_password_and_unknown_email_are_indistinguishable(monkeypatch):
    calls = []
    monkeypatch.setattr(auth_router, "dummy_verify", lambda p: calls.append(p))
    a = anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": "Noto'g'riParol1"})
    b = anon().post("/api/auth/login", json={"email": "yoq@test.uz", "password": "Noto'g'riParol1"})
    assert (a.status_code, a.json()) == (b.status_code, b.json()) == (401, {"error": {"code": "INVALID_CREDENTIALS", "message": "Email yoki parol noto‘g‘ri."}})
    assert len(calls) == 1                                    # mavjud bo'lmagan hisobda ham xuddi shunday og'ir hisob-kitob
    assert "yoq@test.uz" not in b.text


def test_disabled_account_cannot_login_and_existing_session_dies_immediately():
    c = as_user(2)
    assert c.get("/api/auth/me").status_code == 200
    with SessionLocal() as db:
        db.get(m.User, 2).is_active = 0
        db.commit()
    assert c.get("/api/auth/me").status_code == 401                          # token muddati tugamagan, lekin hisob o'chirilgan
    r = anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD})
    assert r.status_code == 403 and r.json()["error"]["code"] == "ACCOUNT_DISABLED"


def test_login_rate_limit_per_account():
    for _ in range(5):
        assert anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": "Noto'g'ri12345"}).status_code == 401
    r = anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD})   # to'g'ri parol ham bloklanadi
    assert r.status_code == 429 and r.json()["error"]["code"] == "RATE_LIMITED"
    assert anon().post("/api/auth/login", json={"email": "org2@test.uz", "password": PASSWORD}).status_code == 200   # boshqa hisob ta'sirlanmaydi


def test_register_rate_limit_per_ip():
    codes = [anon().post("/api/auth/register", json={**GOOD, "email": f"u{i}@test.uz"}).status_code for i in range(11)]
    assert codes[:10] == [201] * 10 and codes[10] == 429


# ---------------- CSRF ----------------
def test_csrf_header_required_for_unsafe_methods():
    from starlette.testclient import TestClient
    c = TestClient(app)                                       # sarlavhasiz
    assert c.post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD}).json()["error"]["code"] == "CSRF"
    c.cookies.set(COOKIE, security.make_token(2, "organizer"))
    assert c.get("/api/auth/me").status_code == 200           # GET: shart emas
    r = c.post("/api/bookings", json=DEMO)
    assert r.status_code == 403 and r.json()["error"]["code"] == "CSRF"
    assert c.post("/api/bookings", json=DEMO, headers=CSRF).status_code == 201


# ---------------- token xavfsizligi ----------------
def _tok(**over):
    now = int(time.time())
    p = {"sub": "2", "role": "admin", "iat": now, "exp": now + 3600, **over}
    return jwt.encode(p, over.pop("_key", settings.auth_secret), algorithm="HS256")


@pytest.mark.parametrize("make", [
    lambda: security.make_token(2, "organizer")[:-3] + "abc",                                  # imzo buzilgan
    lambda: jwt.encode({"sub": "1", "exp": int(time.time()) + 999}, key="", algorithm="none"),   # alg=none hujumi
    lambda: jwt.encode({"sub": "1", "exp": int(time.time()) - 5}, settings.auth_secret, algorithm="HS256"),   # muddati o'tgan
    lambda: jwt.encode({"sub": "1", "exp": int(time.time()) + 999}, "boshqa-kalit-boshqa-kalit-boshqa-kalit-12", algorithm="HS256"),
    lambda: jwt.encode({"sub": "999", "exp": int(time.time()) + 999}, settings.auth_secret, algorithm="HS256"),   # mavjud emas
    lambda: jwt.encode({"exp": int(time.time()) + 999}, settings.auth_secret, algorithm="HS256"),                  # sub yo'q
    lambda: "garbage", lambda: "",
])
def test_invalid_tokens_rejected(make):
    c = anon()
    c.cookies.set(COOKIE, make())
    assert c.get("/api/auth/me").status_code == 401


def test_role_is_read_from_database_not_from_token():
    c = anon()
    c.cookies.set(COOKIE, _tok(sub="2", role="admin"))        # token "admin" deydi, bazada organizer
    assert c.post("/api/demo/reset").status_code == 403


# ---------------- rollar matritsasi ----------------
PROTECTED = [("post", "/api/quote/room-block", {"venue_id": "v-far-1", "required_rooms": 10, "nights": 1}),
             ("post", "/api/quote/expo", {"venue_id": "v-far-1", "std_booths_3x3": 1, "vip_booths_6x3": 0, "setup_days": 0}),
             ("post", "/api/routes/optimize", {"regions": ["fargona"], "delegates": 10}),
             ("post", "/api/ai/parse-brief", {"text": "16-dekabr Farg'onada forum"}),
             ("post", "/api/bookings", DEMO), ("get", "/api/bookings", None), ("get", "/api/bookings/KRV-2026-841", None)]
ADMIN_ONLY = [("post", "/api/demo/reset", None), ("patch", "/api/dispatches/DSP-841-2", {"decision": "approved", "actor_chat_id": 1})]


def call(c, method, path, body):
    return getattr(c, method)(path, **({"json": body} if body is not None else {}))


@pytest.mark.parametrize("method,path,body", PROTECTED + ADMIN_ONLY)
def test_anonymous_is_rejected_everywhere(method, path, body):
    r = call(anon(), method, path, body)
    assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHORIZED"


@pytest.mark.parametrize("method,path,body", ADMIN_ONLY)
def test_organizer_cannot_use_admin_endpoints(method, path, body):
    r = call(as_user(2), method, path, body)
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"


@pytest.mark.parametrize("method,path,body", [m_ for m_ in PROTECTED if "KRV" not in m_[1]])
def test_organizer_can_use_organizer_endpoints(method, path, body):
    assert call(as_user(2), method, path, body).status_code in (200, 201)


@pytest.mark.parametrize("path", ["/api/health", "/api/venues", "/api/venues/v-far-1", "/api/regions"])
def test_catalog_is_public(path):
    assert anon().get(path).status_code == 200


# ---------------- egalik ----------------
def test_organizers_see_only_their_own_bookings():
    a, b, admin = as_user(2), as_user(3), as_user(1, "admin")
    mine = a.post("/api/bookings", json=DEMO).json()["id"]
    other = b.post("/api/bookings", json={**DEMO, "start_day": 24, "expo_config": None, "room_block_override": None, "addon_ids": []}).json()["id"]
    assert [x["id"] for x in a.get("/api/bookings").json()["items"]] == [mine]            # seed (egasiz) bronlar ham ko'rinmaydi
    assert [x["id"] for x in b.get("/api/bookings").json()["items"]] == [other]
    assert a.get(f"/api/bookings/{mine}").status_code == 200
    r = a.get(f"/api/bookings/{other}")
    assert r.status_code == 404 and r.json()["error"]["code"] == "BOOKING_NOT_FOUND"      # mavjudligi ham oshkor emas
    assert a.get("/api/bookings/KRV-2026-841").status_code == 404                           # seed bron
    ids = {x["id"] for x in admin.get("/api/bookings").json()["items"]}
    assert {mine, other, "KRV-2026-841", "KRV-2026-830"} <= ids
    with SessionLocal() as db:
        assert db.get(m.Booking, mine).user_id == 2 and db.get(m.Booking, other).user_id == 3


def test_demo_reset_keeps_user_accounts():
    admin = as_user(1, "admin")
    assert admin.post("/api/demo/reset").status_code == 200
    with SessionLocal() as db:
        assert db.query(m.User).count() == 3
    assert anon().post("/api/auth/login", json={"email": ORG_EMAIL, "password": PASSWORD}).status_code == 200


# ---------------- security moduli va CLI ----------------
def test_password_hashing_and_policy():
    h1, h2 = security.hash_password("Parol12345"), security.hash_password("Parol12345")
    assert h1 != h2 and security.verify_password(h1, "Parol12345") and not security.verify_password(h1, "parol12345")
    assert not security.verify_password("not-a-hash", "x")
    assert security.password_problem("Parol12345") is None and security.password_problem("short1")
    with pytest.raises(RuntimeError):
        monkey = settings.auth_secret
        try:
            settings.auth_secret = "qisqa"
            security.require_secret()
        finally:
            settings.auth_secret = monkey


def test_cli_create_admin(monkeypatch, capsys):
    monkeypatch.setenv("KARVON_ADMIN_PASSWORD", "Admin123456!")
    assert cli.main(["create-admin", "--email", "Boss@Test.uz", "--name", "Boss"]) == 0
    assert db_user("boss@test.uz").role == "admin"
    assert anon().post("/api/auth/login", json={"email": "boss@test.uz", "password": "Admin123456!"}).json()["role"] == "admin"
    assert cli.main(["create-admin", "--email", "boss@test.uz", "--name", "Boss"]) == 1          # dublikat
    monkeypatch.setenv("KARVON_ADMIN_PASSWORD", "qisqa")
    assert cli.main(["create-admin", "--email", "x@test.uz", "--name", "X"]) == 1                # zaif parol
    assert db_user("x@test.uz") is None


# ---------------- WebSocket avtorizatsiyasi ----------------
def init_data(uid):
    f = {"auth_date": str(int(time.time())), "query_id": "AAH", "user": json.dumps({"id": uid, "first_name": "T"})}
    check = "\n".join(f"{k}={v}" for k, v in sorted(f.items()))
    f["hash"] = hmac.new(hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).digest(), check.encode(), hashlib.sha256).hexdigest()
    return urlencode(f)


def drain_until_pong(ws):
    ws.send_text("ping")
    got = []
    while (ev := ws.receive_json())["type"] != "pong":
        got.append(ev["type"])
    return got


def test_websocket_rejects_unauthenticated_and_bad_partner_auth():
    with anon() as c:
        with c.websocket_connect("/api/ws/updates") as ws:                    # cookie ham, auth xabari ham yo'q
            with pytest.raises(WebSocketDisconnect) as e:
                ws.receive_json()
            assert e.value.code == 1008
        for first in ({"type": "auth", "init_data": "hash=bad"}, {"type": "auth", "init_data": init_data(1).replace("hash=", "hash=00")},
                      {"type": "hello"}, {"type": "auth"}):
            with c.websocket_connect("/api/ws/updates") as ws:
                ws.send_text(json.dumps(first))
                with pytest.raises(WebSocketDisconnect) as e:
                    ws.receive_json()
                assert e.value.code == 1008


def test_websocket_events_are_scoped_to_owner_admin_and_partner():
    link_demo_partners()
    a, admin = as_user(2), as_user(1, "admin")             # HTTP so'rovlarini yuboruvchilar
    ck = lambda uid, role="organizer": {"cookie": f"{COOKIE}={security.make_token(uid, role)}"}   # noqa: E731
    path = "/api/ws/updates"
    hub = anon()                                           # barcha WebSocket'lar BITTA mijozda (bitta event loop)
    with hub:
        with hub.websocket_connect(path, headers=ck(2)) as wa, hub.websocket_connect(path, headers=ck(3)) as wb, \
             hub.websocket_connect(path, headers=ck(1, "admin")) as wadmin, hub.websocket_connect(path) as wp, \
             hub.websocket_connect(path) as wp_other:
            for w in (wa, wb, wadmin):
                assert w.receive_json() == {"type": "ready"}
            wp.send_text(json.dumps({"type": "auth", "init_data": init_data(1001)}))        # zal hamkori
            wp_other.send_text(json.dumps({"type": "auth", "init_data": init_data(777)}))   # begona
            assert wp.receive_json() == {"type": "ready"} and wp_other.receive_json() == {"type": "ready"}

            assert a.post("/api/bookings", json=DEMO).status_code == 201                  # tashkilotchi A bron qiladi
            assert drain_until_pong(wa) == ["booking_created", "calendar_updated"]          # egasi: hammasi
            assert drain_until_pong(wadmin) == ["booking_created", "calendar_updated"]      # admin: hammasi
            assert drain_until_pong(wp) == ["booking_created", "calendar_updated"]          # dispatch'i bor hamkor
            assert drain_until_pong(wb) == ["calendar_updated"]                              # boshqa tashkilotchi: faqat ochiq kalendar hodisasi
            assert drain_until_pong(wp_other) == ["calendar_updated"]                        # dispatch'i yo'q hamkor

            assert admin.patch("/api/dispatches/DSP-842-1", json={"decision": "approved", "actor_chat_id": 1001}).status_code == 200
            assert drain_until_pong(wa) == ["dispatch_updated", "booking_updated"]
            assert drain_until_pong(wp) == ["dispatch_updated", "booking_updated"]
            assert drain_until_pong(wb) == [] and drain_until_pong(wp_other) == []           # begonalarga bron hodisalari bormaydi


def test_cors_allows_credentials_only_for_listed_origins():
    """Cookie bilan so'rov uchun allow_credentials shart; begona origin'ga hech qachon ruxsat yo'q."""
    c = anon()
    ok = c.options("/api/bookings", headers={"origin": settings.frontend_origins[0], "access-control-request-method": "POST",
                                              "access-control-request-headers": "content-type,x-karvon-csrf"})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == settings.frontend_origins[0]
    assert ok.headers["access-control-allow-credentials"] == "true"
    bad = c.options("/api/bookings", headers={"origin": "https://evil.example", "access-control-request-method": "POST"})
    assert "access-control-allow-origin" not in bad.headers and bad.status_code == 400
    simple = c.get("/api/venues", headers={"origin": settings.frontend_origins[0]})
    assert simple.headers["access-control-allow-credentials"] == "true"


def test_demo_auto_login_grants_cookie_when_configured(monkeypatch):
    monkeypatch.setattr(settings, "demo_auto_login_email", ORG_EMAIL)
    c = anon()
    r = c.get("/api/auth/me")
    assert r.status_code == 200
    assert r.json()["email"] == ORG_EMAIL
    assert COOKIE in r.headers.get("set-cookie", "")
    assert c.get("/api/bookings").status_code == 200
