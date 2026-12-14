import type { ChartInput } from "./engine.ts";

export type FormRaw = {
  age: string;
  weightKg: string;
  heightCm: string;
  monthsOnWarfarin: string;
  comorbidityCount: string;
  weeklyDoseMg: string;
  missedDoses7d: string;
  asOf: string;
  inrs: { date: string; inr: string }[];
};

export type FormMessages = {
  age: string;
  weight: string;
  height: string;
  months: string;
  comorbid: string;
  dose: string;
  missed: string;
  date: string;
  inr: string;
};

export type InrFieldError = { date?: string; inr?: string };

export type FormErrors = {
  age?: string;
  weightKg?: string;
  heightCm?: string;
  monthsOnWarfarin?: string;
  comorbidityCount?: string;
  weeklyDoseMg?: string;
  missedDoses7d?: string;
  asOf?: string;
  inrs?: (InrFieldError | null)[];
};

export function rawFromChart(chart: ChartInput): FormRaw {
  return {
    age: String(chart.age),
    weightKg: String(chart.weightKg),
    heightCm: String(chart.heightCm),
    monthsOnWarfarin: String(chart.monthsOnWarfarin),
    comorbidityCount: String(chart.comorbidityCount),
    weeklyDoseMg: String(chart.weeklyDoseMg),
    missedDoses7d: String(chart.missedDoses7d),
    asOf: chart.asOf,
    inrs: chart.inrs.map((row) => ({ date: row.date, inr: String(row.inr) })),
  };
}

export function boundedNumber(
  raw: string,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false } {
  const text = raw.trim();
  if (text === "") return { ok: false };
  const value = Number(text);
  if (!Number.isFinite(value) || value < min || value > max) return { ok: false };
  return { ok: true, value };
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function validIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [year, month, day] = raw.split("-").map(Number);
  if (!Number.isFinite(Date.parse(raw))) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

export function assessForm(
  base: ChartInput,
  raw: FormRaw,
  messages: FormMessages,
): { chart: ChartInput | null; errors: FormErrors } {
  const errors: FormErrors = {};
  const age = boundedNumber(raw.age, 1, 110);
  const weight = boundedNumber(raw.weightKg, 10, 250);
  const height = boundedNumber(raw.heightCm, 50, 240);
  const months = boundedNumber(raw.monthsOnWarfarin, 0, 240);
  const comorbid = boundedNumber(raw.comorbidityCount, 0, 12);
  const dose = boundedNumber(raw.weeklyDoseMg, 0, 150);
  const missed = boundedNumber(raw.missedDoses7d, 0, 7);
  if (!age.ok) errors.age = messages.age;
  if (!weight.ok) errors.weightKg = messages.weight;
  if (!height.ok) errors.heightCm = messages.height;
  if (!months.ok) errors.monthsOnWarfarin = messages.months;
  if (!comorbid.ok) errors.comorbidityCount = messages.comorbid;
  if (!dose.ok) errors.weeklyDoseMg = messages.dose;
  if (!missed.ok) errors.missedDoses7d = messages.missed;
  if (!validIsoDate(raw.asOf)) errors.asOf = messages.date;

  const inrs: ChartInput["inrs"] = [];
  const inrErrors: (InrFieldError | null)[] = [];
  for (const row of raw.inrs) {
    const item: InrFieldError = {};
    if (!validIsoDate(row.date)) item.date = messages.date;
    const inr = boundedNumber(row.inr, 0.5, 12);
    if (!inr.ok) item.inr = messages.inr;
    if (!inr.ok || item.date) {
      inrErrors.push(item);
      continue;
    }
    inrErrors.push(null);
    inrs.push({ date: row.date, inr: inr.value });
  }
  if (inrErrors.some((item) => item)) errors.inrs = inrErrors;

  if (Object.keys(errors).length > 0 || !age.ok || !weight.ok || !height.ok || !months.ok || !comorbid.ok || !dose.ok || !missed.ok) {
    return { chart: null, errors };
  }

  return {
    chart: {
      ...base,
      age: age.value,
      weightKg: weight.value,
      heightCm: height.value,
      monthsOnWarfarin: months.value,
      weeklyDoseMg: dose.value,
      comorbidityCount: comorbid.value,
      missedDoses7d: missed.value,
      asOf: raw.asOf,
      inrs,
    },
    errors,
  };
}
