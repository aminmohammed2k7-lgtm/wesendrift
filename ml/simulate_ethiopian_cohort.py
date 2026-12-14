"""Mechanistic Ethiopian longitudinal INR simulator.

Synthetic. Not a hospital extract. Seed 20261216.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

SEED = 20261216
N_PATIENTS = 2000
N_VISITS = 6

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


def rosendaal_ttr(values: list[float], day_marks: list[float], low: float, high: float) -> float | None:
    if len(values) < 2:
        return None
    numer = 0.0
    denom = 0.0
    for i in range(len(values) - 1):
        dt = float(day_marks[i + 1] - day_marks[i])
        if dt <= 0:
            continue
        a = float(values[i])
        b = float(values[i + 1])
        if a == b:
            frac = 1.0 if low <= a <= high else 0.0
        else:
            lo_i, hi_i = (a, b) if a < b else (b, a)
            overlap = max(0.0, min(hi_i, high) - max(lo_i, low))
            frac = overlap / (hi_i - lo_i)
        numer += frac * dt
        denom += dt
    if denom <= 0:
        return None
    return numer / denom


def _inr_from_exposure(exposure: float, rng: np.random.Generator) -> float:
    ec50 = 0.92
    hill = 2.1
    e = max(exposure, 0.01)
    mean = 1.0 + 8.0 * (e**hill) / (ec50**hill + e**hill)
    return float(np.clip(mean + rng.normal(0.0, 0.28), 1.0, 8.5))


def exposure_from_weekly_dose(current_dose: float, clearance: float, dose_scale: float = 70.0) -> float:
    """Map the recorded weekly dose back to latent exposure.

    A dose change updates `current_dose` by the full factor, including a second
    change. Exposure has to follow that cumulative dose. Multiplying only the
    latest factor onto the visit-0 exposure disagrees with `weekly_dose_mg`.
    """
    return float(current_dose) / (float(clearance) * float(dose_scale))


def _ideal_exposure(target_mid: float) -> float:
    lo, hi = 0.05, 4.0
    ec50 = 0.92
    hill = 2.1
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        pred = 1.0 + 8.0 * (mid**hill) / (ec50**hill + mid**hill)
        if pred < target_mid:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def simulate(n_patients: int = N_PATIENTS, n_visits: int = N_VISITS, seed: int = SEED) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows: list[dict] = []
    for i in range(n_patients):
        age = float(np.clip(rng.normal(42, 14), 18, 82))
        female = int(rng.random() < 0.58)
        weight = float(np.clip(rng.normal(60 if female else 68, 11), 40, 115))
        valve = int(rng.random() < 0.46)
        months = float(np.clip(rng.lognormal(mean=2.2, sigma=0.7), 0.5, 120))
        comorbidities = int(np.clip(rng.poisson(1.1), 0, 6))
        d36y = int(rng.random() < 0.16)
        cyp_red = int(rng.random() < 0.14)
        rural = int(rng.random() < 0.38)
        low, high = (2.5, 3.5) if valve else (2.0, 3.0)
        mid = 0.5 * (low + high)
        clearance = (weight / 70.0) ** 0.75
        clearance *= 0.84 if cyp_red else 1.0
        clearance *= 1.28 if d36y else 1.0
        clearance *= 0.985 ** max(0.0, age - 40.0)
        ideal_e = _ideal_exposure(mid)
        early = 1.15 if months < 12 else 1.0
        dose_scale = 70.0
        current_dose = float(
            np.clip(ideal_e * 0.82 * float(np.exp(rng.normal(0.0, 0.30 * early))) * clearance * dose_scale, 7.0, 90.0)
        )
        history_inr = [_inr_from_exposure(exposure_from_weekly_dose(current_dose, clearance, dose_scale), rng)]
        history_day = [0.0]
        for v in range(n_visits):
            if rural:
                gap = float(np.clip(rng.lognormal(mean=np.log(62), sigma=0.35), 21, 140))
            else:
                gap = float(np.clip(rng.lognormal(mean=np.log(28), sigma=0.40), 7, 90))
            rif = int(rng.random() < (0.08 if rng.random() < 0.5 else 0.04))
            inhib = int(rng.random() < 0.11)
            nsaid = int(rng.random() < 0.14)
            missed = int(rng.integers(0, 5)) if rng.random() < 0.28 else 0
            vitk_roll = rng.random()
            vitk = 1 if vitk_roll < 0.12 else (-1 if vitk_roll < 0.20 else 0)
            herbal = int(rng.random() < 0.18)
            illness = int(rng.random() < 0.10)
            dose_change = int(rng.random() < 0.12)
            if dose_change:
                factor = 0.75 if rng.random() < 0.5 else 1.30
                current_dose = float(np.clip(current_dose * factor, 7.0, 90.0))
            prev = history_inr[-1]
            if len(history_inr) >= 2:
                slope = (history_inr[-1] - history_inr[-2]) / max(history_day[-1] - history_day[-2], 1.0) * 30.0
            else:
                slope = 0.0
            window = history_inr[-3:]
            rolling = float(np.std(window)) if len(window) >= 2 else 0.0
            in_range_flags = [1.0 if low <= x <= high else 0.0 for x in history_inr]
            dist = (prev - mid) / (0.5 * (high - low))
            adherence = max(0.35, 1.0 - 0.12 * missed)
            exposure = exposure_from_weekly_dose(current_dose, clearance, dose_scale) * adherence
            exposure *= 0.55 if rif else 1.0
            exposure *= 1.55 if inhib else 1.0
            exposure *= 1.12 if nsaid else 1.0
            exposure *= 1.08 if herbal else 1.0
            exposure *= 1.22 if illness else 1.0
            if vitk == 1:
                exposure *= 0.68
            elif vitk == -1:
                exposure *= 1.32
            exposure *= float(np.exp(rng.normal(0.0, 0.07 + 0.0024 * gap)))
            nxt = _inr_from_exposure(exposure, rng)
            day = history_day[-1] + gap
            y_low = int(nxt < low)
            y_high = int(nxt > high)
            if y_low:
                y_class = "sub_therapeutic"
            elif y_high:
                y_class = "supra_therapeutic"
            else:
                y_class = "in_range"
            rows.append({
                "patient_id": f"sim-{i:04d}",
                "visit": v,
                "age": age,
                "female": female,
                "weight_kg": weight,
                "indication_valve": valve,
                "months_on_warfarin": months,
                "weekly_dose_mg": current_dose,
                "comorbidity_count": comorbidities,
                "prev_inr": prev,
                "last_inr_dist": dist,
                "last_inr_oor": int(prev < low or prev > high),
                "inr_slope_per_30d": slope,
                "rolling_sd": rolling,
                "prior_in_range_frac": float(np.mean(in_range_flags)),
                "n_prior_inrs": len(history_inr),
                "days_since_last": gap,
                "rifampicin": rif,
                "cyp_inhibitor": inhib,
                "nsaid_antiplatelet": nsaid,
                "missed_doses_7d": missed,
                "vitk_shift": vitk,
                "herbal_use": herbal,
                "acute_illness": illness,
                "recent_dose_change": dose_change,
                "target_low": low,
                "target_high": high,
                "next_inr": nxt,
                "y_low": y_low,
                "y_high": y_high,
                "y_oor": int(y_low or y_high),
                "y_class": y_class,
                "vkorc1_d36y": d36y,
                "cyp2c9_reduced": cyp_red,
                "rural": rural,
                "day": day,
            })
            history_inr.append(nxt)
            history_day.append(day)
            months += gap / 30.4
    frame = pd.DataFrame(rows)
    ttrs = []
    for _, grp in frame.groupby("patient_id"):
        grp = grp.sort_values("visit")
        vals = [float(grp.iloc[0]["prev_inr"])] + grp["next_inr"].astype(float).tolist()
        days = [0.0]
        cursor = 0.0
        for gap in grp["days_since_last"].astype(float):
            cursor += float(gap)
            days.append(cursor)
        ttr = rosendaal_ttr(vals, days, float(grp.iloc[0]["target_low"]), float(grp.iloc[0]["target_high"]))
        if ttr is not None:
            ttrs.append(ttr)
    frame.attrs["mean_ttr"] = float(np.mean(ttrs)) if ttrs else float("nan")
    return frame


if __name__ == "__main__":
    df = simulate(n_patients=N_PATIENTS)
    print(round(df.attrs["mean_ttr"], 3), df.y_class.value_counts(normalize=True).round(3).to_dict())
