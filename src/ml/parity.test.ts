import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { conformalSet, predictIvap, triageBand } from "./calibration.ts";
import { ensembleMargin, sigmoid } from "./gbdt.ts";
import { inRangeTimeFraction, rosendaalTtr } from "./features.ts";
import { assertNoDoseField, inferClinic } from "./infer.ts";
import { ensembleShap } from "./treeshap.ts";
import type { ModelBundle } from "./types.ts";
import { copy } from "../wesendrift/i18n.ts";

const bundle = JSON.parse(readFileSync(new URL("../../public/models/wesendrift-v1.json", import.meta.url), "utf8")) as ModelBundle;
const fixtures = JSON.parse(readFileSync(new URL("../../shared/golden_fixtures.json", import.meta.url), "utf8")) as {
  cases: Array<{
    features: number[];
    marginLow: number;
    marginHigh: number;
    baseLow: number;
    baseHigh: number;
    shapLow: number[];
    shapHigh: number[];
    pLow: number;
    pHigh: number;
    p0Low: number;
    p1Low: number;
    conformalSet: string[];
  }>;
};

describe("python parity", () => {
  it("matches margins, Venn-ABERS, TreeSHAP, and conformal sets", () => {
    for (const row of fixtures.cases) {
      const low = ensembleMargin(bundle.modelB_lowClot.trees, row.features, bundle.modelB_lowClot.initMargin);
      const high = ensembleMargin(bundle.modelB_highBleed.trees, row.features, bundle.modelB_highBleed.initMargin);
      assert.ok(Math.abs(low - row.marginLow) < 1e-6, `low margin ${low} vs ${row.marginLow}`);
      assert.ok(Math.abs(high - row.marginHigh) < 1e-6);
      const shapLow = ensembleShap(bundle.modelB_lowClot.trees, row.features, bundle.modelB_lowClot.initMargin);
      const shapHigh = ensembleShap(bundle.modelB_highBleed.trees, row.features, bundle.modelB_highBleed.initMargin);
      assert.ok(Math.abs(shapLow.margin - row.marginLow) < 1e-6);
      assert.ok(Math.abs(shapHigh.margin - row.marginHigh) < 1e-6);
      row.shapLow.forEach((value, index) => {
        assert.ok(Math.abs(shapLow.phi[index] - value) < 1e-6, `shap low ${index}`);
      });
      row.shapHigh.forEach((value, index) => {
        assert.ok(Math.abs(shapHigh.phi[index] - value) < 1e-6, `shap high ${index}`);
      });
      const pLow = predictIvap(bundle.modelB_lowClot.vennAbers, sigmoid(low));
      const pHigh = predictIvap(bundle.modelB_highBleed.vennAbers, sigmoid(high));
      assert.ok(Math.abs(pLow.p - row.pLow) < 1e-6);
      assert.ok(Math.abs(pHigh.p - row.pHigh) < 1e-6);
      assert.ok(Math.abs(pLow.p0 - row.p0Low) < 1e-5);
      const set = conformalSet(pLow.p, pHigh.p, bundle.conformal3Class.qHat);
      assert.deepEqual(set, row.conformalSet);
    }
  });
});

describe("safety and ttr", () => {
  it("keeps dosing fields out of the result and overrides red flags", () => {
    const result = inferClinic(bundle, {
      age: 40,
      female: 1,
      weightKg: 60,
      heightCm: 160,
      indicationValve: 1,
      monthsOnWarfarin: 10,
      weeklyDoseMg: 35,
      comorbidityCount: 1,
      amiodarone: 0,
      enzymeInducer: 0,
      inrValues: [2.8],
      inrDays: [0],
      daysSinceLast: 20,
      rifampicin: 0,
      cypInhibitor: 0,
      nsaid: 0,
      missedDoses7d: 0,
      vitkShift: 0,
      herbal: 0,
      acuteIllness: 0,
      recentDoseChange: 0,
      redFlags: ["black-stool"],
    });
    assert.equal(result.band, "emergency");
    assert.equal(result.mlBypassed, true);
    assertNoDoseField(result);
    const plain = triageBand({
      pLow: 0.1,
      pHigh: 0.1,
      pOor: 0.2,
      conformal: ["in_range"],
      indicationValve: false,
      daysSinceLast: 14,
      redFlag: false,
    });
    assert.equal(plain.band, "routine");
  });

  it("matches Rosendaal edge cases", () => {
    assert.equal(inRangeTimeFraction(2, 3, 2, 3), 1);
    assert.equal(inRangeTimeFraction(1, 3, 2, 3), 0.5);
    assert.equal(inRangeTimeFraction(4, 5, 2, 3), 0);
    assert.equal(rosendaalTtr([2, 3], [10], 2, 3), 1);
    assert.equal(rosendaalTtr([2.4], [], 2, 3), null);
  });

  it("keeps English and Amharic keys aligned", () => {
    assert.deepEqual(Object.keys(copy.en).sort(), Object.keys(copy.am).sort());
  });
});
