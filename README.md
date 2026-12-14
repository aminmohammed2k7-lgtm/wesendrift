# WesenDrift (ወሰን)

**https://wesendrift.vercel.app/**

## What it is

Offline bilingual INR drift triage for Ethiopian rheumatic heart and valve clinics. It ranks the next lab recheck. It does not choose a warfarin dose. It is not a medical device.

## Technologies used

- App: TypeScript, React, TanStack Start, and Vite, hosted on Vercel.
- Model B: scikit-learn gradient-boosted trees trained only on the mechanistic simulator, with Inductive Venn-ABERS intervals, a 3-class split conformal set, and exact path-dependent TreeSHAP in TypeScript.
- Model A: an IWPC clinical-only sensitivity badge. It does not choose a dose.
- The chart stays in IndexedDB. A same-origin service worker can cache the model file. There is no dosing API and no large language model.

## How this meets the challenge

The challenge asks for a working project on a real problem, with the method, the impact, and the limits written so a judge can check them.

- Need: Ethiopian valve and rheumatic-heart clinics often wait a long time between INR labs. Teka et al., 2026, and Fenta et al., 2017, are cited context. They did not train the drift model.
- Build: a browser app that ranks the next lab recheck. A red-flag symptom skips the model and asks for hospital care today. The page does not start, change, or stop warfarin.
- Who it is for: a clinician or anticoagulation nurse on the clinic device, in English or Amharic. Amharic has no named clinician review.
- Limits that stay visible: Model B is synthetic. The eICU out-of-range AUROC is 0.434. That transfer failed. [VALIDATION.md](VALIDATION.md) is a plan, not a result.

## How to read the numbers

- Teka 34.5% mean TTR and Fenta 62.9-day gap are cited hospital context. They did not train the drift model.
- Model B is a mechanistic simulator. Its AUROC values are not Ethiopian chart performance.
- The eICU out-of-range AUROC is 0.434. That US intensive-care transfer failed.
- A 0.60 cut on the high-INR head caught 40.8% of simulator high-INR labels. It is not a rule-out.
- Model A ECE is 0.131 on Black or African American patients in IWPC (n=129) versus 0.041 on White patients.
- Amharic has no named clinician review. [VALIDATION.md](VALIDATION.md) is a plan, not a result. The shipped trees were not refit after the dose alignment, and no new AUROC is claimed for that fix.

## Problem statement

Valve and rheumatic-heart clinics in Ethiopia often wait a long time between INR labs. Teka et al., 2026, reported a mean TTR of 34.5% across 6 Ethiopian hospital studies (n=2,022). A separate figure in that paper, the pooled share of patients with TTR at or above 65%, was 34.3%. Fenta et al., 2017, reviewing 2011 to 2012 charts at Tikur Anbessa Specialized Hospital, reported a mean INR interval of 62.9 days and 29.0% of time in range. That 29.0% figure is not a Rosendaal TTR. WesenDrift is a bilingual card that asks which lab to repeat next. It is not a dosing tool and not a medical device.

## Mechanistic simulator assumptions

The drift model trains only on [ml/simulate_ethiopian_cohort.py](ml/simulate_ethiopian_cohort.py) (seed 20261216, 2,000 synthetic patients, 6 visits). Those assumptions are generator choices, not hospital measurements:

- INR is a Hill function of a latent exposure plus noise, clipped from 1.0 to 8.5.
- Clearance scales with weight and age. Two latent flags (VKORC1 D36Y, reduced CYP2C9) change clearance and are not model inputs.
- Valve visits use a target of 2.5 to 3.5. Other visits use 2.0 to 3.0.
- Rural gaps are drawn longer (lognormal around 62 days). Other gaps are shorter.
- Rifampicin multiplies exposure by 0.55. A CYP inhibitor multiplies it by 1.55. Missed doses, vitamin K food, herbs, illness, NSAID use, and a clinician dose change shift exposure by the factors in the generator.
- The label is the next simulated INR class. That next INR is not a feature.

## Synthetic metrics are not Ethiopian hospital data

The table in Held-out metrics is the simulator test split in [public/models/evidence-v1.json](public/models/evidence-v1.json). Mean Rosendaal TTR 0.316 is the generator, not the 34.5% hospital mean from Teka et al. Do not read AUROC, conformal coverage, or the fairness slices as clinic performance. Model A is the IWPC clinical-only sensitivity badge. The eICU demo is a US intensive-care stress test. Its out-of-range AUROC is 0.434.

## Deployment path

A clinician or anticoagulation nurse uses this page on the clinic device to order the next INR redraw. The chart stays in IndexedDB. One online visit can cache the model file. There is no dosing server and no account.

On a phone, the citation line stays above the chart, then the example cases and the tabs. The emergency symptom checkboxes use two columns and sit above the bottom bar. The note for the selected example follows the chart, so a long vignette cannot cover those checkboxes, and the full note stays readable. The four example buttons use two columns. The INR log sits above age and body size. The three summary cards and the longer citation note follow the chart. The tagline uses the full header width on a 320px screen, so the whole sentence stays visible. A bar at the bottom repeats the priority and says not to change the weekly dose. The bar is a reminder of the card already on screen. It is not a second model and it does not edit the prescription. The two drift probabilities on the card are labeled as simulator heads for clot drift and bleed drift, not a fused clinic score and not a dose. This chart's own Rosendaal percent is labeled as this chart and sits under the published 34.5% hospital mean.

Do use the priority band. A red-flag symptom skips the model and asks for hospital care today. Do not start, change, or stop warfarin from this screen. Do not treat the simulator as an Ethiopian hospital cohort. Do not treat the eICU result as proof the model travels. Do not use a 0.60 bleed probability as a rule-out: on the committed simulator test split that cut caught 40.8% of high-INR labels, while 0.25 caught 74.8%.

When the chart is age 60 or older, or the gap is over 45 days, the result card quotes that slice from [public/models/evidence-v1.json](public/models/evidence-v1.json). Those slices are weaker (AUROC 0.656 and 0.665). The rule check should lead. A Platt map lowers those test ECEs and is reported only. It is not applied in the browser, so TreeSHAP still matches the score.

## Before a clinic uses the score

[VALIDATION.md](VALIDATION.md) is the bar a later chart review would have to clear. It is a plan, not a result. The failed eICU transfer stays a result. The Evidence tab repeats the same sentences. The yellow book can pin several charts on the device and sort a red flag first. That list is a local queue, not a dose list, and it is not a substitute for the chart review.

## Validated claims

| Claim | Status |
| --- | --- |
| Teka et al., 2026, mean TTR 34.5% (n=2,022) | Cited hospital context. It did not train this model. |
| Fenta et al., 2017, mean INR interval 62.9 days | Cited hospital context. It did not train this model. |
| Model A clinical-only IWPC badge | Held-out public data. AUROC 0.748. Sensitivity at 0.60 is 20.4%. Black or African American ECE 0.131 vs White 0.041. |
| Model B drift probabilities | Simulator only. Not validated on Ethiopian charts. |
| eICU out-of-range AUROC 0.434 | Failed US intensive-care transfer. Shown, not hidden. |
| Amharic interface | No named clinician review. One known root error (laboratory vs sweat) was corrected. |
| Shipped `weekly_dose_mg` | The generator now keeps the recorded dose and the INR exposure on the same cumulative dose, including a second change. The shipped JSON was fit before that alignment. No new AUROC was computed for the fix. |

## Judge quick start

1. Open [https://wesendrift.vercel.app/](https://wesendrift.vercel.app/).
2. Load "Valve + rifampicin + gomen", then "Valve, opposing drugs, 68-day gap", then "Bleeding red flag".
3. Open Evidence. The numbers on that page are the table below, copied from [public/models/evidence-v1.json](public/models/evidence-v1.json).

## Held-out metrics

These figures are the committed training run, not a planning target.

| Check | Result |
| --- | --- |
| Simulator mean Rosendaal TTR | 0.316 |
| Directional low AUROC | 0.880 |
| Directional high AUROC | 0.896 |
| Fused out-of-range AUROC | 0.711 |
| Small MLP on the same label | 0.742 (beats the fused score) |
| Logistic regression out-of-range | 0.645 |
| Direct gradient-boosted out-of-range | 0.695 |
| Shuffled-label null, one permutation | 0.533 |
| Shuffled-label null, 30 permutations | mean 0.498, sd 0.022 |
| Bleed-risk sensitivity at 0.60 / 0.35 / 0.25 | 40.8% / 73.1% / 74.8% |
| Model A clinical-only AUROC | 0.748 |
| Model A clinical-only sensitivity at 0.60 | 20.4% |
| Model A ECE, Black or African American vs White | 0.131 vs 0.041 (about 3.2 times) |
| Conformal coverage (target 90%) | 0.895 |
| TreeSHAP additivity error | 1.33e-15 |
| Model A with dose (not deployed) | 1.0 |
| eICU demo out-of-range AUROC | 0.434 |

A 32 by 16 neural net scores 0.742 on the fused out-of-range label. The fused directional score on that same label is 0.711. Triage still uses the two directional heads, because those are the questions they were trained for (low AUROC 0.880, high AUROC 0.896) and because they carry Venn-ABERS intervals and exact TreeSHAP. The net does not. No replacement AUROC was invented for that choice. Age 60 or older (AUROC 0.656) and gaps longer than 45 days (AUROC 0.665) are weaker slices. A Platt map fit on the calibration slice lowers those test ECEs to 0.040 and 0.044 without changing AUROC. That map is reported on the Evidence tab. It is not a new dosing rule. The 30-permutation null was recomputed on the committed split. Its mean is 0.498 (sd 0.022). The single 0.533 draw is one unlucky seed, not a signal.

## What you can try

![Clinic chart](screenshots/wd-desktop.png)

Open the app and load one of the four clinic cards:

1. Mechanical valve, rifampicin, and more gomen. The card should lean sub-therapeutic.
2. Atrial fibrillation with amiodarone, fever, and herbs. The card should lean supra-therapeutic.
3. Mechanical valve with opposing drugs and a 68 day gap. The conformal set should contain more than one state.
4. Black stool plus vomiting blood. The banner should say seek urgent hospital care today, even if the model is calm.

![Red flag override](screenshots/red-flag.png)

![Evidence tab](screenshots/evidence.png)

![Amharic chart](screenshots/amharic.png)

Switch language with EN / አማርኛ. The evidence tab follows that language. The figures stay the committed training file. The what-if panel changes missed doses, vitamin K pattern, herbs, and the gap. The gap slider runs from the same day through 120 days. Invalid chart fields pause scoring instead of becoming zero. It does not change the weekly dose. The yellow book page is printable.

## Models

WesenDrift is decision support and education. It is not a medical device and not a dosing tool. It never recommends a warfarin dose. A checked red-flag symptom bypasses the model and asks for urgent hospital care.

The live app runs entirely in the browser. Chart data stays in IndexedDB on the device. There is no model server and no API key.

## Offline architecture

Production builds register `/sw.js` on the same origin only. The build writes a precache list of the hashed JavaScript, CSS, and font files plus the model JSON. Those immutable files use cache-first with a background refresh. `cache.put` ignores quota failures. `connect-src` stays `'self'`, so inference does not call a model server. The dev server does not register the worker.

Two models, no large language model.

Model B is two gradient-boosted trees (clot / low INR, and bleed / high INR) trained only on a mechanistic simulator of 2,000 synthetic patients. Probabilities are Inductive Venn-ABERS intervals. A 3-class split conformal set (alpha 0.10) is attached. Explanations are exact path-dependent TreeSHAP in TypeScript. The weekly dose is a context feature for drift, not an output.

Model A is a sensitivity badge trained on the real IWPC cohort using clinical features only (age, sex, weight, height, valve indication, amiodarone, enzyme inducer). The label is a stable weekly dose at or below 21 mg. A second model that includes the dose reaches AUROC 1.0 because that task is circular. It is reported as a leakage ceiling and is not deployed.

The PhysioNet eICU Collaborative Research Database Demo v2.0.1 is a stress test only. It is US intensive care, not Ethiopian outpatient care, and the out-of-range discrimination there is poor. That result is shown, not hidden. The held-out table at the top of this file is copied from [public/models/evidence-v1.json](public/models/evidence-v1.json). Do not quote a planning memo in its place.

## Retrain

Raw IWPC rows and the eICU extracts are gitignored. Do not commit them.

```bash
pip install -r ml/requirements.txt
# Place an IWPC file you downloaded from PharmGKB at ml/data/iwpc.pkl
# Place the eICU demo CSVs under ml/data/ (lab, medication, patient)
python -m ml.train_and_export
pytest tests/python
node --experimental-strip-types --test src/wesendrift/parity.test.ts src/ml/parity.test.ts
```

`warfit-learn` is GPL and is not a dependency. See [ml/requirements-optional.txt](ml/requirements-optional.txt).

## How to run

`npm run build` does not need a database.


```bash
npm install
npm run dev
npm run typecheck
npm run lint
npm test
PYTHONPATH=. pytest tests/python -q
npm run build
```

## Host shell

[vercel.json](vercel.json) sets `script-src` to `'self'` only. The live page does not request grok.com. Files under `scripts/grok-pwa-*` and [server/middleware/grok-pwa.ts](server/middleware/grok-pwa.ts) are the static host shell. They add a host script only if `VITE_GROK_EXTENSIONS` is true. This app does not set that flag.

## Governance

- [VALIDATION.md](VALIDATION.md)
- [MODEL_CARD.md](MODEL_CARD.md)
- [DATA_CARD.md](DATA_CARD.md)
- [NOTICE](NOTICE)
- [LICENSE](LICENSE) (MIT)

A screen walkthrough of the five judge steps is at [public/judge-walkthrough.webm](public/judge-walkthrough.webm) and, after deploy, at https://wesendrift.vercel.app/judge-walkthrough.webm. The capture runs 1 minute 39 seconds. Amharic copy was corrected where a word was the wrong Ge'ez root (laboratory was not sweat). It has still not had a named native clinician review. That limit stays in the app.

## 90 second judge walkthrough

1. Load "Valve + rifampicin + gomen". Confirm a priority recheck driven by sub-therapeutic clot drift, a Venn-ABERS interval, and TreeSHAP bars. The weekly dose field does not change.
2. Switch to አማርኛ. The same chart stays on screen.
3. Load "Valve, opposing drugs, 68-day gap". The conformal set should list more than one state, the page should say not to treat that as a single answer, and the card should quote the weaker gap-over-45-days slice.
4. Load "Bleeding red flag". The banner should demand hospital care today. That path does not wait on the probabilities.
5. Open Evidence. Read the shuffled-label null, the MLP row that beats the fused score, the age 60 slice, and the eICU AUROC below 0.5. Those numbers come from `public/models/evidence-v1.json`.

## What this build does not claim

- Hosting is this repository's TanStack Start app. Inference still runs in the browser on the exported JSON. There is no dosing API.
- The gzipped model file is about 76 KB (77,973 bytes), not the 55 to 60 KB sketch in an earlier plan.
- Directional low and high AUROC on the simulator are 0.880 and 0.896. The fused out-of-range AUROC is 0.711. A 32 by 16 MLP scores 0.742 on that same fused label and is disclosed as stronger.
- Model A is the clinical-only model (AUROC 0.748). The with-dose AUROC of 1.0 is a leakage ceiling.
- eICU demo out-of-range AUROC is 0.434. That is a failed transfer, kept in the evidence tab.
- Analyzed IWPC rows are 5,996 of 6,037 with a dose. Model A sensitivity at 0.60 is 20.4%. Black or African American ECE on that clinical-only model is 0.131, about 3.2 times the White ECE of 0.041. Asian ECE on the same split is 0.134.
- The generator now keeps `weekly_dose_mg` and the INR exposure on the same cumulative dose, including a second change. An earlier generator step multiplied only the latest dose factor onto the visit-0 exposure, so those two could disagree. The committed `wesendrift-v1.json` was fit before that alignment. The Evidence tab says so. No replacement AUROC was invented. A full retrain still needs the gitignored IWPC and eICU files.
- Full retraining is not in CI because the IWPC file and the eICU extracts cannot be committed. CI checks the committed evidence file, Python unit checks, TypeScript parity, lint, typecheck, a Playwright smoke test, and the production build.

