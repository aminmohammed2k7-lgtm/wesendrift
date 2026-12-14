"""Train WesenDrift and export only metrics this process computes."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from ml.features import FEATURE_NAMES, MODEL_A_FEATURES, build_feature_vector
from ml.simulate_ethiopian_cohort import SEED, simulate
from ml.stress_test_eicu import load_eicu_pairs
from ml.treeshap import ensemble_predict, ensemble_shap, export_tree, tree_from_sklearn
from ml.venn_abers import fit_ivap, predict_ivap

ROOT = Path(__file__).resolve().parents[1]
LABELS = ["sub_therapeutic", "in_range", "supra_therapeutic"]
LOW_TREES = 50
HIGH_TREES = 50
DIRECT_TREES = 30
NULL_TREES = 20
MODELA_TREES = 40


def _jsonable(value):
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    if isinstance(value, (np.floating, float)):
        number = float(value)
        return None if not np.isfinite(number) else number
    if isinstance(value, (np.integer, int)) and not isinstance(value, bool):
        return int(value)
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    return value


def dump_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(_jsonable(payload), indent=2) + "\n")


def cohort_summary(frame: pd.DataFrame) -> dict:
    labels = frame["y_class"]
    if getattr(labels.dtype, "kind", "") == "O":
        sub = float((labels == "sub_therapeutic").mean())
        inside = float((labels == "in_range").mean())
        supra = float((labels == "supra_therapeutic").mean())
    else:
        sub = float((labels == 0).mean())
        inside = float((labels == 1).mean())
        supra = float((labels == 2).mean())
    return {
        "nPatients": int(frame["patient_id"].nunique()),
        "nTransitions": int(len(frame)),
        "meanRosendaalTtr": float(frame.attrs.get("mean_ttr")),
        "fractionSubtherapeutic": sub,
        "fractionInRange": inside,
        "fractionSupratherapeutic": supra,
        "label": "mechanistic simulation, not clinic records",
        "seed": SEED,
    }


def class_codes(frame: pd.DataFrame) -> np.ndarray:
    labels = frame["y_class"]
    if getattr(labels.dtype, "kind", "") == "O":
        return labels.map({"sub_therapeutic": 0, "in_range": 1, "supra_therapeutic": 2}).to_numpy(dtype=int)
    return labels.to_numpy(dtype=int)


def ece_score(y, p, bins: int = 10):
    y = np.asarray(y, dtype=float)
    p = np.asarray(p, dtype=float)
    edges = np.linspace(0.0, 1.0, bins + 1)
    total = max(len(y), 1)
    acc = 0.0
    rows = []
    for i in range(bins):
        hi = edges[i + 1]
        mask = (p >= edges[i]) & (p <= hi if i == bins - 1 else p < hi)
        n = int(mask.sum())
        if n == 0:
            continue
        observed = float(y[mask].mean())
        confidence = float(p[mask].mean())
        acc += (n / total) * abs(observed - confidence)
        rows.append({"lo": float(edges[i]), "hi": float(hi), "n": n, "confidence": confidence, "observed": observed})
    return float(acc), rows


def safe_auroc(y, p):
    y = np.asarray(y)
    if len(y) == 0 or len(np.unique(y)) < 2:
        return None
    return float(roc_auc_score(y, p))


def binary_report(y, p) -> dict:
    y = np.asarray(y, dtype=float)
    p = np.clip(np.asarray(p, dtype=float), 1e-6, 1 - 1e-6)
    ece, rows = ece_score(y, p)
    return {
        "n": int(len(y)),
        "positives": int(y.sum()),
        "auroc": safe_auroc(y, p),
        "prAuc": float(average_precision_score(y, p)) if len(np.unique(y)) > 1 else None,
        "brier": float(brier_score_loss(y, p)),
        "ece": ece,
        "sensitivityAt060": float(((p >= 0.60) & (y == 1)).sum() / max(float(y.sum()), 1.0)),
        "sensitivityAt025": float(((p >= 0.25) & (y == 1)).sum() / max(float(y.sum()), 1.0)),
        "sensitivityAt035": float(((p >= 0.35) & (y == 1)).sum() / max(float(y.sum()), 1.0)),
        "specificityAt060": float(((p < 0.60) & (y == 0)).sum() / max(float((y == 0).sum()), 1.0)),
        "specificityAt025": float(((p < 0.25) & (y == 0)).sum() / max(float((y == 0).sum()), 1.0)),
        "specificityAt035": float(((p < 0.35) & (y == 0)).sum() / max(float((y == 0).sum()), 1.0)),
        "reliability": rows,
    }


def strip_reliability(report: dict) -> dict:
    return {k: v for k, v in report.items() if k != "reliability"}


def fit_gbdt(x, y, trees: int, seed: int) -> GradientBoostingClassifier:
    model = GradientBoostingClassifier(
        n_estimators=trees, max_depth=4, learning_rate=0.06, subsample=0.85, random_state=seed
    )
    model.fit(x, np.asarray(y).astype(int))
    return model


def pack_model(model, x_ref):
    raw = model.decision_function(x_ref[:64])
    leaf_sum = np.zeros(len(raw))
    for estimator in model.estimators_[:, 0]:
        leaf_sum += estimator.predict(x_ref[:64])
    init = float(np.median(raw - model.learning_rate * leaf_sum))
    packed = [tree_from_sklearn(estimator.tree_, model.learning_rate) for estimator in model.estimators_[:, 0]]
    exported = [export_tree(tree) for tree in packed]
    check = np.array([ensemble_predict(packed, row, init) for row in x_ref[:24]])
    if np.max(np.abs(check - model.decision_function(x_ref[:24]))) > 1e-6:
        raise RuntimeError("exported trees do not match sklearn decision_function")
    return init, packed, exported


def sigmoid(z):
    z = np.clip(np.asarray(z, dtype=float), -30, 30)
    return 1.0 / (1.0 + np.exp(-z))


def calibrated_from_margins(margins, table):
    return predict_ivap(table, sigmoid(margins))


def class_probabilities(p_low, p_high):
    p_in = np.clip(1.0 - p_low - p_high, 0, None)
    stacked = np.column_stack([p_low, p_in, p_high])
    return stacked / np.maximum(stacked.sum(axis=1, keepdims=True), 1e-12)


def conformal_quantile(probs, y_class, alpha=0.10):
    scores = 1.0 - probs[np.arange(len(y_class)), y_class.astype(int)]
    n = len(scores)
    k = min(max(int(np.ceil((n + 1) * (1.0 - alpha))), 1), n)
    return float(np.sort(scores)[k - 1])


def sets_from_probs(probs, q_hat):
    out = []
    for row in probs:
        chosen = [LABELS[i] for i in range(3) if 1.0 - float(row[i]) <= q_hat + 1e-12]
        out.append(chosen or list(LABELS))
    return out


def split_ids(frame):
    rng = np.random.Generator(np.random.PCG64(SEED))
    ids = np.array(sorted(frame["patient_id"].unique()))
    rng.shuffle(ids)
    n = len(ids)
    a, b = int(n * 0.60), int(n * 0.80)
    return {"fit": set(ids[:a]), "cal": set(ids[a:b]), "test": set(ids[b:])}


def case_vector(case):
    return build_feature_vector(
        age=case["age"],
        female=case["female"],
        weight_kg=case["weightKg"],
        indication_valve=case["indicationValve"],
        months_on_warfarin=case["monthsOnWarfarin"],
        weekly_dose_mg=case["weeklyDoseMg"],
        comorbidity_count=case["comorbidityCount"],
        inr_values=[point["inr"] for point in case["inrs"]],
        inr_days=[point["day"] for point in case["inrs"]],
        days_since_last=case["daysSinceLast"],
        rifampicin=case["rifampicin"],
        cyp_inhibitor=case["cypInhibitor"],
        nsaid_antiplatelet=case["nsaid"],
        missed_doses_7d=case["missedDoses7d"],
        vitk_shift=case["vitkShift"],
        herbal_use=case["herbal"],
        acute_illness=case["acuteIllness"],
        recent_dose_change=case["recentDoseChange"],
    )


def train_model_a():
    path = ROOT / "ml" / "data" / "iwpc.pkl"
    if not path.exists():
        return {"evidence": {"status": "not_trained", "reason": "IWPC file missing. No metrics invented."}, "bundle": None}
    raw = pd.read_pickle(path)
    dose = pd.to_numeric(raw["Therapeutic Dose of Warfarin"], errors="coerce")
    age_map = {
        "10 - 19": 15, "20 - 29": 25, "30 - 39": 35, "40 - 49": 45, "50 - 59": 55,
        "60 - 69": 65, "70 - 79": 75, "80 - 89": 85, "90+": 92,
    }
    frame = pd.DataFrame({
        "subject_id": raw["PharmGKB Subject ID"].astype(str),
        "age": raw["Age"].map(age_map),
        "female": raw["Gender"].astype(str).str.lower().eq("female").astype(float),
        "weight_kg": pd.to_numeric(raw["Weight (kg)"], errors="coerce"),
        "height_cm": pd.to_numeric(raw["Height (cm)"], errors="coerce"),
        "indication_valve": pd.to_numeric(raw["Valve Replacement"], errors="coerce").fillna(0).ge(0.5).astype(float),
        "amiodarone": pd.to_numeric(raw["Amiodarone (Cordarone)"], errors="coerce").fillna(0).ge(0.5).astype(float),
        "enzyme_inducer": (
            pd.to_numeric(raw["Carbamazepine (Tegretol)"], errors="coerce").fillna(0)
            + pd.to_numeric(raw["Phenytoin (Dilantin)"], errors="coerce").fillna(0)
            + pd.to_numeric(raw["Rifampin or Rifampicin"], errors="coerce").fillna(0)
        ).ge(0.5).astype(float),
        "weekly_dose_mg": dose,
        "race": raw["Race (OMB)"].fillna("Unknown").astype(str),
        "cyp_genotype": raw["Cyp2C9 genotypes"].astype(str),
        "gender_missing": raw["Gender"].isna(),
    })
    indication = raw["Indication for Warfarin Treatment"].astype(str)
    frame.loc[indication.str.contains("valve", case=False, na=False), "indication_valve"] = 1.0
    n_dosed = int(dose.notna().sum())
    frame = frame.loc[frame["weekly_dose_mg"].notna() & frame["age"].notna() & ~frame["gender_missing"]].copy()

    def role(subject: str) -> str:
        bucket = int(hashlib.sha256(f"{SEED}:{subject}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
        if bucket < 0.64:
            return "fit"
        if bucket < 0.80:
            return "cal"
        return "test"

    frame["split"] = frame["subject_id"].map(role)
    fit = frame["split"].eq("fit")
    for col in ("weight_kg", "height_cm"):
        frame[col] = frame[col].fillna(float(frame.loc[fit, col].median()))
    y = (frame["weekly_dose_mg"] <= 21).astype(float).to_numpy()
    x_clinical = frame[MODEL_A_FEATURES].to_numpy(float)
    x_dose = frame[MODEL_A_FEATURES + ["weekly_dose_mg"]].to_numpy(float)
    fit_m = fit.to_numpy()
    cal_m = frame["split"].eq("cal").to_numpy()
    test_m = frame["split"].eq("test").to_numpy()
    clinical = fit_gbdt(x_clinical[fit_m], y[fit_m], MODELA_TREES, SEED + 7)
    with_dose = fit_gbdt(x_dose[fit_m], y[fit_m], MODELA_TREES, SEED + 8)
    init, _trees, exported = pack_model(clinical, x_clinical[fit_m])
    table = fit_ivap(sigmoid(clinical.decision_function(x_clinical[cal_m])), y[cal_m], 40)
    p_test = calibrated_from_margins(clinical.decision_function(x_clinical[test_m]), table)[2]
    dose_p = with_dose.predict_proba(x_dose[test_m])[:, 1]
    ancestry = []
    races = frame.loc[test_m, "race"].to_numpy()
    for race in ["White", "Asian", "Black or African American", "Unknown"]:
        mask = races == race
        if int(mask.sum()) < 25 or len(np.unique(y[test_m][mask])) < 2:
            ancestry.append({"race": race, "n": int(mask.sum()), "auroc": None, "ece": None})
            continue
        report = binary_report(y[test_m][mask], p_test[mask])
        ancestry.append({"race": race, "n": report["n"], "auroc": report["auroc"], "ece": report["ece"], "model": "clinical_only"})
    genotypes = frame["cyp_genotype"].astype(str)
    return {
        "evidence": {
            "status": "trained",
            "sourceFileName": path.name,
            "fileSha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "nWithRecordedDose": n_dosed,
            "nAnalyzed": int(len(frame)),
            "droppedMissingAgeOrGender": n_dosed - int(len(frame)),
            "label": "sensitive if stable weekly therapeutic dose <= 21 mg",
            "deployed": "clinical_only",
            "whyClinicalOnlyIsDeployed": "Predicting a dose threshold from the dose itself is circular. The badge uses the clinical-only model. The with-dose AUROC is reported as an upper bound.",
            "clinicalOnly": strip_reliability(binary_report(y[test_m], p_test)),
            "withDoseUpperBound": strip_reliability(binary_report(y[test_m], dose_p)),
            "ancestryOnClinicalModel": ancestry,
            "alleleCounts": {
                "n": int(len(frame)),
                "cyp2c9_star5": int(genotypes.str.contains(r"\*5", regex=True).sum()),
                "cyp2c9_star6": int(genotypes.str.contains(r"\*6", regex=True).sum()),
                "cyp2c9_star8": int(genotypes.str.contains(r"\*8", regex=True).sum()),
                "cyp2c9_star11": int(genotypes.str.contains(r"\*11", regex=True).sum()),
                "note": "African-specific CYP2C9 alleles are almost absent. VKORC1 D36Y is not measured in IWPC.",
            },
            "fit": int(fit_m.sum()),
            "calibration": int(cal_m.sum()),
            "test": int(test_m.sum()),
            "rawRowsCommitted": False,
        },
        "bundle": {
            "featureNames": MODEL_A_FEATURES,
            "label": "clinical-only sensitivity phenotype, dose excluded",
            "initMargin": init,
            "learningRate": 0.06,
            "imputeMedians": {
                "weight_kg": float(frame.loc[fit, "weight_kg"].median()),
                "height_cm": float(frame.loc[fit, "height_cm"].median()),
            },
            "trees": exported,
            "vennAbers": {k: table[k] for k in ("s", "p0", "p1")},
        },
    }


def run_eicu(low, high, low_table, high_table, q_hat):
    try:
        pairs = load_eicu_pairs()
    except FileNotFoundError as exc:
        return {"status": "skipped", "reason": str(exc)}
    if pairs.empty:
        return {"status": "no_pairs", "nPairs": 0}
    matrix = pairs[FEATURE_NAMES].to_numpy(float)
    labels = pairs["y_oor"].to_numpy(float)
    p_low = calibrated_from_margins(low.decision_function(matrix), low_table)[2]
    p_high = calibrated_from_margins(high.decision_function(matrix), high_table)[2]
    scores = np.clip(p_low + p_high, 0, 1)
    sets = sets_from_probs(class_probabilities(p_low, p_high), q_hat)
    return {
        "status": "scored",
        "database": "PhysioNet eICU Collaborative Research Database Demo v2.0.1",
        "license": "ODC Open Database License v1.0",
        "setting": "US ICU, not Ethiopian outpatient care",
        "nStays": int(pairs["patient_id"].nunique()),
        "nPairs": int(len(pairs)),
        "positiveFraction": float(labels.mean()),
        "meanGapDays": float(pairs["days_since_last"].mean()),
        "oor": strip_reliability(binary_report(labels, scores)),
        "meanConformalSetSize": float(np.mean([len(item) for item in sets])),
        "multiStateFraction": float(np.mean([len(item) >= 2 for item in sets])),
        "imputation": "Valve status is unknown so the 2.0 to 3.0 window is assumed. Months on warfarin is set to 1 and weekly dose to 35 mg because the demo extract does not record the outpatient regimen. Diet and adherence fields are 0. Acute illness is set to 1 for every ICU stay.",
    }


def train_once():
    frame = simulate()
    summary = cohort_summary(frame)
    groups = split_ids(frame)
    overlap = len(groups["fit"] & groups["cal"]) + len(groups["fit"] & groups["test"]) + len(groups["cal"] & groups["test"])
    part = {name: frame["patient_id"].isin(list(ids)).to_numpy() for name, ids in groups.items()}
    x = frame[FEATURE_NAMES].to_numpy(float)
    y_low = frame["y_low"].to_numpy(float)
    y_high = frame["y_high"].to_numpy(float)
    y_oor = frame["y_oor"].to_numpy(float)
    y_class = class_codes(frame)
    low = fit_gbdt(x[part["fit"]], y_low[part["fit"]], LOW_TREES, SEED)
    high = fit_gbdt(x[part["fit"]], y_high[part["fit"]], HIGH_TREES, SEED + 1)
    direct = fit_gbdt(x[part["fit"]], y_oor[part["fit"]], DIRECT_TREES, SEED + 2)
    shuffled = y_oor[part["fit"]].copy()
    np.random.Generator(np.random.PCG64(SEED + 3)).shuffle(shuffled)
    null_model = fit_gbdt(x[part["fit"]], shuffled, NULL_TREES, SEED + 4)
    null_seed_scores = []
    for perm_i in range(30):
        perm = y_oor[part["fit"]].copy()
        np.random.Generator(np.random.PCG64(SEED + 100 + perm_i)).shuffle(perm)
        perm_model = fit_gbdt(x[part["fit"]], perm, NULL_TREES, SEED + 200 + perm_i)
        null_seed_scores.append(safe_auroc(y_oor[part["test"]], perm_model.predict_proba(x[part["test"]])[:, 1]))
    null_arr = np.asarray([score for score in null_seed_scores if score is not None], dtype=float)
    logistic = make_pipeline(StandardScaler(), LogisticRegression(max_iter=400, random_state=SEED))
    logistic.fit(x[part["fit"]], y_oor[part["fit"]].astype(int))
    mlp = make_pipeline(StandardScaler(), MLPClassifier(hidden_layer_sizes=(32, 16), max_iter=80, random_state=SEED))
    mlp.fit(x[part["fit"]], y_oor[part["fit"]].astype(int))
    init_low, trees_low, export_low = pack_model(low, x[part["fit"]])
    init_high, trees_high, export_high = pack_model(high, x[part["fit"]])
    low_table = fit_ivap(sigmoid(low.decision_function(x[part["cal"]])), y_low[part["cal"]], 60)
    high_table = fit_ivap(sigmoid(high.decision_function(x[part["cal"]])), y_high[part["cal"]], 60)
    te = part["test"]
    raw_low = sigmoid(low.decision_function(x[te]))
    p_low = calibrated_from_margins(low.decision_function(x[te]), low_table)[2]
    p_high = calibrated_from_margins(high.decision_function(x[te]), high_table)[2]
    p_oor = np.clip(p_low + p_high, 0, 1)
    cal_probs = class_probabilities(
        calibrated_from_margins(low.decision_function(x[part["cal"]]), low_table)[2],
        calibrated_from_margins(high.decision_function(x[part["cal"]]), high_table)[2],
    )
    q_hat = conformal_quantile(cal_probs, y_class[part["cal"]])
    test_sets = sets_from_probs(class_probabilities(p_low, p_high), q_hat)
    covered = np.asarray([LABELS[int(y_class[te][i])] in test_sets[i] for i in range(len(test_sets))])
    low_report = binary_report(y_low[te], p_low)
    high_report = binary_report(y_high[te], p_high)
    oor_report = binary_report(y_oor[te], p_oor)
    raw_report = binary_report(y_low[te], raw_low)
    naive = np.clip(
        0.28 * x[te, FEATURE_NAMES.index("last_inr_oor")]
        + 0.16 * (x[te, FEATURE_NAMES.index("days_since_last")] > 45)
        + 0.18 * (x[te, FEATURE_NAMES.index("missed_doses_7d")] >= 2)
        + 0.16 * x[te, FEATURE_NAMES.index("rifampicin")]
        + 0.14 * x[te, FEATURE_NAMES.index("cyp_inhibitor")]
        + 0.10 * (np.abs(x[te, FEATURE_NAMES.index("vitk_shift")]) > 0)
        + 0.10 * x[te, FEATURE_NAMES.index("acute_illness")],
        0, 1,
    )
    shap_error = 0.0
    for idx in np.flatnonzero(te)[:20]:
        row = x[idx]
        _phi, _base, recon_l = ensemble_shap(trees_low, row, init_low)
        _phi, _base, recon_h = ensemble_shap(trees_high, row, init_high)
        shap_error = max(
            shap_error,
            abs(recon_l - float(low.decision_function(row.reshape(1, -1))[0])),
            abs(recon_h - float(high.decision_function(row.reshape(1, -1))[0])),
        )
    test_frame = frame.loc[te].reset_index(drop=True)
    slices = {
        "female": test_frame["female"].to_numpy() >= 0.5,
        "male": test_frame["female"].to_numpy() < 0.5,
        "age_under_40": test_frame["age"].to_numpy() < 40,
        "age_60_or_older": test_frame["age"].to_numpy() >= 60,
        "valve": test_frame["indication_valve"].to_numpy() >= 0.5,
        "non_valve": test_frame["indication_valve"].to_numpy() < 0.5,
        "long_gap_over_45d": test_frame["days_since_last"].to_numpy() > 45,
        "latent_vkorc1_d36y": test_frame["vkorc1_d36y"].to_numpy() >= 0.5,
        "latent_cyp2c9_reduced": test_frame["cyp2c9_reduced"].to_numpy() >= 0.5,
    }
    audit = []
    for name, mask in slices.items():
        mask = np.asarray(mask)
        if int(mask.sum()) < 30 or len(np.unique(y_oor[te][mask])) < 2:
            audit.append({"slice": name, "n": int(mask.sum()), "auroc": None, "ece": None})
            continue
        report = binary_report(y_oor[te][mask], p_oor[mask])
        audit.append({"slice": name, "n": report["n"], "auroc": report["auroc"], "ece": report["ece"]})
    fixtures = []
    candidates = np.flatnonzero(te)
    step = max(len(candidates) // 40, 1)
    for idx in candidates[::step][:40]:
        row = x[idx]
        phi_l, base_l, recon_l = ensemble_shap(trees_low, row, init_low)
        phi_h, base_h, recon_h = ensemble_shap(trees_high, row, init_high)
        p0l, p1l, pl = [float(np.asarray(v).reshape(-1)[0]) for v in predict_ivap(low_table, sigmoid(recon_l))]
        p0h, p1h, ph = [float(np.asarray(v).reshape(-1)[0]) for v in predict_ivap(high_table, sigmoid(recon_h))]
        probs = class_probabilities(np.asarray([pl]), np.asarray([ph]))[0]
        fixtures.append({
            "features": row.tolist(),
            "marginLow": recon_l, "marginHigh": recon_h,
            "baseLow": base_l, "baseHigh": base_h,
            "shapLow": phi_l.tolist(), "shapHigh": phi_h.tolist(),
            "p0Low": p0l, "p1Low": p1l, "pLow": pl,
            "p0High": p0h, "p1High": p1h, "pHigh": ph,
            "conformalSet": sets_from_probs(np.asarray([probs]), q_hat)[0],
        })
    model_a = train_model_a()
    eicu = run_eicu(low, high, low_table, high_table, q_hat)
    cases = json.loads((ROOT / "shared" / "demo_cases.json").read_text())
    case_reports = []
    for case in cases:
        vec = case_vector(case)
        recon_l = ensemble_predict(trees_low, vec, init_low)
        recon_h = ensemble_predict(trees_high, vec, init_high)
        pl = float(np.asarray(predict_ivap(low_table, sigmoid(recon_l))[2]).reshape(-1)[0])
        ph = float(np.asarray(predict_ivap(high_table, sigmoid(recon_h))[2]).reshape(-1)[0])
        probs = class_probabilities(np.asarray([pl]), np.asarray([ph]))[0]
        case_reports.append({
            "id": case["id"], "pLow": pl, "pHigh": ph, "pOor": float(min(1.0, pl + ph)),
            "conformalSet": sets_from_probs(np.asarray([probs]), q_hat)[0],
            "features": vec.tolist(),
        })
    evidence = {
        "version": "1.0.0",
        "seed": SEED,
        "simulator": summary,
        "splits": {
            "fitPatients": len(groups["fit"]),
            "calibrationPatients": len(groups["cal"]),
            "testPatients": len(groups["test"]),
            "patientOverlap": overlap,
        },
        "modelB": {
            "low": strip_reliability(low_report),
            "high": strip_reliability(high_report),
            "oorDecomposed": strip_reliability(oor_report),
            "rawLowBeforeCalibration": strip_reliability(raw_report),
            "baselines": {
                "naiveHeuristic": {"auroc": safe_auroc(y_oor[te], naive)},
                "logisticRegression": strip_reliability(binary_report(y_oor[te], logistic.predict_proba(x[te])[:, 1])),
                "directGbdt": strip_reliability(binary_report(y_oor[te], direct.predict_proba(x[te])[:, 1])),
                "mlp32x16": strip_reliability(binary_report(y_oor[te], mlp.predict_proba(x[te])[:, 1])),
                "shuffledLabelNull": {
                    "auroc": safe_auroc(y_oor[te], null_model.predict_proba(x[te])[:, 1]),
                    "singleSeedAuroc": safe_auroc(y_oor[te], null_model.predict_proba(x[te])[:, 1]),
                    "permutationSeeds": int(null_arr.size),
                    "meanAuroc": float(null_arr.mean()) if null_arr.size else None,
                    "stdAuroc": float(null_arr.std(ddof=1)) if null_arr.size > 1 else None,
                    "minAuroc": float(null_arr.min()) if null_arr.size else None,
                    "maxAuroc": float(null_arr.max()) if null_arr.size else None,
                    "note": "auroc is one permutation on the committed fit. meanAuroc is further label permutations on that same split. The single draw can sit above 0.50. The mean does not.",
                },
            },
            "conformal": {
                "alpha": 0.10,
                "qHat": q_hat,
                "empiricalCoverage": float(covered.mean()),
                "multiStateFraction": float(np.mean([len(item) >= 2 for item in test_sets])),
                "averageSetSize": float(np.mean([len(item) for item in test_sets])),
                "labels": LABELS,
            },
            "reliabilityLow": {"raw": raw_report["reliability"], "vennAbers": low_report["reliability"]},
            "fairness": audit,
            "treeShapMaxAbsError": shap_error,
            "disclaimer": "Model B is trained only on the mechanistic simulator.",
        },
        "modelA": model_a["evidence"],
        "eicuDemo": eicu,
        "demoCases": case_reports,
    }
    bundle = {
        "version": "1.0.0",
        "trainedSeed": SEED,
        "featureNames": FEATURE_NAMES,
        "nodeValuesScaledByLearningRate": True,
        "modelA_iwpcSensitivity": model_a["bundle"],
        "modelB_lowClot": {"initMargin": init_low, "learningRate": 0.06, "trees": export_low, "vennAbers": {k: low_table[k] for k in ("s", "p0", "p1")}},
        "modelB_highBleed": {"initMargin": init_high, "learningRate": 0.06, "trees": export_high, "vennAbers": {k: high_table[k] for k in ("s", "p0", "p1")}},
        "conformal3Class": {"alpha": 0.10, "qHat": q_hat, "empiricalCoverage": float(covered.mean()), "labels": LABELS},
    }
    return {"evidence": evidence, "bundle": bundle, "fixtures": {"version": "1.0.0", "cases": fixtures}}


def gate_report(evidence):
    b = evidence["modelB"]
    gates = []

    def add(name, ok, detail):
        gates.append({"name": name, "passed": bool(ok), "detail": detail})

    ttr = evidence["simulator"]["meanRosendaalTtr"]
    add("simulator_ttr_band", 0.31 <= ttr <= 0.38, f"mean patient TTR {ttr:.4f}")
    add("no_patient_overlap", evidence["splits"]["patientOverlap"] == 0, "splits are disjoint")
    null = b["baselines"]["shuffledLabelNull"]["auroc"]
    add("shuffled_null", null is not None and 0.45 <= null <= 0.55, f"null AUROC {null}")
    many = b["baselines"]["shuffledLabelNull"]
    mean = many.get("meanAuroc")
    sd = many.get("stdAuroc")
    seeds = int(many.get("permutationSeeds") or 0)
    if mean is None or sd is None or seeds < 20:
        add("shuffled_null_multiseed", False, "multi-seed null was not computed")
    else:
        add(
            "shuffled_null_multiseed",
            0.47 <= float(mean) <= 0.53 and float(sd) < 0.05,
            f"{seeds} permutations mean AUROC {float(mean):.4f} sd {float(sd):.4f}",
        )
    add("treeshap_additivity", b["treeShapMaxAbsError"] < 1e-6, f"max abs error {b['treeShapMaxAbsError']}")
    cov = b["conformal"]["empiricalCoverage"]
    add("conformal_coverage", 0.85 <= cov <= 0.97, f"coverage {cov:.4f}")
    for key in ("low", "high"):
        score = b[key]["auroc"]
        add(f"{key}_auroc_floor", score is not None and score >= 0.70, f"{key} AUROC {score}")
    add("oor_ece", b["oorDecomposed"]["ece"] <= 0.10, f"ECE {b['oorDecomposed']['ece']:.4f}")
    return gates


def signature(evidence):
    b = evidence["modelB"]
    return {
        "ttr": round(evidence["simulator"]["meanRosendaalTtr"], 6),
        "low": round(b["low"]["auroc"], 6),
        "high": round(b["high"]["auroc"], 6),
        "oor": round(b["oorDecomposed"]["auroc"], 6),
        "null": round(b["baselines"]["shuffledLabelNull"]["auroc"], 6),
        "coverage": round(b["conformal"]["empiricalCoverage"], 6),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-determinism", action="store_true")
    args = parser.parse_args()
    first = train_once()
    gates = gate_report(first["evidence"])
    first["evidence"]["gates"] = gates
    if args.verify_determinism:
        second = signature(train_once()["evidence"])
        if second != signature(first["evidence"]):
            raise SystemExit(f"determinism failed {signature(first['evidence'])} vs {second}")
        print("determinism ok", second)
    dump_json(ROOT / "public" / "models" / "evidence-v1.json", first["evidence"])
    dump_json(ROOT / "public" / "models" / "wesendrift-v1.json", first["bundle"])
    dump_json(ROOT / "shared" / "golden_fixtures.json", first["fixtures"])
    print(json.dumps(signature(first["evidence"]), indent=2))
    failed = []
    for gate in gates:
        print(("PASS " if gate["passed"] else "FAIL ") + gate["name"] + " " + gate["detail"])
        if not gate["passed"]:
            failed.append(gate["name"])
    if failed:
        raise SystemExit("failed gates: " + ", ".join(failed))


if __name__ == "__main__":
    main()
