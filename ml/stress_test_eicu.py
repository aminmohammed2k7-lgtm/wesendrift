"""Out-of-domain stress test on PhysioNet eICU Collaborative Research Database Demo v2.0.1.

Real US ICU stays. Not Ethiopian outpatient care. Open access, ODbL 1.0.
Model B is never trained on these rows.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

DATA = Path(__file__).resolve().parent / "data"


def load_eicu_pairs(data_dir: Path | None = None) -> pd.DataFrame:
    root = Path(data_dir) if data_dir else DATA
    labs = pd.read_csv(root / "lab.csv.gz", usecols=["patientunitstayid", "labresultoffset", "labname", "labresult"])
    name = labs["labname"].astype(str)
    inr = labs[name.str.contains("INR", case=False, na=False)].copy()
    inr["labresult"] = pd.to_numeric(inr["labresult"], errors="coerce")
    inr = inr[np.isfinite(inr["labresult"]) & (inr["labresult"] > 0.5) & (inr["labresult"] < 12)]
    inr = inr.sort_values(["patientunitstayid", "labresultoffset"])
    meds = pd.read_csv(root / "medication.csv.gz", usecols=["patientunitstayid", "drugname"])
    drug = meds["drugname"].astype(str)

    def ids(token: str) -> set:
        return set(meds.loc[drug.str.contains(token, case=False, na=False), "patientunitstayid"].unique())

    warfarin_ids = ids("warfarin")
    rif_ids = ids("rifamp")
    inhib_ids = ids("amiodarone") | ids("sulfamethoxazole") | ids("co-trimoxazole") | ids("metronidazole") | ids("fluconazole") | ids("ciprofloxacin")
    nsaid_ids = ids("aspirin") | ids("ibuprofen") | ids("naproxen") | ids("clopidogrel")
    patients = pd.read_csv(root / "patient.csv.gz", usecols=["patientunitstayid", "gender", "age", "admissionweight"])
    patients["age_num"] = pd.to_numeric(patients["age"].replace({"> 89": 90, ">89": 90}), errors="coerce")
    patients = patients.set_index("patientunitstayid")
    rows = []
    for stay, grp in inr.groupby("patientunitstayid"):
        if stay not in warfarin_ids or len(grp) < 2 or stay not in patients.index:
            continue
        meta = patients.loc[stay]
        if isinstance(meta, pd.DataFrame):
            meta = meta.iloc[0]
        age = float(meta["age_num"]) if np.isfinite(meta["age_num"]) else 60.0
        female = 1.0 if str(meta["gender"]).lower().startswith("f") else 0.0
        weight = pd.to_numeric(meta["admissionweight"], errors="coerce")
        weight = float(weight) if np.isfinite(weight) else 70.0
        history: list[float] = []
        days: list[float] = []
        for rec in grp.itertuples(index=False):
            history.append(float(rec.labresult))
            days.append(float(rec.labresultoffset) / (60.0 * 24.0))
            if len(history) < 2:
                continue
            prev = history[-2]
            nxt = history[-1]
            gap = max(0.25, days[-1] - days[-2])
            low, high, mid = 2.0, 3.0, 2.5
            window = history[:-1][-3:]
            slope = (history[-2] - history[-3]) / max(days[-2] - days[-3], 0.25) * 30.0 if len(history) >= 3 else 0.0
            rolling = float(np.std(window)) if len(window) >= 2 else 0.0
            flags = [1.0 if low <= x <= high else 0.0 for x in history[:-1]]
            rows.append({
                "patient_id": str(stay),
                "age": age,
                "female": female,
                "weight_kg": weight,
                "indication_valve": 0.0,
                "months_on_warfarin": 1.0,
                "weekly_dose_mg": 35.0,
                "comorbidity_count": 2.0,
                "prev_inr": prev,
                "last_inr_dist": (prev - mid) / 0.5,
                "last_inr_oor": int(prev < low or prev > high),
                "inr_slope_per_30d": slope,
                "rolling_sd": rolling,
                "prior_in_range_frac": float(np.mean(flags)),
                "n_prior_inrs": len(history) - 1,
                "days_since_last": gap,
                "rifampicin": 1.0 if stay in rif_ids else 0.0,
                "cyp_inhibitor": 1.0 if stay in inhib_ids else 0.0,
                "nsaid_antiplatelet": 1.0 if stay in nsaid_ids else 0.0,
                "missed_doses_7d": 0.0,
                "vitk_shift": 0.0,
                "herbal_use": 0.0,
                "acute_illness": 1.0,
                "recent_dose_change": 0.0,
                "y_low": int(nxt < low),
                "y_high": int(nxt > high),
                "y_oor": int(nxt < low or nxt > high),
                "next_inr": nxt,
            })
    return pd.DataFrame(rows)
