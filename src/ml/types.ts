export type PackedTree = {
  l: number[];
  r: number[];
  f: number[];
  t: number[];
  v: number[];
  w: number[];
};

export type VennTable = { s: number[]; p0: number[]; p1: number[] };

export type DirectionalModel = {
  initMargin: number;
  learningRate: number;
  trees: PackedTree[];
  vennAbers: VennTable;
};

export type ModelBundle = {
  version: string;
  trainedSeed: number;
  featureNames: string[];
  nodeValuesScaledByLearningRate: boolean;
  modelA_iwpcSensitivity: DirectionalModel & {
    featureNames: string[];
    label: string;
    imputeMedians: { weight_kg: number; height_cm: number };
  };
  modelB_lowClot: DirectionalModel;
  modelB_highBleed: DirectionalModel;
  conformal3Class: {
    alpha: number;
    qHat: number;
    empiricalCoverage: number;
    labels: ["sub_therapeutic", "in_range", "supra_therapeutic"];
  };
};

export type ConformalLabel = "sub_therapeutic" | "in_range" | "supra_therapeutic";

export type ShapRow = { name: string; value: number };

export type TriageBand = "emergency" | "priority" | "soon" | "routine";

export type InferenceResult = {
  pLow: number;
  p0Low: number;
  p1Low: number;
  pHigh: number;
  p0High: number;
  p1High: number;
  pOor: number;
  marginLow: number;
  marginHigh: number;
  conformalSet: ConformalLabel[];
  band: TriageBand;
  windowLabel: string;
  sensitivity: { p: number; p0: number; p1: number; heightened: boolean };
  shapLow: ShapRow[];
  shapHigh: ShapRow[];
  latencyMs: number;
  mlBypassed: boolean;
};
