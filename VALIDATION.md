# Validation plan

This file is a plan. It is not a result. None of the checks below have been run on Ethiopian hospital charts. The eICU demo out-of-range AUROC of 0.434 is a result, and it is a failed transfer. A plan does not replace it.

The same sentences are on the Evidence tab so a clinician and a judge see one standard.

## What would have to be true before a clinic uses the score

1. Chart review at one Ethiopian anticoagulation clinic, with Tikur Anbessa as a reasonable first site because Fenta et al. described that service. Primary question: does the priority band rank the next out-of-range INR above a queue sorted only by how old the last INR is? Report AUROC and a confidence interval. If the interval includes 0.50, the drift score failed.

2. Planning floor, not a hospital power calculation: at least 200 patients with a later INR before anyone claims discrimination. The simulator out-of-range count (1,743 of 2,400 test rows) is not the clinic event rate.

3. Do not adopt the 0.60 bleed cut. On this simulator its sensitivity is 40.8%. A protocol would pre-register a lower cut. If sensitivity on real charts stays under 60% at that cut, the bleed meter is not a screen.

4. Report calibration overall and on age 60 or older and gaps over 45 days. Simulator ECEs there are 0.094 and 0.069. If a real-chart ECE on either slice is above 0.10, show the rule check and hide the probability.

5. Model A ECE is 0.131 on Black or African American patients in IWPC (n=129) versus 0.041 on White patients. Do not present that badge as calibrated for an Ethiopian clinic. IWPC is not that check.

6. A named Amharic-reading clinician reviews every string in [src/wesendrift/i18n.ts](src/wesendrift/i18n.ts) against the English, including emergency symptoms. That review has not happened. Until it has, the English card is the one to use for a decision.

7. Already falsified for transfer: eICU demo out-of-range AUROC is 0.434. Keep it visible. Do not describe the model as ready to travel.

## What the page can do before that study

A clinician or anticoagulation nurse can use the local morning list to order redraws already on the device. The list sorts a red-flag chart first, then the priority band. It does not choose a warfarin dose. The chart and the list stay in IndexedDB. There is no account and no server copy.

## What this plan must not be quoted as

- Not an Ethiopian hospital AUROC.
- Not a claim that the mechanistic simulator is a cohort.
- Not a claim that the 0.60 bleed probability rules out bleeding. Sensitivity on the committed simulator split is 40.8% at that cut.
- Not a completed Amharic clinical review.
