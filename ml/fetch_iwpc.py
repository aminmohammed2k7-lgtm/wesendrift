"""Load a local IWPC file. Raw rows are never written to public/.

The file used here is a public redistribution of the IWPC supplement:
5,700 unique subject ids, 5,528 with a non-missing therapeutic dose.
That is not the 6,037-row filter some papers cite. Counts are whatever the file contains.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import pandas as pd

DEFAULT_PATH = Path(__file__).resolve().parent / "data" / "iwpc_full.csv"
LOW_DOSE_MG = 21.0
MODEL_A_FEATURES = [
    "age",
    "female",
    "weight_kg",
    "height_cm",
    "indication_valve",
    "amiodarone",
    "enzyme_inducer",
]


def _age_mid(value) -> float:
    text = str(value).strip()
    if text in {"", "nan", "None", "NA"}:
        return np.nan
    if text.startswith("90"):
        return 92.0
    cleaned = text.replace(" ", "")
    if "-" in cleaned:
        left, right = cleaned.split("-", 1)
        try:
            return (float(left) + float(right)) / 2.0
        except ValueError:
            return np.nan
    try:
        return float(cleaned)
    except ValueError:
        return np.nan


def _flag(series: pd.Series) -> np.ndarray:
    if series.dtype == object:
        return series.astype(str).str.strip().isin(["1", "1.0", "yes", "Yes", "true", "True"]).astype(float).to_numpy()
    return pd.to_numeric(series, errors="coerce").fillna(0).clip(0, 1).to_numpy()


def load_iwpc(path: Path | None = None) -> pd.DataFrame:
    src = Path(path) if path else DEFAULT_PATH
    if not src.exists():
        raise FileNotFoundError(
            f"IWPC file not found at {src}. Download it from PharmGKB after accepting their terms. Do not commit the raw file."
        )
    raw = pd.read_csv(src, low_memory=False).drop_duplicates(subset=["PharmGKB Subject ID"]).copy()
    dose = pd.to_numeric(raw["Therapeutic Dose of Warfarin"], errors="coerce")
    frame = pd.DataFrame({
        "subject_id": raw["PharmGKB Subject ID"].astype(str),
        "age": raw["Age"].map(_age_mid),
        "female": raw["Gender"].astype(str).str.lower().str.startswith("f").astype(float),
        "weight_kg": pd.to_numeric(raw["Weight (kg)"], errors="coerce"),
        "height_cm": pd.to_numeric(raw["Height (cm)"], errors="coerce"),
        "weekly_dose_mg": dose,
        "race": raw["Race"].fillna("Unknown").astype(str),
    })
    if "Valve Replacement" in raw.columns:
        frame["indication_valve"] = _flag(raw["Valve Replacement"])
    else:
        indication = raw.get("Indication for Warfarin Treatment", pd.Series("", index=raw.index)).astype(str)
        frame["indication_valve"] = indication.str.contains("valve", case=False, na=False).astype(float).to_numpy()
    if "Amiodarone (Cordarone)" in raw.columns:
        frame["amiodarone"] = _flag(raw["Amiodarone (Cordarone)"])
    else:
        meds = raw.get("Medications", pd.Series("", index=raw.index)).astype(str)
        frame["amiodarone"] = meds.str.contains("amiodarone", case=False, na=False).astype(float).to_numpy()
    inducer = np.zeros(len(raw), dtype=float)
    meds = raw.get("Medications", pd.Series("", index=raw.index)).astype(str)
    for col, token in [
        ("Carbamazepine (Tegretol)", "carbamazepine"),
        ("Phenytoin (Dilantin)", "phenytoin"),
        ("Rifampin or Rifampicin", "rifamp"),
    ]:
        if col in raw.columns:
            inducer = np.maximum(inducer, _flag(raw[col]))
        else:
            inducer = np.maximum(inducer, meds.str.contains(token, case=False, na=False).astype(float).to_numpy())
    frame["enzyme_inducer"] = inducer
    frame = frame[np.isfinite(frame["weekly_dose_mg"]) & (frame["weekly_dose_mg"] > 0) & (frame["weekly_dose_mg"] < 200)].copy()
    for col in ["age", "weight_kg", "height_cm"]:
        frame[col] = frame[col].fillna(float(frame[col].median()))
    frame["sensitive"] = (frame["weekly_dose_mg"] <= LOW_DOSE_MG).astype(int)
    frame["split"] = frame["subject_id"].map(_split_name)
    return frame.reset_index(drop=True)


def _split_name(subject_id: str) -> str:
    digest = hashlib.sha256(f"wesendrift-iwpc-{subject_id}".encode()).hexdigest()
    return "train" if int(digest[:8], 16) % 1000 < 800 else "test"


def race_group(label: str) -> str:
    text = str(label).lower()
    if "black" in text or "african" in text:
        return "Black or African American"
    if "asian" in text:
        return "Asian"
    if "white" in text:
        return "White"
    return "Unknown or other"
