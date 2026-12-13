# WesenDrift (ወሰን)

**https://wesendrift.vercel.app/**

Offline bilingual INR drift triage for Ethiopian rheumatic heart and valve clinics. It ranks the next lab recheck. It does not choose a warfarin dose.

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
| Shuffled-label null | 0.533 |
| Conformal coverage (target 90 percent) | 0.895 |
| TreeSHAP additivity error | 1.33e-15 |
| Model A clinical-only AUROC | 0.748 |
| Model A with dose (not deployed) | 1.0 |
| eICU demo out-of-range AUROC | 0.434 |

A small neural net beats the fused out-of-range score. Triage still uses the two directional models. Age 60 or older and gaps longer than 45 days are weaker slices in the fairness table.

## What you can try

![Clinic chart](screenshots/app-builder-preview.png)

Open the app and load one of the four clinic cards:

1. Mechanical valve, rifampicin, and more gomen. The card should lean sub-therapeutic.
2. Atrial fibrillation with a CYP inhibitor, fever, and herbs. The card should lean supra-therapeutic.
3. Mechanical valve with opposing drugs and a 68 day gap. The conformal set should contain more than one state.
4. Black stool plus vomiting blood. The banner should say seek urgent hospital care today, even if the model is calm.

![Red flag override](screenshots/red-flag.png)

![Evidence tab](screenshots/evidence.png)

![Amharic chart](screenshots/amharic.png)

Switch language with EN / አማርኛ. The what-if panel changes missed doses, vitamin K pattern, herbs, and the gap. It does not change the weekly dose. The evidence tab renders the committed training file. The yellow book page is printable.

## Models

WesenDrift is decision support and education. It is not a medical device and not a dosing tool. It never recommends a warfarin dose. A checked red-flag symptom bypasses the model and asks for urgent hospital care.

The live app runs entirely in the browser. Chart data stays in IndexedDB on the device. There is no model server and no API key.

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

## Develop

```bash
npm install
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

## Governance

- [MODEL_CARD.md](MODEL_CARD.md)
- [DATA_CARD.md](DATA_CARD.md)
- [NOTICE](NOTICE)
- [LICENSE](LICENSE) (MIT)

Native speaker review of the Amharic, a filmed clinic demo, and a Devpost submission are outside this repository.

## 90 second judge walkthrough

1. Load "Valve + rifampicin + gomen". Confirm a priority recheck driven by sub-therapeutic clot drift, a Venn-ABERS interval, and TreeSHAP bars. The weekly dose field does not change.
2. Switch to አማርኛ. The same chart stays on screen.
3. Load "Valve, opposing drugs, 68-day gap". The conformal set should list more than one state, and the page should say not to treat that as a single answer.
4. Load "Bleeding red flag". The banner should demand hospital care today. That path does not wait on the probabilities.
5. Open Evidence. Read the shuffled-label null, the MLP row that beats the fused score, the age 60 slice, and the eICU AUROC below 0.5. Those numbers come from `public/models/evidence-v1.json`.

## What this build does not claim

- Hosting is this repository's TanStack Start app. Inference still runs in the browser on the exported JSON. There is no dosing API.
- The gzipped model file is about 76 KB (77,973 bytes), not the 55 to 60 KB sketch in an earlier plan.
- Directional low and high AUROC on the simulator are 0.880 and 0.896. The fused out-of-range AUROC is 0.711. A 32 by 16 MLP scores 0.742 on that same fused label and is disclosed as stronger.
- Model A is the clinical-only model (AUROC 0.748). The with-dose AUROC of 1.0 is a leakage ceiling.
- eICU demo out-of-range AUROC is 0.434. That is a failed transfer, kept in the evidence tab.
- Analyzed IWPC rows are 5,996 of 6,037 with a dose. Amharic has not had a native clinical review.
- Full retraining is not in CI because the IWPC file and the eICU extracts cannot be committed. CI checks the committed evidence file, Python unit checks, TypeScript parity, lint, typecheck, and the production build.

