import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { demoCases } from "./cases.ts";
import {
  classProbs,
  conformalSet,
  ensembleShap,
  infer,
  marginOf,
  modelBFeatures,
  rosendaalTtr,
  sigmoid,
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
