import { infer, ruleCodes, type Bundle, type ChartInput } from "./engine.ts";

export type PinnedChart = {
  id: string;
  label: string;
  savedAt: string;
  chart: ChartInput;
};

const RANK: Record<string, number> = {
  emergency: 0,
  priority: 1,
  soon: 2,
  overdue: 3,
  routine: 4,
};

export function pinPriority(bundle: Bundle | null, chart: ChartInput): string | null {
  if (chart.redFlags.length > 0 || ruleCodes(chart).includes("emergency")) return "emergency";
  if (!bundle || chart.inrs.length === 0) return null;
  try {
    return infer(bundle, chart).priority;
  } catch {
    return null;
  }
}

export function sortPins(pins: PinnedChart[], bundle: Bundle | null): PinnedChart[] {
  return [...pins].sort((a, b) => {
    const left = pinPriority(bundle, a.chart);
    const right = pinPriority(bundle, b.chart);
    const rankA = left == null ? 9 : (RANK[left] ?? 9);
    const rankB = right == null ? 9 : (RANK[right] ?? 9);
    if (rankA !== rankB) return rankA - rankB;
    return a.label.localeCompare(b.label);
  });
}
