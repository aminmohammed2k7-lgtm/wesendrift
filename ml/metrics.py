"""Metric helpers. Every number in the evidence file is computed here."""

from __future__ import annotations

import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score


def safe_auroc(y, p) -> float | None:
    y = np.asarray(y).astype(int)
    if y.min() == y.max():
        return None
    return float(roc_auc_score(y, p))


def safe_prauc(y, p) -> float | None:
    y = np.asarray(y).astype(int)
    if y.min() == y.max():
        return None
    return float(average_precision_score(y, p))


def safe_brier(y, p) -> float:
    return float(brier_score_loss(np.asarray(y).astype(int), np.clip(p, 0, 1)))


def expected_calibration_error(y, p, bins: int = 10) -> tuple[float, list[dict]]:
    y = np.asarray(y).astype(float)
    p = np.clip(np.asarray(p).astype(float), 0, 1)
    edges = np.linspace(0.0, 1.0, bins + 1)
    total = 0.0
    rows = []
    n = len(y)
    for i in range(bins):
        lo, hi = edges[i], edges[i + 1]
        if i == bins - 1:
            mask = (p >= lo) & (p <= hi)
        else:
            mask = (p >= lo) & (p < hi)
        count = int(mask.sum())
        if count == 0:
            rows.append({"lo": float(lo), "hi": float(hi), "n": 0, "meanPred": None, "fracPos": None})
            continue
        mean_pred = float(p[mask].mean())
        frac = float(y[mask].mean())
        total += (count / n) * abs(frac - mean_pred)
        rows.append({"lo": float(lo), "hi": float(hi), "n": count, "meanPred": mean_pred, "fracPos": frac})
    return float(total), rows


def pack_binary(y, p) -> dict:
    ece, bins = expected_calibration_error(y, p)
    return {
        "n": int(len(y)),
        "positives": int(np.asarray(y).sum()),
        "auroc": safe_auroc(y, p),
        "prAuc": safe_prauc(y, p),
        "brier": safe_brier(y, p),
        "ece": ece,
        "reliability": bins,
    }
