"""Checks against the committed evidence file. Does not retrain."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "public" / "models" / "evidence-v1.json"
BUNDLE = ROOT / "public" / "models" / "wesendrift-v1.json"


def test_evidence_file_is_honest():
    data = json.loads(EVIDENCE.read_text())
    model_b = data["modelB"]
    null = model_b["baselines"]["shuffledLabelNull"]
    assert 0.45 <= null["auroc"] <= 0.55
    assert 0.45 <= null["meanAuroc"] <= 0.55
    assert null["permutationSeeds"] >= 20
    assert null["stdAuroc"] < 0.05
    high = model_b["high"]
    assert high["sensitivityAt060"] < 0.5
    assert high["sensitivityAt025"] > high["sensitivityAt060"]
    assert high["sensitivityAt035"] > high["sensitivityAt060"]
    slices = {row["slice"]: row for row in model_b["fairness"]}
    assert slices["age_60_or_older"]["postHocPlatt"]["ece"] < slices["age_60_or_older"]["ece"]
    assert slices["long_gap_over_45d"]["postHocPlatt"]["ece"] < slices["long_gap_over_45d"]["ece"]
    black = next(row for row in data["modelA"]["ancestryOnClinicalModel"] if row["race"] == "Black or African American")
    white = next(row for row in data["modelA"]["ancestryOnClinicalModel"] if row["race"] == "White")
    assert black["ece"] > white["ece"] * 2
    assert data["modelA"]["clinicalOnly"]["sensitivityAt060"] < 0.3
    assert model_b["low"]["auroc"] > null["auroc"]
    assert model_b["high"]["auroc"] > 0.8
    assert model_b["treeShapMaxAbsError"] < 1e-8
    conformal = model_b["conformal"]
    assert 0.85 <= conformal["empiricalCoverage"] <= 0.97
    assert conformal["labels"] == ["sub_therapeutic", "in_range", "supra_therapeutic"]
    assert model_b["baselines"]["mlp32x16"]["auroc"] > model_b["oorDecomposed"]["auroc"]
    assert all(gate["passed"] for gate in data["gates"])
    bundle = json.loads(BUNDLE.read_text())
    assert "recommendedDose" not in bundle
    assert "weekly_dose_mg" in bundle["featureNames"]
    assert "weekly_dose_mg" not in bundle["modelA_iwpcSensitivity"]["featureNames"]
    assert bundle["modelA_iwpcSensitivity"]["featureNames"] == [
        "age",
        "female",
        "weight_kg",
        "height_cm",
        "indication_valve",
        "amiodarone",
        "enzyme_inducer",
    ]
    assert bundle["conformal3Class"]["labels"] == conformal["labels"]
    assert data["modelA"]["rawRowsCommitted"] is False
    assert data["modelA"]["withDoseUpperBound"]["auroc"] == 1.0
    assert data["eicuDemo"]["oor"]["auroc"] < 0.55


def test_rosendaal_unit():
    from ml.simulate_ethiopian_cohort import rosendaal_ttr

    assert rosendaal_ttr([2.2, 2.4], [0, 30], 2.0, 3.0) == 1
    assert rosendaal_ttr([4.0, 4.0], [0, 10], 2.0, 3.0) == 0
