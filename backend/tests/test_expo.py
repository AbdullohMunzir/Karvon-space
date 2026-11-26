"""4-qadam testlari (Ekspo hisoblagich)."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.seed import reset_and_seed
from app.services.expo_calc import calc


@pytest.fixture(scope="module")
def client():
    reset_and_seed()
    return TestClient(app)


def post(client, **kw):
    body = {"venue_id": "v-far-1", "std_booths_3x3": 20, "vip_booths_6x3": 0, "setup_days": 1, **kw}
    return client.post("/api/quote/expo", json=body)


def test_formulas_for_demo_20_standard_booths(client):
    r = post(client).json()
    assert (r["net_sqm"], r["used_sqm"]) == (180, 261)          # 180 * 1.45
    assert r["used_kw"] == 24.0
    assert (r["booth_cost"], r["setup_cost"], r["expo_cost"]) == (9_000_000, 9_250_000, 18_250_000)  # montaj = 18.5M / 2
    assert r["is_valid"] is True and r["violations"] == [] and r["message"] is None
    assert (r["sqm_limit"], r["kw_limit"]) == (1800, 200)


def test_documented_20_std_plus_6_vip_is_39_kw(client):
    r = post(client, vip_booths_6x3=6).json()
    assert r["used_kw"] == 39.0 and r["net_sqm"] == 288 and r["used_sqm"] == 418


def test_over_limits_returns_200_invalid_with_uzbek_message(client):
    r = post(client, std_booths_3x3=200)
    assert r.status_code == 200
    d = r.json()
    assert d["is_valid"] is False and d["violations"] == ["SQM_LIMIT", "KW_LIMIT"]
    assert "2 610 m²" in d["message"] and "240.0 kW" in d["message"]
    assert d["sqm_percent"] > 100 and d["kw_percent"] > 100


def test_half_up_rounding_on_real_venue(client):
    # v-far-1: 1800 m² / 200 kW. 30 std: 270 m² net, 391.5 -> 392 m², 36 kW: limit ichida
    d = post(client, venue_id="v-far-1", std_booths_3x3=30).json()
    assert d["is_valid"] is True and d["used_sqm"] == 392  # 270 * 1.45 = 391.5 -> 392 (yuqoriga)


def test_rounding_is_half_up_and_exact_boundaries():
    # 10 std: net 90 -> 130.5 -> 131 (Python round() 130 berardi)
    assert calc(10, 0, 0, 1_000_000, 1000, 1000)["used_sqm"] == 131
    # aniq chegarada ruxsat: 131 m² va 12.0 kW
    assert calc(10, 0, 0, 1, 131, 12)["is_valid"] is True
    assert calc(10, 0, 0, 1, 130, 12)["violations"] == ["SQM_LIMIT"]
    assert calc(10, 0, 0, 1, 131, 11)["violations"] == ["KW_LIMIT"]


def test_money_is_int_and_odd_price_setup_rounds_half_up():
    r = calc(1, 0, 1, 18_500_001, 1800, 200)
    assert isinstance(r["expo_cost"], int) and r["setup_cost"] == 9_250_001  # 9_250_000.5 -> yuqoriga


def test_client_price_is_ignored(client):
    r = client.post("/api/quote/expo", json={"venue_id": "v-far-1", "std_booths_3x3": 1, "vip_booths_6x3": 0,
                    "setup_days": 0, "booth_cost": 1, "expo_cost": 1}).json()
    assert r["booth_cost"] == 450_000 and r["expo_cost"] == 450_000


@pytest.mark.parametrize("body", [
    {"venue_id": "v-far-1", "std_booths_3x3": 0, "vip_booths_6x3": 0, "setup_days": 0},
    {"venue_id": "v-far-1", "std_booths_3x3": -1, "vip_booths_6x3": 0},
    {"venue_id": "v-far-1", "std_booths_3x3": 1, "vip_booths_6x3": 0, "setup_days": 3},
    {"std_booths_3x3": 1, "vip_booths_6x3": 0},
])
def test_validation(client, body):
    r = client.post("/api/quote/expo", json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_unknown_venue(client):
    r = post(client, venue_id="v-yoq-9")
    assert r.status_code == 404 and r.json()["error"]["code"] == "VENUE_NOT_FOUND"
