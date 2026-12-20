from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_insufficient_history_returns_honest_status():
    res = client.post(
        "/api/v1/insights",
        json={"productionSeries": [{"date": "2026-01-01", "actualKg": 8500}]},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["productionForecast"]["status"] == "Insufficient historical data"
    assert body["productionForecast"]["forecasts"] is None


def test_forecast_beats_or_evaluates_with_sufficient_history():
    series = [
        {"date": f"2026-01-{i:02d}", "actualKg": 8800 + (i % 5) * 120, "plannedCapacityKg": 10000}
        for i in range(1, 26)
    ]
    res = client.post(
        "/api/v1/insights",
        json={"productionSeries": series, "inventory": {"saleableStockKg": 6000, "availableUncommittedStockKg": 4000}},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["productionForecast"]["status"] == "READY"
    assert body["productionForecast"]["forecasts"]["nextDayKg"] > 0
    assert body["productionForecast"]["evaluation"]["modelMaeKg"] >= 0
