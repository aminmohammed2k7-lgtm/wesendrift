export const FEATURE_NAMES = [
  "age",
  "female",
  "weight_kg",
  "indication_valve",
  "months_on_warfarin",
  "weekly_dose_mg",
  "comorbidity_count",
  "prev_inr",
  "last_inr_dist",
  "last_inr_oor",
  "inr_slope_per_30d",
  "rolling_sd",
  "prior_in_range_frac",
  "n_prior_inrs",
  "days_since_last",
  "rifampicin",
  "cyp_inhibitor",
  "nsaid_antiplatelet",
  "missed_doses_7d",
  "vitk_shift",
  "herbal_use",
  "acute_illness",
  "recent_dose_change",
] as const;

export const MODEL_A_FEATURES = [
  "age",
  "female",
  "weight_kg",
  "height_cm",
  "indication_valve",
  "amiodarone",
  "enzyme_inducer",
] as const;

export function targetBounds(indicationValve: number): [number, number] {
  return indicationValve >= 0.5 ? [2.5, 3.5] : [2, 3];
}

export function inRangeTimeFraction(x1: number, x2: number, low: number, high: number): number {
  if (x1 === x2) return low <= x1 && x1 <= high ? 1 : 0;
  const span = Math.abs(x2 - x1);
  const overlap = Math.max(0, Math.min(Math.max(x1, x2), high) - Math.max(Math.min(x1, x2), low));
  return overlap / span;
}

export function rosendaalTtr(inrs: number[], gaps: number[], low: number, high: number): number | null {
  if (inrs.length < 2 || gaps.length !== inrs.length - 1) return null;
  let total = 0;
  let inside = 0;
  for (let i = 0; i < gaps.length; i += 1) {
    if (gaps[i] <= 0) continue;
    total += gaps[i];
    inside += gaps[i] * inRangeTimeFraction(inrs[i], inrs[i + 1], low, high);
  }
  return total <= 0 ? null : inside / total;
}

export type FeatureInput = {
  age: number;
  female: number;
  weightKg: number;
  indicationValve: number;
  monthsOnWarfarin: number;
  weeklyDoseMg: number;
  comorbidityCount: number;
  inrValues: number[];
  inrDays: number[];
  daysSinceLast: number;
  rifampicin: number;
  cypInhibitor: number;
  nsaid: number;
  missedDoses7d: number;
  vitkShift: number;
  herbal: number;
  acuteIllness: number;
  recentDoseChange: number;
};

export function buildFeatureVector(input: FeatureInput): number[] {
  if (input.inrValues.length === 0) throw new Error("at least one INR is required");
  const order = input.inrDays.map((day, index) => ({ day, index })).sort((a, b) => a.day - b.day);
  const values = order.map((item) => input.inrValues[item.index]);
  const days = order.map((item) => input.inrDays[item.index]);
  const [low, high] = targetBounds(input.indicationValve);
  const mid = 0.5 * (low + high);
  const half = 0.5 * (high - low);
  const prev = values[values.length - 1];
  const dist = (prev - mid) / half;
  const oor = prev < low || prev > high ? 1 : 0;
  let slope = 0;
  if (values.length >= 2) {
    const gap = Math.max(days[days.length - 1] - days[days.length - 2], 1e-6);
    slope = ((values[values.length - 1] - values[values.length - 2]) / gap) * 30;
  }
  const window = values.slice(-3);
  let rolling = 0;
  if (window.length >= 2) {
    const mean = window.reduce((sum, value) => sum + value, 0) / window.length;
    rolling = Math.sqrt(window.reduce((sum, value) => sum + (value - mean) ** 2, 0) / window.length);
  }
  const inside = values.filter((value) => value >= low && value <= high).length / values.length;
  return [
    input.age,
    input.female,
    input.weightKg,
    input.indicationValve,
    input.monthsOnWarfarin,
    input.weeklyDoseMg,
    input.comorbidityCount,
    prev,
    dist,
    oor,
    slope,
    rolling,
    inside,
    values.length,
    input.daysSinceLast,
    input.rifampicin,
    input.cypInhibitor,
    input.nsaid,
    input.missedDoses7d,
    input.vitkShift,
    input.herbal,
    input.acuteIllness,
    input.recentDoseChange,
  ];
}

export function buildModelAVector(input: {
  age: number;
  female: number;
  weightKg: number;
  heightCm: number;
  indicationValve: number;
  amiodarone: number;
  enzymeInducer: number;
}): number[] {
  return [
    input.age,
    input.female,
    input.weightKg,
    input.heightCm,
    input.indicationValve,
    input.amiodarone,
    input.enzymeInducer,
  ];
}
