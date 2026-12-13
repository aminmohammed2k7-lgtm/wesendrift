"""Inductive Venn-ABERS calibration (Vovk and Petej, 2014) via PAVA."""

from __future__ import annotations

import numpy as np


def pava(y: np.ndarray, sample_weight: np.ndarray | None = None) -> np.ndarray:
    """Isotonic regression. `y` must already be ordered by increasing score."""
    y = np.asarray(y, dtype=float)
    n = y.shape[0]
    if n == 0:
        return y.copy()
    w = np.ones(n, dtype=float) if sample_weight is None else np.asarray(sample_weight, dtype=float)
    starts: list[int] = []
    ends: list[int] = []
    sums: list[float] = []
    weights: list[float] = []
    for i in range(n):
        starts.append(i)
        ends.append(i)
        sums.append(float(y[i]) * float(w[i]))
        weights.append(float(w[i]))
        while len(sums) >= 2 and sums[-2] / weights[-2] > sums[-1] / weights[-1]:
            sums[-2] += sums[-1]
            weights[-2] += weights[-1]
            ends[-2] = ends[-1]
            starts.pop()
            ends.pop()
            sums.pop()
            weights.pop()
    out = np.empty(n, dtype=float)
    for s, e, sm, wt in zip(starts, ends, sums, weights):
        out[s : e + 1] = sm / wt
    return out


def _insert_and_fit(scores: np.ndarray, labels: np.ndarray, s: float, label: float) -> float:
    scores = np.asarray(scores, dtype=float)
    labels = np.asarray(labels, dtype=float)
    order = np.argsort(scores, kind="mergesort")
    sc = scores[order]
    lb = labels[order]
    idx = int(np.searchsorted(sc, s, side="right"))
    sc2 = np.insert(sc, idx, s)
    lb2 = np.insert(lb, idx, label)
    fitted = pava(lb2)
    return float(fitted[idx])


def fit_ivap(scores: np.ndarray, labels: np.ndarray, n_knots: int = 200) -> dict:
    scores = np.asarray(scores, dtype=float)
    labels = np.asarray(labels, dtype=float)
    mask = np.isfinite(scores) & np.isfinite(labels)
    scores = scores[mask]
    labels = labels[mask]
    if scores.size < 5:
        raise ValueError("Venn-ABERS needs at least 5 calibration rows")
    qs = np.linspace(0.0, 1.0, n_knots)
    grid = np.unique(np.quantile(scores, qs))
    grid = np.unique(np.concatenate([grid, [scores.min(), scores.max()]]))
    p0 = np.empty(grid.shape[0], dtype=float)
    p1 = np.empty(grid.shape[0], dtype=float)
    for i, s in enumerate(grid):
        p0[i] = _insert_and_fit(scores, labels, float(s), 0.0)
        p1[i] = _insert_and_fit(scores, labels, float(s), 1.0)
    return {"s": grid.tolist(), "p0": p0.tolist(), "p1": p1.tolist()}


def predict_ivap(knots: dict, scores: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    grid = np.asarray(knots["s"], dtype=float)
    p0g = np.asarray(knots["p0"], dtype=float)
    p1g = np.asarray(knots["p1"], dtype=float)
    x = np.atleast_1d(np.asarray(scores, dtype=float))
    p0 = np.interp(x, grid, p0g)
    p1 = np.interp(x, grid, p1g)
    denom = 1.0 - p0 + p1
    p = np.divide(p1, denom, out=np.clip(p1, 0, 1), where=denom > 1e-12)
    p0 = np.clip(p0, 0.0, 1.0)
    p1 = np.clip(p1, 0.0, 1.0)
    p = np.clip(p, 0.0, 1.0)
    return p0, p1, p


def point_prob(p0: float, p1: float) -> float:
    denom = 1.0 - p0 + p1
    if denom <= 1e-12:
        return float(np.clip(p1, 0.0, 1.0))
    return float(np.clip(p1 / denom, 0.0, 1.0))
