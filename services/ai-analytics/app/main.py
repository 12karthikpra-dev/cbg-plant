from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
import numpy as np
import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

app = FastAPI(
    title="GreenGrid BioEnergy AI & ML Analytics Service",
    version="1.0.0",
    description="Read-only forecasting, predictive maintenance, and anomaly detection for 10 TPD CBG operations.",
)

MIN_HISTORY_DAYS = 14


class ProductionPoint(BaseModel):
    date: str
    actualKg: Optional[float] = None
    plannedCapacityKg: float = 10000.0
    avgUptimePct: Optional[float] = None


class InventoryState(BaseModel):
    saleableStockKg: float = 0.0
    availableUncommittedStockKg: float = 0.0


class MaintenanceRecordInput(BaseModel):
    equipment_id: Optional[str] = None
    downtime_minutes: float = 0.0
    priority: str = "MEDIUM"
    status: str = "OPEN"


class InsightsRequest(BaseModel):
    productionSeries: List[ProductionPoint]
    inventory: Optional[InventoryState] = None
    maintenanceRecords: List[MaintenanceRecordInput] = []
    dailyCommittedDemandKg: Optional[float] = None


def build_production_forecast(series: List[ProductionPoint]) -> Dict[str, Any]:
    valid = [p for p in series if p.actualKg is not None]
    if len(valid) < MIN_HISTORY_DAYS:
        return {
            "status": "Insufficient historical data",
            "modelVersion": "ridge-lag-v1",
            "availableDays": len(valid),
            "minimumRequiredDays": MIN_HISTORY_DAYS,
            "forecasts": None,
            "evaluation": None,
        }

    df = pd.DataFrame([p.model_dump() for p in valid]).sort_values("date").reset_index(drop=True)
    df["y"] = df["actualKg"].astype(float)
    df["lag1"] = df["y"].shift(1)
    df["lag7"] = df["y"].shift(7).fillna(df["y"].expanding().mean())
    df["roll7"] = df["y"].rolling(7, min_periods=1).mean().shift(1)
    df = df.dropna().reset_index(drop=True)

    if len(df) < 10:
        return {
            "status": "Insufficient historical data",
            "modelVersion": "ridge-lag-v1",
            "availableDays": len(valid),
            "minimumRequiredDays": MIN_HISTORY_DAYS,
            "forecasts": None,
            "evaluation": None,
        }

    # Strict time-based split (no future leakage)
    split_idx = max(5, int(len(df) * 0.75))
    train = df.iloc[:split_idx]
    test = df.iloc[split_idx:]

    features = ["lag1", "lag7", "roll7", "plannedCapacityKg"]
    model = Ridge(alpha=1.0)
    model.fit(train[features], train["y"])

    preds = model.predict(test[features])
    baseline_preds = test["roll7"].values  # 7-day moving average baseline

    model_mae = float(mean_absolute_error(test["y"], preds))
    model_rmse = float(root_mean_squared_error(test["y"], preds))
    baseline_mae = float(mean_absolute_error(test["y"], baseline_preds))
    residual_std = float(np.std(test["y"] - preds)) if len(test) > 1 else model_mae

    # Recursive multi-horizon prediction (1d, 7d, 30d)
    history_vals = list(df["y"].values)
    last_cap = float(df["plannedCapacityKg"].iloc[-1])
    daily_preds = []
    for _ in range(30):
        lag1 = history_vals[-1]
        lag7 = history_vals[-7] if len(history_vals) >= 7 else float(np.mean(history_vals))
        roll7 = float(np.mean(history_vals[-7:]))
        x_next = pd.DataFrame([[lag1, lag7, roll7, last_cap]], columns=features)
        yhat = float(np.clip(model.predict(x_next)[0], 0.0, last_cap))
        daily_preds.append(yhat)
        history_vals.append(yhat)

    return {
        "status": "READY",
        "modelVersion": "ridge-lag-v1",
        "availableDays": len(valid),
        "evaluation": {
            "testSamples": len(test),
            "modelMaeKg": round(model_mae, 2),
            "modelRmseKg": round(model_rmse, 2),
            "baselineMaeKg": round(baseline_mae, 2),
            "beatsNaiveBaseline": model_mae <= baseline_mae,
            "uncertaintyBandKg": round(1.96 * residual_std, 1),
        },
        "forecasts": {
            "nextDayKg": round(daily_preds[0], 1),
            "next7DaysTotalKg": round(sum(daily_preds[:7]), 1),
            "next30DaysTotalKg": round(sum(daily_preds[:30]), 1),
            "dailyPathKg": [round(v, 1) for v in daily_preds],
        },
    }


def detect_anomalies(series: List[ProductionPoint]) -> Dict[str, Any]:
    valid = [p for p in series if p.actualKg is not None]
    if len(valid) < 7:
        return {"status": "Insufficient historical data", "anomalies": []}
    vals = np.array([float(p.actualKg) for p in valid])
    med = float(np.median(vals))
    mad = float(np.median(np.abs(vals - med))) or float(np.std(vals)) or 1.0
    anomalies = []
    for p in valid:
        z = abs(0.6745 * (float(p.actualKg) - med) / mad)
        if z >= 2.8:
            anomalies.append({"date": p.date, "actualKg": p.actualKg, "modifiedZScore": round(z, 2)})
    return {"status": "READY", "medianKg": round(med, 1), "anomalies": anomalies}


@app.get("/health")
def health():
    return {"status": "OK", "service": "ai-analytics", "ts": datetime.now(timezone.utc).isoformat()}


@app.post("/api/v1/insights")
def insights(req: InsightsRequest):
    prod_fc = build_production_forecast(req.productionSeries)
    anomalies = detect_anomalies(req.productionSeries)

    open_high = [m for m in req.maintenanceRecords if m.status in ("OPEN", "IN_PROGRESS") and m.priority in ("HIGH", "CRITICAL")]
    total_downtime = sum(m.downtime_minutes for m in req.maintenanceRecords)

    inv_fc: Dict[str, Any] = {"status": "Insufficient historical data"}
    if req.inventory and prod_fc.get("forecasts"):
        expected_daily = prod_fc["forecasts"]["nextDayKg"]
        demand_daily = req.dailyCommittedDemandKg or 0.0
        projected_7d = req.inventory.availableUncommittedStockKg + prod_fc["forecasts"]["next7DaysTotalKg"] - (demand_daily * 7)
        inv_fc = {
            "status": "READY",
            "expectedDailySupplyKg": expected_daily,
            "projected7DayUncommittedKg": round(projected_7d, 1),
            "shortageRisk": projected_7d < 0,
        }

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "productionForecast": prod_fc,
        "inventoryForecast": inv_fc,
        "anomalyDetection": anomalies,
        "predictiveMaintenance": {
            "status": "READY" if req.maintenanceRecords else "Insufficient historical data",
            "highPriorityOpenOrders": len(open_high),
            "recordedDowntimeMinutes": total_downtime,
        },
    }
