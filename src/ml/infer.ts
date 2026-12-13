import { triageBand, conformalSet, predictIvap } from "./calibration.ts";
import { ensembleMargin, sigmoid } from "./gbdt.ts";
import { buildFeatureVector, buildModelAVector, FEATURE_NAMES, type FeatureInput } from "./features.ts";
import { ensembleShap } from "./treeshap.ts";
import type { InferenceResult, ModelBundle, ShapRow } from "./types.ts";

export type ClinicInput = FeatureInput & {
  heightCm: number;
  amiodarone: number;
  enzymeInducer: number;
  redFlags: string[];
};

function topShap(names: string[], phi: number[]): ShapRow[] {
  return names
    .map((name, index) => ({ name, value: phi[index] }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

export function inferClinic(bundle: ModelBundle, input: ClinicInput): InferenceResult {
  const started = performance.now();
  const features = buildFeatureVector(input);
  const low = bundle.modelB_lowClot;
  const high = bundle.modelB_highBleed;
  const marginLow = ensembleMargin(low.trees, features, low.initMargin);
  const marginHigh = ensembleMargin(high.trees, features, high.initMargin);
  const lowCal = predictIvap(low.vennAbers, sigmoid(marginLow));
  const highCal = predictIvap(high.vennAbers, sigmoid(marginHigh));
  const pOor = Math.min(1, lowCal.p + highCal.p);
  const set = conformalSet(lowCal.p, highCal.p, bundle.conformal3Class.qHat);
  const decision = triageBand({
    pLow: lowCal.p,
    pHigh: highCal.p,
    pOor,
    conformal: set,
    indicationValve: input.indicationValve >= 0.5,
    daysSinceLast: input.daysSinceLast,
    redFlag: input.redFlags.length > 0,
  });
  const modelA = bundle.modelA_iwpcSensitivity;
  const aVector = buildModelAVector(input);
  const marginA = ensembleMargin(modelA.trees, aVector, modelA.initMargin);
  const sensitivity = predictIvap(modelA.vennAbers, sigmoid(marginA));
  const shapLow = ensembleShap(low.trees, features, low.initMargin);
  const shapHigh = ensembleShap(high.trees, features, high.initMargin);
  return {
    pLow: lowCal.p,
    p0Low: lowCal.p0,
    p1Low: lowCal.p1,
    pHigh: highCal.p,
    p0High: highCal.p0,
    p1High: highCal.p1,
    pOor,
    marginLow,
    marginHigh,
    conformalSet: set,
    band: decision.band,
    windowLabel: decision.windowLabel,
    sensitivity: { p: sensitivity.p, p0: sensitivity.p0, p1: sensitivity.p1, heightened: sensitivity.p >= 0.55 },
    shapLow: topShap([...FEATURE_NAMES], shapLow.phi),
    shapHigh: topShap([...FEATURE_NAMES], shapHigh.phi),
    latencyMs: performance.now() - started,
    mlBypassed: input.redFlags.length > 0,
  };
}

export function assertNoDoseField(result: InferenceResult): void {
  const banned = ["dose", "recommendedDose", "weeklyDoseRecommendation", "doseChange"];
  for (const key of Object.keys(result)) {
    if (banned.includes(key)) throw new Error(`dosing field leaked: ${key}`);
  }
}
