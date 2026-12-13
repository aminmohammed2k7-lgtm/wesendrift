"""Leakage-free feature math shared by training and the browser contract."""

from __future__ import annotations

import numpy as np

FEATURE_NAMES = [
    "age",
    "female",
    "weight_kg",
    "indication_valve",
    "months_on_warfarin",
    "weekly_dose_mg",
    "comorbidity_count",
    "prev_inr",
    "last_inr_dist",
    "last_inr_oor",
    "inr_slope_per_30d",
    "rolling_sd",
    "prior_in_range_frac",
    "n_prior_inrs",
    "days_since_last",
    "rifampicin",
    "cyp_inhibitor",
    "nsaid_antiplatelet",
    "missed_doses_7d",
    "vitk_shift",
    "herbal_use",
    "acute_illness",
    "recent_dose_change",
]

MODEL_A_FEATURES = [
    "age",
    "female",
    "weight_kg",
    "height_cm",
    "indication_valve",
    "amiodarone",
    "enzyme_inducer",
]


def target_bounds(indication_valve: float) -> tuple[float, float]:
    if indication_valve >= 0.5:
        return 2.5, 3.5
    return 2.0, 3.0


def in_range_time_fraction(x1: float, x2: float, low: float, high: float) -> float:
    if x1 == x2:
        return 1.0 if low <= x1 <= high else 0.0
    span = abs(x2 - x1)
    overlap = max(0.0, min(max(x1, x2), high) - max(min(x1, x2), low))
    return overlap / span


def rosendaal_ttr(inrs: list[float], gaps: list[float], low: float, high: float) -> float | None:
    """Duration-weighted Rosendaal TTR. gaps[i] is days between inrs[i] and inrs[i+1]."""
    if len(inrs) < 2 or len(gaps) != len(inrs) - 1:
        return None
    total = 0.0
    inside = 0.0
    for i, gap in enumerate(gaps):
        if gap <= 0:
            continue
        total += gap
        inside += gap * in_range_time_fraction(inrs[i], inrs[i + 1], low, high)
    if total <= 0:
        return None
    return inside / total


def build_feature_vector(
    *,
    age: float,
    female: float,
    weight_kg: float,
    indication_valve: float,
    months_on_warfarin: float,
    weekly_dose_mg: float,
    comorbidity_count: float,
    inr_values: list[float],
    inr_days: list[float],
    days_since_last: float,
    rifampicin: float,
    cyp_inhibitor: float,
    nsaid_antiplatelet: float,
    missed_doses_7d: float,
    vitk_shift: float,
    herbal_use: float,
    acute_illness: float,
    recent_dose_change: float,
) -> np.ndarray:
    if len(inr_values) == 0:
        raise ValueError("at least one INR is required")
    order = np.argsort(np.asarray(inr_days, dtype=float))
    values = [float(inr_values[i]) for i in order]
    days = [float(inr_days[i]) for i in order]
    low, high = target_bounds(indication_valve)
    mid = 0.5 * (low + high)
    half = 0.5 * (high - low)
    prev = values[-1]
    dist = (prev - mid) / half
    oor = 1.0 if prev < low or prev > high else 0.0
    if len(values) >= 2:
        gap = max(days[-1] - days[-2], 1e-6)
        slope = (values[-1] - values[-2]) / gap * 30.0
    else:
        slope = 0.0
    window = values[-3:]
    if len(window) >= 2:
        rolling = float(np.std(np.asarray(window, dtype=float), ddof=0))
    else:
        rolling = 0.0
    inside = sum(1.0 for v in values if low <= v <= high)
    frac = inside / len(values)
    return np.asarray(
        [
            age,
            female,
            weight_kg,
            indication_valve,
            months_on_warfarin,
            weekly_dose_mg,
            comorbidity_count,
            prev,
            dist,
            oor,
            slope,
            rolling,
            frac,
            float(len(values)),
            days_since_last,
            rifampicin,
            cyp_inhibitor,
            nsaid_antiplatelet,
            missed_doses_7d,
            vitk_shift,
            herbal_use,
            acute_illness,
            recent_dose_change,
        ],
        dtype=np.float64,
    )
