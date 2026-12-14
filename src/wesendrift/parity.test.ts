import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { demoCases, RED_FLAGS } from "./cases.ts";
import { assessForm, boundedNumber, clampInt, rawFromChart, validIsoDate } from "./validate.ts";
import { readingLimits } from "./limits.ts";
import { sortPins } from "./roster.ts";
import { formatEthiopian, gregorianToEthiopian } from "./calendar.ts";
import { copy } from "./i18n.ts";
import {
  classProbs,
  conformalSet,
  ensembleShap,
  infer,
  inrIssue,
  marginOf,
  modelBFeatures,
  rosendaalTtr,
  ruleCodes,
  sigmoid,
  targetsFor,
  ttrReport,
  valveSiteOf,
  venn,
  type Bundle,
} from "./engine.ts";

const bundle = JSON.parse(readFileSync(new URL("../../public/models/wesendrift-v1.json", import.meta.url), "utf8")) as Bundle;
const fixtures = JSON.parse(readFileSync(new URL("../../shared/golden_fixtures.json", import.meta.url), "utf8")) as {
  cases: Array<{
    features: number[];
    marginLow: number;
    marginHigh: number;
    shapLow: number[];
    shapHigh: number[];
    p0Low: number;
    p1Low: number;
    pLow: number;
    p0High: number;
    p1High: number;
    pHigh: number;
    conformalSet: string[];
  }>;
};
const evidence = JSON.parse(readFileSync(new URL("../../public/models/evidence-v1.json", import.meta.url), "utf8")) as {
  demoCases: Array<{ id: string; features: number[]; conformalSet: string[]; pLow: number; pHigh: number }>;
};

test("morning list ranks a red flag ahead of the other presets", () => {
  const pins = demoCases.map((item, index) => ({
    id: item.id,
    label: String.fromCharCode(90 - index),
    savedAt: "2026-12-13T00:00:00.000Z",
    chart: item.input,
  }));
  const ordered = sortPins(pins, bundle);
  assert.equal(ordered[0].id, "red-flag-bleed");
  assert.notEqual(ordered[ordered.length - 1].id, "red-flag-bleed");
});

test("rosendaal handles a flat in-range pair and a fully out pair", () => {
  const inside = rosendaalTtr(
    [
      { date: "2026-01-01", inr: 2.4 },
      { date: "2026-01-31", inr: 2.6 },
    ],
    2,
    3,
  );
  assert.equal(inside, 1);
  const outside = rosendaalTtr(
    [
      { date: "2026-01-01", inr: 4 },
      { date: "2026-01-11", inr: 4 },
    ],
    2,
    3,
  );
  assert.equal(outside, 0);
});

test("python and typescript agree on golden fixtures", () => {
  assert.ok(fixtures.cases.length >= 20);
  fixtures.cases.forEach((raw, index) => {
    const x = raw.features;
    const low = ensembleShap(bundle.modelB_lowClot, x);
    const high = ensembleShap(bundle.modelB_highBleed, x);
    assert.ok(Math.abs(low.margin - raw.marginLow) < 1e-6, `margin low ${index}`);
    assert.ok(Math.abs(high.margin - raw.marginHigh) < 1e-6, `margin high ${index}`);
    assert.ok(Math.abs(marginOf(bundle.modelB_lowClot, x) - low.margin) < 1e-9);
    assert.ok(Math.abs(low.phi.reduce((s, v) => s + v, 0) + low.base - low.margin) < 1e-8);
    raw.shapLow.forEach((value, i) => assert.ok(Math.abs(low.phi[i] - value) < 1e-6, `${index} low ${i}`));
    raw.shapHigh.forEach((value, i) => assert.ok(Math.abs(high.phi[i] - value) < 1e-6, `${index} high ${i}`));
    const vLow = venn(bundle.modelB_lowClot.vennAbers, sigmoid(low.margin));
    const vHigh = venn(bundle.modelB_highBleed.vennAbers, sigmoid(high.margin));
    assert.ok(Math.abs(vLow.p0 - raw.p0Low) < 1e-6, `${index} p0 low`);
    assert.ok(Math.abs(vLow.p1 - raw.p1Low) < 1e-6, `${index} p1 low`);
    assert.ok(Math.abs(vLow.p - raw.pLow) < 1e-6, `${index} p low`);
    assert.ok(Math.abs(vHigh.p - raw.pHigh) < 1e-6, `${index} p high`);
    const set = conformalSet(classProbs(vLow.p, vHigh.p), bundle.conformal3Class.qHat, bundle.conformal3Class.labels);
    assert.deepEqual(set, raw.conformalSet, String(index));
  });
});

test("clinic demo charts match the committed evidence vectors", () => {
  for (const item of demoCases) {
    const expected = evidence.demoCases.find((row) => row.id === item.id);
    assert.ok(expected, item.id);
    const built = modelBFeatures(item.input);
    expected.features.forEach((value, i) => {
      assert.ok(Math.abs(built.values[i] - value) < 1e-6, `${item.id} feature ${built.names[i]} ${built.values[i]} vs ${value}`);
    });
    const result = infer(bundle, item.input);
    assert.deepEqual(result.conformalSet, expected.conformalSet, item.id);
    assert.ok(Math.abs(result.pLow - expected.pLow) < 1e-6, item.id);
    assert.ok(Math.abs(result.pHigh - expected.pHigh) < 1e-6, item.id);
    assert.equal("recommendedDoseMg" in result, false);
    if (item.id === "red-flag-bleed") assert.equal(result.priority, "emergency");
    if (item.id === "rural-long-gap") assert.ok(result.conformalSet.length >= 2);
  }
});

test("ethiopian calendar matches known anchors", () => {
  assert.deepEqual(gregorianToEthiopian("2024-09-11"), { year: 2017, month: 1, day: 1 });
  assert.equal(formatEthiopian("2024-09-11", "en"), "Meskerem 1, 2017 EC");
  assert.equal(formatEthiopian("2024-09-11", "am"), "መስከረም 1፣ 2017 ዓ.ም.");
  assert.deepEqual(gregorianToEthiopian("2023-09-11"), { year: 2015, month: 13, day: 6 });
  assert.deepEqual(gregorianToEthiopian("2023-09-12"), { year: 2016, month: 1, day: 1 });
  assert.deepEqual(gregorianToEthiopian("2024-09-10"), { year: 2016, month: 13, day: 5 });
  assert.deepEqual(gregorianToEthiopian("2025-01-07"), { year: 2017, month: 4, day: 29 });
  assert.equal(formatEthiopian("2025-01-07", "en"), "Tahsas 29, 2017 EC");
});

test("rosendaal edge cases do not crash and skip invalid spans", () => {
  assert.equal(ttrReport([], 2, 3, "2026-02-01").ttr, null);
  const single = ttrReport([{ date: "2026-01-01", inr: 2.4 }], 2, 3, "2026-02-01");
  assert.equal(single.ttr, null);
  assert.equal(single.openDays, 31);
  const unsorted = [
    { date: "2026-03-01", inr: 2.2 },
    { date: "2026-01-01", inr: 2.2 },
  ];
  assert.equal(ttrReport(unsorted, 2, 3).ttr, ttrReport([...unsorted].reverse(), 2, 3).ttr);
  const dup = ttrReport(
    [
      { date: "2026-01-01", inr: 2.5 },
      { date: "2026-01-01", inr: 2.5 },
      { date: "2026-01-31", inr: 2.5 },
    ],
    2,
    3,
  );
  assert.equal(dup.ttr, 1);
  assert.equal(inrIssue(0), "missing");
  assert.equal(inrIssue(-1), "missing");
  assert.equal(inrIssue(15), null);
  assert.equal(inrIssue(15.1), "high");
  const ignored = ttrReport(
    [
      { date: "2026-01-01", inr: 0 },
      { date: "2026-01-15", inr: 2.5 },
      { date: "2026-02-01", inr: 16 },
    ],
    2,
    3,
  );
  assert.equal(ignored.ttr, null);
  const long = ttrReport(
    [
      { date: "2026-01-01", inr: 2.5 },
      { date: "2026-04-01", inr: 2.5 },
    ],
    2,
    3,
    "2026-04-10",
  );
  assert.equal(long.ttr, null);
  assert.equal(long.excludedGaps, 1);
  const mixed = ttrReport(
    [
      { date: "2026-01-01", inr: 2.2 },
      { date: "2026-01-21", inr: 2.2 },
      { date: "2026-05-01", inr: 4 },
    ],
    2,
    3,
  );
  assert.equal(mixed.excludedGaps, 1);
  assert.equal(mixed.ttr, 1);
});

test("valve history keeps the measured TTR and drops the open tail", () => {
  const valve = demoCases[0].input;
  const report = ttrReport(valve.inrs, 2.5, 3.5, valve.asOf);
  assert.equal(report.openDays, 42);
  assert.equal(report.excludedGaps, 0);
  assert.equal(Math.round((report.ttr ?? 0) * 100), 92);
  const rural = demoCases.find((item) => item.id === "rural-long-gap");
  assert.ok(rural);
  const ruralReport = ttrReport(rural.input.inrs, 2.5, 3.5, rural.input.asOf);
  assert.equal(ruralReport.excludedGaps, 1);
  assert.equal(ruralReport.ttr, null);
  assert.equal(ruralReport.openDays, 68);
});

test("aortic target is 2 to 3 and mitral demos stay on 2.5 to 3.5", () => {
  const valve = demoCases[0].input;
  assert.equal(valveSiteOf(valve), "mitral");
  assert.deepEqual(targetsFor("mitral"), { low: 2.5, high: 3.5, mid: 3 });
  assert.deepEqual(targetsFor("aortic"), { low: 2, high: 3, mid: 2.5 });
  const mitral = modelBFeatures(valve);
  const aortic = modelBFeatures({ ...valve, valveSite: "aortic", indicationValve: true });
  const dist = mitral.names.indexOf("last_inr_dist");
  const flag = mitral.names.indexOf("indication_valve");
  assert.equal(aortic.values[flag], 1);
  assert.notEqual(aortic.values[dist], mitral.values[dist]);
  assert.equal(valve.rifampicin, true);
  assert.equal(valve.enzymeInducer, false);
  const af = demoCases[1].input;
  assert.equal(af.amiodarone, true);
  assert.equal(af.cypInhibitor, false);
  const afBuilt = modelBFeatures(af);
  assert.equal(afBuilt.values[afBuilt.names.indexOf("cyp_inhibitor")], 1);
});

test("each red flag alone forces emergency", () => {
  assert.equal(RED_FLAGS.length, 7);
  for (const flag of RED_FLAGS) {
    const input = { ...demoCases[0].input, redFlags: [flag.id] };
    assert.deepEqual(ruleCodes(input), ["emergency"]);
    assert.equal(infer(bundle, input).priority, "emergency");
  }
  const empty = { ...demoCases[0].input, inrs: [], redFlags: [] };
  assert.deepEqual(ruleCodes(empty), ["no-inr"]);
  assert.doesNotThrow(() => infer(bundle, empty));
});

test("amharic covers the four tabs and the same keys as english", () => {
  for (const key of ["chart", "whatif", "evidence", "book"] as const) {
    assert.ok(copy.am[key].length > 0);
    assert.notEqual(copy.am[key], copy.en[key]);
  }
  assert.deepEqual(Object.keys(copy.en).sort(), Object.keys(copy.am).sort());
  assert.match(copy.en.nullFurther, /further label permutations/);
  assert.doesNotMatch(copy.en.apply, /left/);
  assert.doesNotMatch(copy.am.apply, /ግራ/);
  assert.notEqual(copy.en.eraseNow, copy.am.eraseNow);
  assert.equal(copy.en.atCut, "at");
  assert.notEqual(copy.am.atCut, copy.en.atCut);
  assert.notEqual(copy.am.fairTitle, copy.en.fairTitle);
  assert.match(copy.am.fairTitle, /[\u1200-\u137F]/);
  assert.match(copy.am.nullTail, /0\.50/);
  assert.equal(copy.en.modelBOnly, "Model B is trained only on the mechanistic simulator.");
  assert.equal(copy.en.gateShap, "TreeSHAP additivity");
  assert.notEqual(copy.am.gateNullMany, copy.en.gateNullMany);
  assert.match(copy.en.gateFile, /training script record/);
  assert.match(copy.am.daysGap, /ሙከራ/);
  assert.doesNotMatch(copy.am.daysGap, /ስንኳስ/);
  assert.match(copy.en.daysGap, /same day through 120 days/);
});

test("empty and out of range chart fields do not become zeros", () => {
  const raw = rawFromChart(demoCases[0].input);
  raw.weightKg = "";
  raw.age = "0";
  raw.asOf = "";
  raw.inrs[0].inr = "0";
  const judged = assessForm(demoCases[0].input, raw, {
    age: "age",
    weight: "weight",
    height: "height",
    months: "months",
    comorbid: "comorbid",
    dose: "dose",
    missed: "missed",
    date: "date",
    inr: "inr",
  });
  assert.equal(judged.chart, null);
  assert.ok(judged.errors.weightKg);
  assert.ok(judged.errors.age);
  assert.ok(judged.errors.asOf);
  assert.equal(boundedNumber("", 1, 110).ok, false);
  assert.equal(boundedNumber("40", 1, 110).ok, true);
  assert.equal(validIsoDate("2026-02-31"), false);
  assert.equal(validIsoDate("2026-02-03"), true);
  assert.equal(clampInt(3.6, 0, 120), 4);
  assert.equal(clampInt(-2, 0, 120), 0);
  assert.equal(clampInt(400, 0, 120), 120);
  assert.equal(clampInt(Number.NaN, 0, 120), 0);
});

test("weak slices show on the card and a red flag clears them", () => {
  const young = readingLimits({ age: 29, daysSinceLast: 42, priority: "priority" });
  assert.equal(young.age60, false);
  assert.equal(young.longGap, false);
  assert.equal(young.bleed, true);
  const older = readingLimits({ age: 61, daysSinceLast: 18, priority: "soon" });
  assert.equal(older.age60, true);
  assert.equal(older.longGap, false);
  const gap = readingLimits({ age: 44, daysSinceLast: 68, priority: "priority" });
  assert.equal(gap.longGap, true);
  assert.equal(gap.age60, false);
  assert.equal(readingLimits({ age: 60, daysSinceLast: 45, priority: "routine" }).age60, true);
  assert.equal(readingLimits({ age: 60, daysSinceLast: 45, priority: "routine" }).longGap, false);
  const emergency = readingLimits({ age: 70, daysSinceLast: 90, priority: "emergency" });
  assert.deepEqual(emergency, { age60: false, longGap: false, bleed: false });
});

