import type { ConformalLabel, TriageBand, VennTable } from "./types.ts";

function interp(x: number, grid: number[], values: number[]): number {
  if (x <= grid[0]) return values[0];
  if (x >= grid[grid.length - 1]) return values[values.length - 1];
  let lo = 0;
  let hi = grid.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = grid[hi] - grid[lo];
  const t = span === 0 ? 0 : (x - grid[lo]) / span;
  return values[lo] + t * (values[hi] - values[lo]);
}

function clip01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function predictIvap(table: VennTable, score: number): { p0: number; p1: number; p: number } {
  const raw0 = interp(score, table.s, table.p0);
  const raw1 = interp(score, table.s, table.p1);
  const denom = 1 - raw0 + raw1;
  const raw = denom > 1e-12 ? raw1 / denom : raw1;
  return { p0: clip01(raw0), p1: clip01(raw1), p: clip01(raw) };
}

export function classProbabilities(pLow: number, pHigh: number): [number, number, number] {
  const pIn = Math.max(0, 1 - pLow - pHigh);
  const total = Math.max(pLow + pIn + pHigh, 1e-12);
  return [pLow / total, pIn / total, pHigh / total];
}

const LABELS: ConformalLabel[] = ["sub_therapeutic", "in_range", "supra_therapeutic"];

export function conformalSet(pLow: number, pHigh: number, qHat: number): ConformalLabel[] {
  const probs = classProbabilities(pLow, pHigh);
  const chosen = LABELS.filter((_, index) => 1 - probs[index] <= qHat + 1e-12);
  return chosen.length > 0 ? chosen : [...LABELS];
}

export function triageBand(input: {
  pLow: number;
  pHigh: number;
  pOor: number;
  conformal: ConformalLabel[];
  indicationValve: boolean;
  daysSinceLast: number;
  redFlag: boolean;
}): { band: TriageBand; windowLabel: string } {
  if (input.redFlag) return { band: "emergency", windowLabel: "Seek urgent hospital care today" };
  const priority =
    input.pOor >= 0.65 ||
    input.pLow >= 0.45 ||
    input.pHigh >= 0.45 ||
    (input.indicationValve && input.pLow >= 0.35);
  if (priority) {
    const sharp = Math.max(input.pLow, input.pHigh, input.pOor) >= 0.8;
    return { band: "priority", windowLabel: sharp ? "Priority recheck in 2 to 4 days" : "Priority recheck in 3 to 7 days" };
  }
  const soon =
    (input.pOor >= 0.4 && input.pOor < 0.65) ||
    (input.conformal.length >= 2 && input.daysSinceLast > 35);
  if (soon) return { band: "soon", windowLabel: "Confirm with a lab in 7 to 14 days" };
  const routine =
    input.pOor < 0.4 &&
    input.conformal.length === 1 &&
    input.conformal[0] === "in_range" &&
    input.daysSinceLast <= 28;
  if (routine) return { band: "routine", windowLabel: "Routine follow-up within 21 to 28 days" };
  return { band: "soon", windowLabel: "Confirm with a lab in 7 to 14 days" };
}
