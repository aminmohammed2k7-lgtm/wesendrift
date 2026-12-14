# Data card

## Summary

WesenDrift uses three sources. Only one of them trains the drift model, and that one is synthetic. Real data is used for a sensitivity badge and for an out-of-domain stress test. Raw clinical rows are not in git.

## 1. Mechanistic Ethiopian longitudinal simulator

- Generator: `ml/simulate_ethiopian_cohort.py`
- Seed: 20261216
- Size on the committed run: 2,000 patients, 6 visits, 12,000 transitions
- Mean Rosendaal TTR: 0.3162
- Class mix: sub-therapeutic 0.499, in range 0.283, supra-therapeutic 0.218
- Label: next INR class against a valve target of 2.5 to 3.5 or a non-valve target of 2.0 to 3.0
- Latent audit columns (not model inputs): VKORC1 D36Y and reduced CYP2C9
- License of the generator: MIT
- Honesty: this is not an Ethiopian hospital cohort. The evidence file says "mechanistic simulation, not clinic records."
- Dose feature: the generator now writes the current weekly dose when `recent_dose_change` fires, and the latent exposure follows that cumulative dose (a second change is not dropped). The committed `wesendrift-v1.json` was exported before that alignment. Its `weekly_dose_mg` column is the visit-0 prescription from the older generator. No replacement metrics were invented.

The generator is a compact exposure and INR noise model tuned so mean TTR falls in the 31% to 38% band reported by Ethiopian hospital series. It is not a patient-level copy of those papers.

## 2. IWPC, Model A only

- Local file used at train time: `ml/data/iwpc.pkl` (gitignored)
- Rows with a recorded dose: 6,037
- Rows analyzed after dropping missing age or gender: 5,996 (41 dropped)
- Label: sensitive if the recorded stable weekly dose is at most 21 mg
- Split: patient hash, about 64% fit, 16% calibration, 20% test
- Deployed features: age, sex, weight, height, valve indication, amiodarone, enzyme inducer
- Held-out clinical-only AUROC: 0.7477 (n 1,215)
- With-dose model AUROC: 1.0 (circular, not deployed)
- Raw rows committed: false
- Source: https://www.pharmgkb.org/downloads
- Policy: https://www.pharmgkb.org/page/dataUsagePolicy (CC BY-SA 4.0, accept terms before download)
- Allele counts in the analyzed file: CYP2C9*5 = 6, *6 = 3, *8 = 0, *11 = 6. VKORC1 D36Y is not in the table.

## 3. eICU Collaborative Research Database Demo v2.0.1, stress test only

- Source: https://physionet.org/content/eicu-crd-demo/2.0.1/
- License: ODC Open Database License v1.0
- Citation: Johnson, Pollard, Badawi, Raffa, 2021. DOI 10.13026/4mxk-na84
- Role: never used for training
- Committed run: 121 warfarin stays, 722 INR pairs, mean gap 0.98 days
- Out-of-range AUROC: 0.434 (worse than chance)
- Brier 0.228, ECE 0.176, mean conformal set size 1.92, multi-state fraction 0.752
- Setting label in the evidence file: US ICU, not Ethiopian outpatient care
- Placeholders because the demo extract lacks the outpatient chart: months on warfarin = 1, weekly dose = 35 mg, target window 2 to 3, acute illness = 1, diet and missed-dose fields = 0

The extracts under `ml/data/` (`lab.csv.gz`, `medication.csv.gz`, `patient.csv.gz`) are gitignored.

## Datasets considered and not used

- MIMIC-IV demo: too few warfarin patients for this build, left out.
- A public 43-subject duplicate dump was rejected and is not the training table.
- Zenodo synthetic PK/PD sets that forbid clinical decision use were not imported.

## Splits and leakage

Model B patients are shuffled with PCG64(20261216) and cut 60/20/20. The evidence file records patient overlap 0. Features for a visit use only history available before the next INR. The next INR is the label, not an input. Model A does not use the INR recorded on the therapeutic dose.

## What a user stores

The clinic chart (demographics, INR dates, trigger checkboxes) is saved in IndexedDB on the device. There is no account and no server copy. Export is a JSON file the user downloads. Erase local chart deletes that key.
