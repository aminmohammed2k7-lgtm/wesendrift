# Model card: WesenDrift v1

## Intended use

Lab-recheck priority and education for adults already prescribed warfarin in rheumatic heart, mechanical valve, or valvular atrial fibrillation clinics. The output is a priority band (emergency, priority, soon, routine, or overdue), two calibrated probabilities with Venn-ABERS intervals, a conformal prediction set, a sensitivity badge, and TreeSHAP bars.

## Out of scope

- Dose selection, dose changes, or stopping warfarin.
- Diagnosis.
- Pediatric use.
- Replacing a clinician or an INR result.
- Claiming the simulator is an Ethiopian hospital cohort.

Emergency symptoms (prolonged bleeding, black stool, red urine, coughing or vomiting blood, sudden severe headache or vision change, one-sided swelling or chest pain, a newly muffled valve click) skip the model.

## Deployment path

Intended user: a clinician or anticoagulation nurse in an Ethiopian rheumatic-heart or valve clinic, ordering the next INR. Intended place: this browser on the clinic device, after one online visit so the service worker can cache the model. The chart stays in IndexedDB. There is no dosing API.

The priority band orders redraws. It does not choose a dose. A 0.60 cut on the high-INR head is not a rule-out: sensitivity on the committed simulator test split is 0.408 at 0.60, 0.731 at 0.35, and 0.748 at 0.25.

A clinic should not adopt the score until the checks in [VALIDATION.md](VALIDATION.md) are actually run. That file is a plan. It is not a result. The failed eICU transfer (out-of-range AUROC 0.434) remains a result.

Age 60 or older (AUROC 0.656, ECE 0.094) and gaps over 45 days (AUROC 0.665, ECE 0.069) are weaker slices. A Platt map fit on the calibration patients lowers those test ECEs to 0.040 and 0.044 without changing AUROC. The browser does not apply that map. TreeSHAP explains the score that is shown. The card quotes the slice from `public/models/evidence-v1.json` when the chart matches it.

## Model B

Two scikit-learn gradient-boosted classifiers, 50 trees each, learning rate 0.06, seed 20261216. Features are the 23 leakage-free fields listed in [ml/features.py](ml/features.py). Leaf values in the exported JSON are already multiplied by the learning rate. The browser walks the same trees.

Training data: mechanistic simulator, 2,000 synthetic patients, 12,000 transitions, patient-level 60/20/20 split with zero patient overlap. Mean patient Rosendaal TTR on that draw is 0.316. Class mix is about 50% sub-therapeutic, 28% in range, 22% supra-therapeutic. The label is the next simulated INR class, not a clinic chart.

Calibration: Inductive Venn-ABERS (Vovk and Petej) fit on the calibration patients. The browser interpolates the exported knots on the sigmoid of the margin, then uses p = p1 / (1 - p0 + p1).

Conformal: split conformal on the calibration scores, alpha 0.10. Class order is sub_therapeutic, in_range, supra_therapeutic. A class stays in the set when 1 - p is at most qHat. Committed qHat is 0.787 and empirical coverage on the test patients is 0.895. Mean set size is 1.69. About 61% of test sets contain more than one class.

Priority rule, after the red-flag override: priority if P(out of range) is at least 0.65, or either direction is at least 0.45, or a valve patient has P(low) at least 0.35. When the strongest of those probabilities is at least 0.80 the window text says 2 to 4 days, otherwise 3 to 7 days. Soon if P(out of range) is at least 0.40 and below 0.65, or the set is multi-state and the gap exceeds 35 days. Routine only when P(out of range) is below 0.40, the set is exactly in range, and the gap is at most 28 days. If none of those fire and the gap is already over 28 days, the band is overdue. Any other leftover case is soon. A gap over 28 days also prints a reminder even when a higher band already fired.

## Model A

Gradient-boosted trees, 40 trees, same learning rate, clinical features only. Label: recorded stable weekly dose at or below 21 mg. Held-out clinical-only AUROC 0.748, ECE 0.026, n 1,215. The with-dose model AUROC is 1.0 and is not shipped in the badge.

Missing weight and height use the training-split median stored on the bundle. The demo charts always send both.

## Explanations

Path-dependent TreeSHAP, ported from the official path-dependent algorithm. On 20 held-out rows the reconstructed margin matches scikit-learn within 1.33e-15. The bars explain the model margin. They are not a biological cause.

## Baselines on the same simulator test split (out of range)

| Model | AUROC |
| --- | --- |
| Naive trigger heuristic | 0.591 |
| Logistic regression | 0.645 |
| Direct gradient boosting | 0.695 |
| Fused directional probabilities | 0.711 |
| MLP 32 by 16 | 0.742 |
| Shuffled labels, one permutation | 0.533 |
| Shuffled labels, 30 further permutations | mean 0.498, sd 0.022 |

The single 0.533 draw sits above 0.50. The mean of the further permutations does not. Full values are in the evidence file.

The MLP is better at the fused label (0.742 versus 0.711). It is not the deployed triage model. Directional AUROCs (0.880 low, 0.896 high) are the scores the two heads were trained for. Those heads also carry Venn-ABERS intervals and exact TreeSHAP. The net does not. No replacement AUROC was invented for that choice.

The generator now updates `weekly_dose_mg` when `recent_dose_change` is set, and the INR exposure follows that cumulative dose rather than only the latest factor. The committed JSON was fit before that alignment, so the dose feature in that file is still the visit-0 prescription from the older generator. A refit was not run here, because the IWPC and eICU files are not in git and inventing a replacement Model A or a new simulator AUROC would be a new, unearned metric.

## Fairness

Simulator slices, out-of-range AUROC: women 0.707, men 0.716, under 40 years 0.710, 60 or older 0.656 (ECE 0.094), valve 0.727, non-valve 0.694, gap over 45 days 0.665, latent VKORC1 D36Y 0.703, latent reduced CYP2C9 0.738. Older adults and long gaps are harder. Those latent genotypes are simulator knobs, not measured clinic genotypes.

IWPC ancestry on the clinical-only badge (held-out): White n 670 AUROC 0.705, Asian n 313 AUROC 0.668 (ECE 0.134), Black or African American n 129 AUROC 0.796 (ECE 0.131), Unknown n 103 AUROC 0.639. Small slices and higher ECE mean the badge is less reliable outside the majority group. African-specific CYP2C9 star 5, 6, 8, and 11 alleles are almost absent in the file (6, 3, 0, and 6). VKORC1 D36Y is not in IWPC. The badge must not be read as a genotype.

## External stress test

eICU demo v2.0.1: 121 stays, 722 INR pairs, mean gap about 1 day, out-of-range AUROC 0.434. The model does not transfer to that intensive-care extract. See [DATA_CARD.md](DATA_CARD.md).

## Metrics to distrust

Do not cite prototype numbers from a planning memo unless `public/models/evidence-v1.json` still shows them. Do not describe the with-dose AUROC as clinical performance. Do not describe eICU AUROC as Ethiopian validation.

## Card facts

- Version 1.0.0, seed 20261216.
- Contact: the repository maintainer.
- License: MIT for this code. Data licenses are separate. See [NOTICE](NOTICE).
