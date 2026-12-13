import type { PackedTree } from "./types.ts";

export function sigmoid(value: number): number {
  const clipped = Math.max(-30, Math.min(30, value));
  return 1 / (1 + Math.exp(-clipped));
}

export function leafValue(tree: PackedTree, x: number[]): number {
  let node = 0;
  while (tree.l[node] >= 0) {
    const feature = tree.f[node];
    node = x[feature] <= tree.t[node] ? tree.l[node] : tree.r[node];
  }
  return tree.v[node];
}

export function ensembleMargin(trees: PackedTree[], x: number[], initMargin: number): number {
  let total = initMargin;
  for (const tree of trees) total += leafValue(tree, x);
  return total;
}
