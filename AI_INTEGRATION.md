# AI & Machine Learning Integration (`services/ai-analytics`)

## Architecture
The AI module runs as an isolated Python FastAPI microservice (`services/ai-analytics/app/main.py`) invoked exclusively through RBAC-protected Internal ERP endpoints (`/internal/ai/insights`, `/internal/ai/assistant`). Commercial external users have zero access to internal ML forecasts or assistant endpoints.

## Implemented Capabilities
1. **Production Forecasting (`Ridge` regression + lag features)**:
   - Uses verified historical production records (`lag1`, `lag7`, `roll7`, `plannedCapacityKg`).
   - Enforces strict chronological train/test split (`75% / 25%`) with zero future data leakage.
   - Evaluates against a 7-day moving-average baseline (`modelMaeKg`, `modelRmseKg`, `baselineMaeKg`, `beatsNaiveBaseline`) and computes 95% confidence uncertainty bands (`uncertaintyBandKg`).
   - Predicts Next Day, Next 7 Days, and Next 30 Days outputs.
2. **Inventory & Shortage Forecasting**: Combines `availableUncommittedStockKg`, projected 7-day production, and committed demand.
3. **Anomaly Detection**: Robust Median Absolute Deviation (MAD) modified z-score flagging anomalous production days (`|z| >= 2.8`).
4. **Predictive Maintenance**: Summarizes open high/critical equipment work orders and cumulative downtime minutes.
5. **Internal Read-Only Business Assistant (`POST /internal/ai/assistant`)**:
   - Queries live SQL tables respecting caller RBAC (e.g., `PLANT_OPERATOR` cannot access financial cost/kg figures; control/PLC commands are rejected with `403`).
   - Returns exact citations and data timestamps.

## Honest Data Sufficiency Guarantee
If fewer than **14 verified production days** exist, or when `ML_SERVICE_URL` is offline, the platform explicitly displays `"Insufficient historical data"` or `"ML_SERVICE_UNAVAILABLE"` and never fabricates accuracy or predictions.
