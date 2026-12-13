import type { PackedTree } from "./types.ts";

type El = { featureIndex: number; zeroFraction: number; oneFraction: number; pweight: number };

function extend(path: El[], uniqueDepth: number, zeroFraction: number, oneFraction: number, featureIndex: number) {
  path[uniqueDepth] = {
    featureIndex,
    zeroFraction,
    oneFraction,
    pweight: uniqueDepth === 0 ? 1 : 0,
  };
  for (let i = uniqueDepth - 1; i >= 0; i -= 1) {
    path[i + 1].pweight += (oneFraction * path[i].pweight * (i + 1)) / (uniqueDepth + 1);
    path[i].pweight = (zeroFraction * path[i].pweight * (uniqueDepth - i)) / (uniqueDepth + 1);
  }
}

function unwind(path: El[], uniqueDepth: number, pathIndex: number) {
  const oneFraction = path[pathIndex].oneFraction;
  const zeroFraction = path[pathIndex].zeroFraction;
  let nextOne = path[uniqueDepth].pweight;
  for (let i = uniqueDepth - 1; i >= 0; i -= 1) {
    if (oneFraction !== 0) {
      const tmp = path[i].pweight;
      path[i].pweight = (nextOne * (uniqueDepth + 1)) / ((i + 1) * oneFraction);
      nextOne = tmp - (path[i].pweight * zeroFraction * (uniqueDepth - i)) / (uniqueDepth + 1);
    } else {
      path[i].pweight = (path[i].pweight * (uniqueDepth + 1)) / (zeroFraction * (uniqueDepth - i));
    }
  }
  for (let i = pathIndex; i < uniqueDepth; i += 1) {
    path[i].featureIndex = path[i + 1].featureIndex;
    path[i].zeroFraction = path[i + 1].zeroFraction;
    path[i].oneFraction = path[i + 1].oneFraction;
  }
}

function unwoundSum(path: El[], uniqueDepth: number, pathIndex: number): number {
  const oneFraction = path[pathIndex].oneFraction;
  const zeroFraction = path[pathIndex].zeroFraction;
  let nextOne = path[uniqueDepth].pweight;
  let total = 0;
  for (let i = uniqueDepth - 1; i >= 0; i -= 1) {
    if (oneFraction !== 0) {
      const tmp = nextOne / ((i + 1) * oneFraction);
      total += tmp;
      nextOne = path[i].pweight - tmp * zeroFraction * (uniqueDepth - i);
    } else {
      total += path[i].pweight / (zeroFraction * (uniqueDepth - i));
    }
  }
  return total * (uniqueDepth + 1);
}

function recurse(
  tree: PackedTree,
  x: number[],
  phi: number[],
  node: number,
  depth: number,
  parent: El[],
  parentZero: number,
  parentOne: number,
  parentFeature: number,
) {
  const path = parent.slice(0, depth).map((el) => ({ ...el }));
  path.push({ featureIndex: -1, zeroFraction: 0, oneFraction: 0, pweight: 0 });
  extend(path, depth, parentZero, parentOne, parentFeature);
  if (tree.r[node] < 0) {
    for (let i = 1; i <= depth; i += 1) {
      const weight = unwoundSum(path, depth, i);
      const el = path[i];
      if (el.featureIndex >= 0) {
        phi[el.featureIndex] += weight * (el.oneFraction - el.zeroFraction) * tree.v[node];
      }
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
  let pathIndex = 0;
  let nextDepth = depth;
  while (pathIndex <= depth && path[pathIndex].featureIndex !== split) pathIndex += 1;
  if (pathIndex !== depth + 1) {
    incomingZero = path[pathIndex].zeroFraction;
    incomingOne = path[pathIndex].oneFraction;
    unwind(path, depth, pathIndex);
    nextDepth -= 1;
  }
  recurse(tree, x, phi, hot, nextDepth + 1, path, hotZero * incomingZero, incomingOne, split);
  recurse(tree, x, phi, cold, nextDepth + 1, path, coldZero * incomingZero, 0, split);
}

export function shapOneTree(tree: PackedTree, x: number[]): { phi: number[]; base: number } {
  const phi = new Array(x.length).fill(0);
  recurse(tree, x, phi, 0, 0, [], 1, 1, -1);
  return { phi, base: tree.v[0] };
}

export function ensembleShap(trees: PackedTree[], x: number[], initMargin: number): { phi: number[]; base: number; margin: number } {
  const phi = new Array(x.length).fill(0);
  let base = initMargin;
  for (const tree of trees) {
    const part = shapOneTree(tree, x);
    for (let i = 0; i < phi.length; i += 1) phi[i] += part.phi[i];
    base += part.base;
  }
  const margin = base + phi.reduce((sum, value) => sum + value, 0);
  return { phi, base, margin };
}
