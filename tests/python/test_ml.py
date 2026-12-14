"""Unit checks for the simulator, Venn-ABERS, and TreeSHAP. No hospital metrics are invented here."""

from __future__ import annotations

import numpy as np

from ml.features import FEATURE_NAMES
from ml.simulate_ethiopian_cohort import N_PATIENTS, exposure_from_weekly_dose, rosendaal_ttr, simulate
from ml.treeshap import ensemble_predict, ensemble_shap
from ml.venn_abers import fit_ivap, predict_ivap


def test_feature_names_do_not_include_the_label():
    banned = {"next_inr", "y_low", "y_high", "y_oor", "y_class"}
    assert banned.isdisjoint(FEATURE_NAMES)
    assert "weekly_dose_mg" in FEATURE_NAMES


def test_weekly_dose_moves_when_the_regimen_changes():
    frame = simulate(n_patients=60, n_visits=6, seed=7)
    moved = 0
    for _, grp in frame.groupby("patient_id"):
        if int(grp["recent_dose_change"].sum()) > 0 and grp["weekly_dose_mg"].nunique() > 1:
            moved += 1
    assert moved > 0
    unchanged = frame.groupby("patient_id").filter(lambda grp: int(grp["recent_dose_change"].sum()) == 0)
    if len(unchanged):
        for _, grp in unchanged.groupby("patient_id"):
            assert grp["weekly_dose_mg"].nunique() == 1


def test_exposure_follows_the_cumulative_dose_not_the_latest_factor():
    clearance = 0.9
    baseline = exposure_from_weekly_dose(40.0, clearance)
    once = exposure_from_weekly_dose(40.0 * 0.75, clearance)
    twice = exposure_from_weekly_dose(40.0 * 0.75 * 1.30, clearance)
    latest_factor_only = baseline * 1.30
    assert once < baseline
    assert twice == once * 1.30
    assert abs(twice - latest_factor_only) > 0.05


def test_default_cohort_size_constant():
    assert N_PATIENTS == 2000


def test_rosendaal_edges():
    assert rosendaal_ttr([2.2, 2.4], [0, 30], 2.0, 3.0) == 1
    assert rosendaal_ttr([4.0, 4.0], [0, 10], 2.0, 3.0) == 0
    assert rosendaal_ttr([1.0], [0], 2.0, 3.0) is None
    assert rosendaal_ttr([2.0, 4.0], [0, 0], 2.0, 3.0) is None


def test_venn_abers_probability_is_finite_and_ordered():
    rng = np.random.default_rng(4)
    scores = np.linspace(-2, 2, 40)
    labels = (scores + rng.normal(0, 0.4, size=scores.shape) > 0).astype(float)
    table = fit_ivap(1 / (1 + np.exp(-scores)), labels, 12)
    grid = np.linspace(0.05, 0.95, 8)
    p0, p1, p = predict_ivap(table, grid)
    assert np.all(np.isfinite(p0)) and np.all(np.isfinite(p1)) and np.all(np.isfinite(p))
    assert np.all((p >= -1e-9) & (p <= 1 + 1e-9))
    # Higher scores should not produce a lower point probability on this separable sample.
    assert p[-1] >= p[0] - 1e-6


def test_treeshap_additivity_on_a_small_boosted_tree():
    from sklearn.ensemble import GradientBoostingClassifier

    from ml.treeshap import export_tree, tree_from_sklearn

    rng = np.random.default_rng(11)
    x = rng.normal(size=(80, 4))
    y = (x[:, 0] + 0.4 * x[:, 1] > 0).astype(int)
    model = GradientBoostingClassifier(n_estimators=3, max_depth=2, learning_rate=0.06, random_state=3)
    model.fit(x, y)
    trees = [export_tree(tree_from_sklearn(estimator.tree_, model.learning_rate)) for estimator in model.estimators_.ravel()]
    raw = model.decision_function(x[:20])
    leaf_sum = np.zeros(len(raw))
    for estimator in model.estimators_.ravel():
        leaf_sum += estimator.predict(x[:20])
    init = float(np.median(raw - model.learning_rate * leaf_sum))
    for row in x[:12]:
        phi, base, recon = ensemble_shap(trees, row, init)
        direct = ensemble_predict(trees, row, init)
        assert abs(recon - direct) < 1e-8
        assert abs(float(phi.sum() + base) - direct) < 1e-8
        assert abs(direct - float(model.decision_function(row.reshape(1, -1))[0])) < 1e-6

