/** Browser inference. No network, no dose field, no randomness. */

export type Tree = {
  l: number[];
  r: number[];
  f: number[];
  t: number[];
  v: number[];
  w: number[];
};

export type Knots = { s: number[]; p0: number[]; p1: number[] };

export type Boosted = {
  featureNames?: string[];
  initMargin: number;
  learningRate: number;
  trees: Tree[];
  vennAbers: Knots;
};

export type Bundle = {
  version: string;
  trainedSeed: number;
  featureNames: string[];
  modelA_iwpcSensitivity: Boosted & { featureNames: string[] };
  modelB_lowClot: Boosted;
  modelB_highBleed: Boosted;
  conformal3Class: {
    alpha: number;
    qHat: number;
    empiricalCoverage: number;
    labels: string[];
  };
};

export type InrPoint = { date: string; inr: number };

export type ValveSite = "mitral" | "aortic" | "none";

export type ChartInput = {
  age: number;
  female: boolean;
  weightKg: number;
  heightCm: number;
  indicationValve: boolean;
  valveSite?: ValveSite;
  monthsOnWarfarin: number;
  weeklyDoseMg: number;
  comorbidityCount: number;
  inrs: InrPoint[];
  asOf: string;
  rifampicin: boolean;
  cypInhibitor: boolean;
  nsaid: boolean;
  missedDoses7d: number;
  vitkShift: -1 | 0 | 1;
  herbal: boolean;
  acuteIllness: boolean;
  recentDoseChange: boolean;
  amiodarone: boolean;
  enzymeInducer: boolean;
  redFlags: string[];
};

export type Priority = "emergency" | "priority" | "soon" | "routine" | "overdue";

export type ShapRow = { name: string; value: number };

/** Inference output. There is intentionally no dose recommendation property. */
export type InferenceResult = {
  pLow: number;
  pHigh: number;
  pIn: number;
  pOor: number;
  p0Low: number;
  p1Low: number;
  p0High: number;
  p1High: number;
  marginLow: number;
  marginHigh: number;
  conformalSet: string[];
  uncertain: boolean;
  priority: Priority;
  shapLow: ShapRow[];
  shapHigh: ShapRow[];
  sensitivityP: number;
  sensitivityP0: number;
  sensitivityP1: number;
  heightened: boolean;
  sensitivityShap: ShapRow[];
  ttr: number | null;
  targetLow: number;
  targetHigh: number;
  daysSinceLast: number;
  latencyMs: number;
  sharp: boolean;
  pastFourWeeks: boolean;
};

const DAY = 86400000;
export const ROSENDAAL_MAX_GAP_DAYS = 56;

export function utcDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, (m ?? 1) - 1, d ?? 1);
}

export function daysBetween(earlier: string, later: string): number {
  return (utcDay(later) - utcDay(earlier)) / DAY;
}

export function inrIssue(inr: number): "missing" | "high" | null {
  if (!Number.isFinite(inr) || inr <= 0) return "missing";
  if (inr > 15) return "high";
  return null;
}

export function valveSiteOf(input: { indicationValve: boolean; valveSite?: ValveSite }): ValveSite {
  if (input.valveSite === "mitral" || input.valveSite === "aortic" || input.valveSite === "none") return input.valveSite;
  return input.indicationValve ? "mitral" : "none";
}

export function targetsFor(site: ValveSite): { low: number; high: number; mid: number } {
  return site === "mitral" ? { low: 2.5, high: 3.5, mid: 3 } : { low: 2, high: 3, mid: 2.5 };
}

export function targets(valve: boolean): { low: number; high: number; mid: number } {
  return targetsFor(valve ? "mitral" : "none");
}

function sortedInrs(points: InrPoint[]): InrPoint[] {
  return [...points]
    .filter((p) => p.date && inrIssue(p.inr) === null)
    .sort((a, b) => utcDay(a.date) - utcDay(b.date));
}

export type TtrReport = {
  ttr: number | null;
  excludedGaps: number;
  firstDate: string | null;
  lastDate: string | null;
  openDays: number | null;
};

export function ttrReport(points: InrPoint[], low: number, high: number, asOf?: string): TtrReport {
  const series = sortedInrs(points);
  if (series.length < 2) {
    const only = series[0];
    return {
      ttr: null,
      excludedGaps: 0,
      firstDate: only?.date ?? null,
      lastDate: only?.date ?? null,
      openDays: only && asOf ? Math.max(0, daysBetween(only.date, asOf)) : null,
    };
  }
  let numer = 0;
  let denom = 0;
  let excludedGaps = 0;
  for (let i = 0; i < series.length - 1; i++) {
    const dt = daysBetween(series[i].date, series[i + 1].date);
    if (dt <= 0) continue;
    if (dt > ROSENDAAL_MAX_GAP_DAYS) {
      excludedGaps += 1;
      continue;
    }
    const a = series[i].inr;
    const b = series[i + 1].inr;
    let frac = 0;
    if (a === b) frac = a >= low && a <= high ? 1 : 0;
    else {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      frac = Math.max(0, Math.min(hi, high) - Math.max(lo, low)) / (hi - lo);
    }
    numer += frac * dt;
    denom += dt;
  }
  const last = series[series.length - 1];
  return {
    ttr: denom > 0 ? numer / denom : null,
    excludedGaps,
    firstDate: series[0].date,
    lastDate: last.date,
    openDays: asOf ? Math.max(0, daysBetween(last.date, asOf)) : null,
  };
}

export function rosendaalTtr(points: InrPoint[], low: number, high: number): number | null {
  return ttrReport(points, low, high).ttr;
}

export type RuleCode = "emergency" | "no-inr" | "invalid-inr" | "below" | "above" | "long-gap" | "trigger" | "steady";

export function ruleCodes(input: ChartInput): RuleCode[] {
  if (input.redFlags.length > 0) return ["emergency"];
  const series = sortedInrs(input.inrs);
  if (series.length === 0) return input.inrs.some((p) => inrIssue(p.inr)) ? ["invalid-inr"] : ["no-inr"];
  const site = valveSiteOf(input);
  const band = targetsFor(site);
  const last = series[series.length - 1];
  const days = Math.max(0, daysBetween(last.date, input.asOf));
  const codes: RuleCode[] = [];
  if (input.inrs.some((p) => inrIssue(p.inr))) codes.push("invalid-inr");
  if (last.inr < band.low) codes.push("below");
  else if (last.inr > band.high) codes.push("above");
  if (days > 28) codes.push("long-gap");
  if (
    input.rifampicin ||
    input.amiodarone ||
    input.cypInhibitor ||
    input.enzymeInducer ||
    input.missedDoses7d > 0 ||
    input.nsaid
  ) {
    codes.push("trigger");
  }
  if (codes.length === 0) codes.push("steady");
  return codes;
}

function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const v = values.reduce((s, x) => s + (x - mean) ** 2, 0) / values.length;
  return Math.sqrt(v);
}

export function modelBFeatures(input: ChartInput): { names: string[]; values: number[]; daysSinceLast: number } {
  const site = valveSiteOf(input);
  const { low, high, mid } = targetsFor(site);
  const series = sortedInrs(input.inrs);
  const last = series[series.length - 1];
  const prevInr = last ? last.inr : mid;
  const daysSinceLast = last ? Math.max(0, daysBetween(last.date, input.asOf)) : 28;
  let slope = 0;
  if (series.length >= 2) {
    const a = series[series.length - 2];
    const dt = Math.max(1, daysBetween(a.date, last.date));
    slope = ((last.inr - a.inr) / dt) * 30;
  }
  const window = series.slice(-3).map((p) => p.inr);
  const rolling = stdev(window);
  const inRange = series.map((p) => (p.inr >= low && p.inr <= high ? 1 : 0));
  const prior = inRange.length ? inRange.reduce<number>((s, v) => s + v, 0) / inRange.length : 0;
  const dist = (prevInr - mid) / (0.5 * (high - low));
  const values = [
    input.age,
    input.female ? 1 : 0,
    input.weightKg,
    site === "none" ? 0 : 1,
    input.monthsOnWarfarin,
    input.weeklyDoseMg,
    input.comorbidityCount,
    prevInr,
    dist,
    prevInr < low || prevInr > high ? 1 : 0,
    slope,
    rolling,
    prior,
    series.length,
    daysSinceLast,
    input.rifampicin ? 1 : 0,
    input.cypInhibitor || input.amiodarone ? 1 : 0,
    input.nsaid ? 1 : 0,
    input.missedDoses7d,
    input.vitkShift,
    input.herbal ? 1 : 0,
    input.acuteIllness ? 1 : 0,
    input.recentDoseChange ? 1 : 0,
  ];
  const names = [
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
  ];
  return { names, values, daysSinceLast };
}

export function modelAFeatures(input: ChartInput): number[] {
  const site = valveSiteOf(input);
  return [
    input.age,
    input.female ? 1 : 0,
    input.weightKg,
    input.heightCm,
    site === "none" ? 0 : 1,
    input.amiodarone ? 1 : 0,
    input.enzymeInducer || input.rifampicin ? 1 : 0,
  ];
}

export function leafValue(tree: Tree, x: number[]): number {
  let node = 0;
  while (tree.l[node] >= 0) {
    const feat = tree.f[node];
    node = x[feat] <= tree.t[node] ? tree.l[node] : tree.r[node];
  }
  return tree.v[node];
}

export function marginOf(model: Boosted, x: number[]): number {
  let total = model.initMargin;
  for (const tree of model.trees) total += leafValue(tree, x);
  return total;
}

type El = { feature: number; zero: number; one: number; pweight: number };

function extend(path: El[], zero: number, one: number, feature: number): El[] {
  const out = path.map((el) => ({ ...el }));
  const unique = out.length;
  out.push({ feature, zero, one, pweight: unique === 0 ? 1 : 0 });
  for (let i = unique - 1; i >= 0; i--) {
    out[i + 1].pweight += (one * out[i].pweight * (i + 1)) / (unique + 1);
    out[i].pweight = (zero * out[i].pweight * (unique - i)) / (unique + 1);
  }
  return out;
}

function unwind(path: El[], pathIndex: number): El[] {
  const out = path.map((el) => ({ ...el }));
  const unique = out.length - 1;
  const one = out[pathIndex].one;
  const zero = out[pathIndex].zero;
  let next = out[unique].pweight;
  for (let i = unique - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = out[i].pweight;
      out[i].pweight = (next * (unique + 1)) / ((i + 1) * one);
      next = tmp - (out[i].pweight * zero * (unique - i)) / (unique + 1);
    } else {
      out[i].pweight = (out[i].pweight * (unique + 1)) / (zero * (unique - i));
    }
  }
  for (let i = pathIndex; i < unique; i++) {
    out[i].feature = out[i + 1].feature;
    out[i].zero = out[i + 1].zero;
    out[i].one = out[i + 1].one;
  }
  out.pop();
  return out;
}

function unwoundSum(path: El[], pathIndex: number): number {
  const unique = path.length - 1;
  const one = path[pathIndex].one;
  const zero = path[pathIndex].zero;
  let next = path[unique].pweight;
  let total = 0;
  for (let i = unique - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = next / ((i + 1) * one);
      total += tmp;
      next = path[i].pweight - tmp * zero * (unique - i);
    } else {
      total += path[i].pweight / (zero * (unique - i));
    }
  }
  return total * (unique + 1);
}

function shapOne(tree: Tree, x: number[]): { phi: number[]; base: number } {
  const phi = new Array(x.length).fill(0);
  const walk = (node: number, path: El[], pZero: number, pOne: number, pFeature: number) => {
    let next = extend(path, pZero, pOne, pFeature);
    if (tree.r[node] < 0) {
      const depth = next.length - 1;
      for (let i = 1; i <= depth; i++) {
        const w = unwoundSum(next, i);
        const el = next[i];
        if (el.feature >= 0) phi[el.feature] += w * (el.one - el.zero) * tree.v[node];
      }
      return;
    }
    const split = tree.f[node];
    const left = tree.l[node];
    const right = tree.r[node];
    const hot = x[split] <= tree.t[node] ? left : right;
    const cold = hot === left ? right : left;
    const weight = tree.w[node];
    const hotZero = tree.w[hot] / weight;
    const coldZero = tree.w[cold] / weight;
    let incomingZero = 1;
    let incomingOne = 1;
    for (let i = 0; i < next.length; i++) {
      if (next[i].feature === split) {
        incomingZero = next[i].zero;
        incomingOne = next[i].one;
        next = unwind(next, i);
        break;
      }
    }
    walk(hot, next, hotZero * incomingZero, incomingOne, split);
    walk(cold, next, coldZero * incomingZero, 0, split);
  };
  walk(0, [], 1, 1, -1);
  return { phi, base: tree.v[0] };
}

export function ensembleShap(model: Boosted, x: number[]): { phi: number[]; base: number; margin: number } {
  const phi = new Array(x.length).fill(0);
  let base = model.initMargin;
  for (const tree of model.trees) {
    const part = shapOne(tree, x);
    for (let i = 0; i < phi.length; i++) phi[i] += part.phi[i];
    base += part.base;
  }
  const margin = phi.reduce((s, v) => s + v, 0) + base;
  return { phi, base, margin };
}

function interp(grid: number[], values: number[], x: number): number {
  if (x <= grid[0]) return values[0];
  const last = grid.length - 1;
  if (x >= grid[last]) return values[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = grid[hi] - grid[lo];
  if (span === 0) return values[lo];
  const t = (x - grid[lo]) / span;
  return values[lo] * (1 - t) + values[hi] * t;
}

export function sigmoid(z: number): number {
  const clipped = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-clipped));
}

export function venn(knots: Knots, score: number): { p0: number; p1: number; p: number } {
  const p0 = Math.min(1, Math.max(0, interp(knots.s, knots.p0, score)));
  const p1 = Math.min(1, Math.max(0, interp(knots.s, knots.p1, score)));
  const denom = 1 - p0 + p1;
  const p = denom <= 1e-12 ? p1 : Math.min(1, Math.max(0, p1 / denom));
  return { p0, p1, p };
}

/** Column order matches training: sub-therapeutic, in range, supra-therapeutic. */
export function classProbs(pLow: number, pHigh: number): number[] {
  const low = Math.min(1, Math.max(0, pLow));
  const high = Math.min(1, Math.max(0, pHigh));
  const inn = Math.max(0, 1 - low - high);
  const sum = low + inn + high || 1;
  return [low / sum, inn / sum, high / sum];
}

const DEFAULT_LABELS = ["sub_therapeutic", "in_range", "supra_therapeutic"];

export function conformalSet(probs: number[], qHat: number, labels: string[] = DEFAULT_LABELS): string[] {
  const chosen = labels.filter((_, i) => 1 - (probs[i] ?? 0) <= qHat + 1e-12);
  return chosen.length > 0 ? chosen : [...labels];
}

export function decidePriority(input: {
  redFlags: string[];
  pLow: number;
  pHigh: number;
  pOor: number;
  set: string[];
  valve: boolean;
  daysSinceLast: number;
}): { priority: Priority; sharp: boolean } {
  if (input.redFlags.length > 0) return { priority: "emergency", sharp: false };
  const sharp = Math.max(input.pLow, input.pHigh, input.pOor) >= 0.8;
  const priorityHit =
    input.pOor >= 0.65 || input.pLow >= 0.45 || input.pHigh >= 0.45 || (input.valve && input.pLow >= 0.35);
  if (priorityHit) return { priority: "priority", sharp };
  const multi = input.set.length >= 2;
  const soonBand = (input.pOor >= 0.4 && input.pOor < 0.65) || (multi && input.daysSinceLast > 35);
  if (soonBand) return { priority: "soon", sharp: false };
  const routine =
    input.pOor < 0.4 && input.set.length === 1 && input.set[0] === "in_range" && input.daysSinceLast <= 28;
  if (routine) return { priority: "routine", sharp: false };
  if (input.daysSinceLast > 28) return { priority: "overdue", sharp: false };
  return { priority: "soon", sharp: false };
}

function topShap(names: string[], phi: number[]): ShapRow[] {
  return names
    .map((name, i) => ({ name, value: phi[i] ?? 0 }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 6);
}

export function infer(bundle: Bundle, input: ChartInput): InferenceResult {
  const started = typeof performance !== "undefined" ? performance.now() : 0;
  const built = modelBFeatures(input);
  const x = built.values;
  const low = ensembleShap(bundle.modelB_lowClot, x);
  const high = ensembleShap(bundle.modelB_highBleed, x);
  const vLow = venn(bundle.modelB_lowClot.vennAbers, sigmoid(low.margin));
  const vHigh = venn(bundle.modelB_highBleed.vennAbers, sigmoid(high.margin));
  const probs = classProbs(vLow.p, vHigh.p);
  const set = conformalSet(probs, bundle.conformal3Class.qHat, bundle.conformal3Class.labels);
  const ax = modelAFeatures(input);
  const sens = ensembleShap(bundle.modelA_iwpcSensitivity, ax);
  const vA = venn(bundle.modelA_iwpcSensitivity.vennAbers, sigmoid(sens.margin));
  const site = valveSiteOf(input);
  const { low: tLow, high: tHigh } = targetsFor(site);
  const pOor = Math.min(1, vLow.p + vHigh.p);
  const decision = decidePriority({
    redFlags: input.redFlags,
    pLow: vLow.p,
    pHigh: vHigh.p,
    pOor,
    set,
    valve: site !== "none",
    daysSinceLast: built.daysSinceLast,
  });
  const ended = typeof performance !== "undefined" ? performance.now() : started;
  return {
    pLow: vLow.p,
    pHigh: vHigh.p,
    pIn: probs[1],
    pOor,
    p0Low: vLow.p0,
    p1Low: vLow.p1,
    p0High: vHigh.p0,
    p1High: vHigh.p1,
    marginLow: low.margin,
    marginHigh: high.margin,
    conformalSet: set,
    uncertain: set.length >= 2,
    priority: decision.priority,
    sharp: decision.sharp,
    pastFourWeeks: built.daysSinceLast > 28,
    shapLow: topShap(built.names, low.phi),
    shapHigh: topShap(built.names, high.phi),
    sensitivityP: vA.p,
    sensitivityP0: vA.p0,
    sensitivityP1: vA.p1,
    heightened: vA.p >= 0.55,
    sensitivityShap: topShap(bundle.modelA_iwpcSensitivity.featureNames, sens.phi),
    ttr: ttrReport(input.inrs, tLow, tHigh, input.asOf).ttr,
    targetLow: tLow,
    targetHigh: tHigh,
    daysSinceLast: built.daysSinceLast,
    latencyMs: Math.max(0, ended - started),
  };
}

export const FEATURE_LABELS: Record<string, { en: string; am: string }> = {
  age: { en: "Age", am: "ዕድሜ" },
  female: { en: "Female", am: "ሴት" },
  weight_kg: { en: "Weight", am: "ክብደት" },
  height_cm: { en: "Height", am: "ቁመት" },
  indication_valve: { en: "Mechanical valve target", am: "ሰው ሠራሽ ቫልቭ" },
  months_on_warfarin: { en: "Months on warfarin", am: "የዋርፋሪን ወራት" },
  weekly_dose_mg: { en: "Current weekly dose (context only)", am: "ያለው ሳምንታዊ መጠን (መረጃ ብቻ)" },
  comorbidity_count: { en: "Comorbidity count", am: "ተጓዳኝ ሕመሞች" },
  prev_inr: { en: "Latest INR", am: "የመጨረሻው INR" },
  last_inr_dist: { en: "Distance from target middle", am: "ከወሰኑ መሃል ርቀት" },
  last_inr_oor: { en: "Latest INR already outside range", am: "ያለፈው INR ከወሰን ውጭ" },
  inr_slope_per_30d: { en: "Recent INR slope", am: "የINR አዝማሚያ" },
  rolling_sd: { en: "Recent INR variability", am: "የINR መዋዠቅ" },
  prior_in_range_frac: { en: "Share of INRs in range", am: "በወሰን ውስጥ የነበሩ" },
  n_prior_inrs: { en: "Number of recorded INRs", am: "የተመዘገቡ INR" },
  days_since_last: { en: "Days since last INR", am: "ካለፈው INR ቀናት" },
  rifampicin: { en: "Rifampicin (anti-TB)", am: "ሪፋምፒሲን (የቲቢ መድኃኒት)" },
  cyp_inhibitor: { en: "Short-acting CYP inhibitor", am: "አጭር ጊዜ የCYP ማገድ" },
  nsaid_antiplatelet: { en: "NSAID or aspirin", am: "አስፕሪን ወይም NSAID" },
  missed_doses_7d: { en: "Missed doses in 7 days", am: "ባለፉት 7 ቀናት ያመለጡ መጠኖች" },
  vitk_shift: { en: "Vitamin K shift (gomen or fasting)", am: "የቫይታሚን ኬ ለውጥ (ጎመን ወይም ጾም)" },
  herbal_use: { en: "Garlic, ginger, fenugreek, or flax", am: "ነጭ ሽንኩርት፣ ዝንጅብል፣ አብሽ ወይም ተልባ" },
  acute_illness: { en: "Fever, diarrhea, or poor intake", am: "ትኩሳት፣ ተቅማጥ ወይም ደካማ አመጋገብ" },
  recent_dose_change: { en: "Clinician changed the dose recently", am: "ሐኪም መጠኑን በቅርቡ ቀይሯል" },
  amiodarone: { en: "Amiodarone", am: "አሚዮዳሮን" },
  enzyme_inducer: { en: "Enzyme inducer", am: "ኢንዛይም የሚያነቃቃ መድኃኒት" },
};
