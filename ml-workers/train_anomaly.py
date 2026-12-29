"""Train and save the transaction anomaly Isolation Forest model.

Usage:
  .venv/Scripts/python.exe train_anomaly.py           # hybrid: real normal rows + baseline
  .venv/Scripts/python.exe train_anomaly.py --no-db   # synthetic baseline only

The saved artifact is read by app.models.detect_anomalies at scoring time.
"""

from __future__ import annotations

import argparse
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np

from app.models import (
    FEATURE_NAMES,
    AnomalyDetector,
    _baseline_transactions,
    _feature_stats,
    anomaly_model_path,
    feature_vector,
)

EVAL_THRESHOLD = 0.7

ACCOUNT_CURRENCY = re.compile(r"-([A-Z]{3})-")
NORMAL_AMOUNT_LIMIT = 500_000.0


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def read_normal_transactions() -> tuple[np.ndarray, int]:
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        return np.empty((0, len(FEATURE_NAMES))), 0
    try:
        import psycopg
    except Exception:
        return np.empty((0, len(FEATURE_NAMES))), 0

    with psycopg.connect(db_url, connect_timeout=4) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT transaction_id, entity_id, account_id, amount, currency,
                       counterparty, created_at
                FROM cash_transactions
                ORDER BY id DESC
                LIMIT 5000
                """
            )
            rows = cur.fetchall()

    normal = [row for row in rows if float(row[3] or 0) < NORMAL_AMOUNT_LIMIT]
    # One-hour velocity per entity and account using the fetched history.
    times = [row[6] for row in normal]
    vectors: list[list[float]] = []
    for idx, row in enumerate(normal):
        _, entity_id, account_id, amount, currency, counterparty, created_at = row
        created = created_at if isinstance(created_at, datetime) else datetime.fromisoformat(str(created_at))
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        velocity = 0
        for other_idx, other in enumerate(normal):
            if other[1] != entity_id or other[2] != account_id:
                continue
            other_time = times[other_idx]
            if not isinstance(other_time, datetime):
                other_time = datetime.fromisoformat(str(other_time))
            if other_time.tzinfo is None:
                other_time = other_time.replace(tzinfo=timezone.utc)
            if abs((created - other_time).total_seconds()) <= 3600:
                velocity += 1
        account_currency = ACCOUNT_CURRENCY.search(str(account_id or ""))
        cross_border = bool(account_currency and counterparty and account_currency.group(1) != currency)
        vectors.append(
            feature_vector(
                float(amount or 0),
                max(1.0, float(velocity)),
                0.15 if counterparty else 0.65,
                created.hour,
                cross_border,
            )
        )
    return np.array(vectors, dtype=float).reshape((-1, len(FEATURE_NAMES))), len(normal)


def labeled_holdout() -> tuple[np.ndarray, np.ndarray, list[str]]:
    """Deterministic labeled test set: 300 normal rows + 300 anomalous rows."""
    rng = np.random.default_rng(123)
    rows: list[list[float]] = []
    labels: list[int] = []
    kinds: list[str] = []

    for i in range(300):
        if i < 150:
            amount = float(rng.lognormal(8.5, 0.8))
        else:
            amount = float(np.exp(rng.uniform(np.log(50_000), np.log(240_000))))
        rows.append(
            feature_vector(
                amount,
                float(rng.uniform(1, 4)),
                float(rng.uniform(0.02, 0.25)),
                int(rng.integers(8, 19)),
                bool(rng.binomial(1, 0.15)),
            )
        )
        labels.append(0)
        kinds.append("normal")

    off_hours = [0, 1, 2, 3, 4, 5, 21, 22, 23]
    for _ in range(60):
        anomalies = {
            "high_value": (
                rng.uniform(1_500_000, 5_000_000),
                rng.uniform(1, 4),
                rng.uniform(0.02, 0.25),
                int(rng.integers(8, 19)),
                bool(rng.binomial(1, 0.15)),
            ),
            "high_velocity": (
                rng.lognormal(8.5, 0.8),
                rng.uniform(10, 30),
                rng.uniform(0.02, 0.25),
                int(rng.integers(8, 19)),
                bool(rng.binomial(1, 0.15)),
            ),
            "high_risk": (
                rng.lognormal(8.5, 0.8),
                rng.uniform(1, 4),
                rng.uniform(0.7, 1.0),
                int(rng.integers(8, 19)),
                False,
            ),
            "off_hours": (
                rng.lognormal(8.5, 0.8),
                rng.uniform(1, 4),
                rng.uniform(0.02, 0.25),
                int(rng.choice(off_hours)),
                bool(rng.binomial(1, 0.15)),
            ),
            "combined": (
                rng.uniform(1_500_000, 5_000_000),
                rng.uniform(10, 30),
                rng.uniform(0.6, 1.0),
                int(rng.choice(off_hours)),
                True,
            ),
        }
        for kind, values in anomalies.items():
            rows.append(feature_vector(*values))
            labels.append(1)
            kinds.append(kind)

    return np.array(rows, dtype=float), np.array(labels, dtype=int), kinds


def evaluate(detector: AnomalyDetector, threshold: float = EVAL_THRESHOLD) -> dict[str, object]:
    matrix, labels, kinds = labeled_holdout()
    risks = detector.risk_scores(matrix)
    predicted = (risks >= threshold).astype(int)
    tp = int(((predicted == 1) & (labels == 1)).sum())
    tn = int(((predicted == 0) & (labels == 0)).sum())
    fp = int(((predicted == 1) & (labels == 0)).sum())
    fn = int(((predicted == 0) & (labels == 1)).sum())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    accuracy = (tp + tn) / len(labels)
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    by_kind: dict[str, float] = {}
    for kind in sorted(set(kinds)):
        mask = np.array([k == kind for k in kinds])
        by_kind[kind] = round(float(predicted[mask].mean()), 4)
    return {
        "threshold": threshold,
        "samples": int(len(labels)),
        "confusion": {"tp": tp, "tn": tn, "fp": fp, "fn": fn},
        "accuracy": round(accuracy, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "by_kind_positive_rate": by_kind,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the anomaly detection model.")
    parser.add_argument("--no-db", action="store_true", help="Use synthetic baseline only.")
    parser.add_argument("--contamination", type=float, default=0.04)
    args = parser.parse_args()

    load_dotenv(Path(__file__).resolve().parent.parent / ".env.local")
    real_matrix, real_count = (
        (np.empty((0, len(FEATURE_NAMES))), 0)
        if args.no_db
        else read_normal_transactions()
    )
    synthetic = _baseline_transactions()
    train_matrix = np.vstack([synthetic, real_matrix]) if len(real_matrix) else synthetic

    from sklearn.ensemble import IsolationForest

    iforest = IsolationForest(
        n_estimators=200,
        contamination=args.contamination,
        random_state=42,
    )
    iforest.fit(train_matrix)
    feature_stats = _feature_stats(train_matrix)
    model = AnomalyDetector(iforest, feature_stats)
    evaluation = evaluate(model)

    path = anomaly_model_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    artifact = {
        "model": model,
        "feature_names": FEATURE_NAMES,
        "version": "if-v2",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "samples": {
            "synthetic": int(len(synthetic)),
            "real_normal": int(real_count),
            "total": int(len(train_matrix)),
        },
        "contamination": args.contamination,
        "feature_stats": feature_stats,
        "evaluation": evaluation,
    }
    joblib.dump(artifact, path)
    meta_path = path.with_suffix(".meta.json")
    meta_path.write_text(
        json.dumps({k: v for k, v in artifact.items() if k != "model"}, indent=2),
        encoding="utf-8",
    )

    print(f"saved {path} ({len(train_matrix)} rows: {real_count} real normal + {len(synthetic)} synthetic)")
    print(
        "holdout accuracy={accuracy} precision={precision} recall={recall} f1={f1} ".format(**evaluation)
        + "confusion={confusion}".format(**evaluation)
    )
    print("by_kind_positive_rate={by_kind_positive_rate}".format(**evaluation))

    # Quick sanity report on typical transactions.
    samples = {
        "standard_240k": [240_000.0, 2.0, 0.15, 14, False],
        "standard_50k": [50_000.0, 1.0, 0.15, 11, False],
        "high_value_2.4m": [2_400_000.0, 1.0, 0.65, 20, True],
        "off_hours_spike": [5_000_000.0, 25.0, 0.95, 3, True],
    }
    for name, values in samples.items():
        vector = np.array([feature_vector(*values)], dtype=float)
        risk = float(model.risk_scores(vector)[0])
        print(f"{name:18s} normalized_risk={risk:.4f} outlier={bool(model.predict(vector)[0] == -1)}")


if __name__ == "__main__":
    main()
