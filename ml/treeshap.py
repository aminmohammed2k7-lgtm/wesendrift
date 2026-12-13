"""Exact path-dependent TreeSHAP.

Pure NumPy port of the path algorithm used by shap (extend, unwind, recurse).
Attributions are in margin space. For a single tree, phi.sum() + root expectation
equals the leaf prediction. Ensemble callers add the boosting init margin.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class _El:
    feature_index: int
    zero_fraction: float
    one_fraction: float
    pweight: float


def _extend(path: list[_El], unique_depth: int, zero_fraction: float, one_fraction: float, feature_index: int) -> None:
    path[unique_depth] = _El(feature_index, zero_fraction, one_fraction, 1.0 if unique_depth == 0 else 0.0)
    for i in range(unique_depth - 1, -1, -1):
        path[i + 1].pweight += one_fraction * path[i].pweight * (i + 1) / (unique_depth + 1)
        path[i].pweight = zero_fraction * path[i].pweight * (unique_depth - i) / (unique_depth + 1)


def _unwind(path: list[_El], unique_depth: int, path_index: int) -> None:
    one_fraction = path[path_index].one_fraction
    zero_fraction = path[path_index].zero_fraction
    next_one_portion = path[unique_depth].pweight
    for i in range(unique_depth - 1, -1, -1):
        if one_fraction != 0.0:
            tmp = path[i].pweight
            path[i].pweight = next_one_portion * (unique_depth + 1) / ((i + 1) * one_fraction)
            next_one_portion = tmp - path[i].pweight * zero_fraction * (unique_depth - i) / (unique_depth + 1)
        else:
            path[i].pweight = path[i].pweight * (unique_depth + 1) / (zero_fraction * (unique_depth - i))
    for i in range(path_index, unique_depth):
        path[i].feature_index = path[i + 1].feature_index
        path[i].zero_fraction = path[i + 1].zero_fraction
        path[i].one_fraction = path[i + 1].one_fraction


def _unwound_sum(path: list[_El], unique_depth: int, path_index: int) -> float:
    one_fraction = path[path_index].one_fraction
    zero_fraction = path[path_index].zero_fraction
    next_one_portion = path[unique_depth].pweight
    total = 0.0
    for i in range(unique_depth - 1, -1, -1):
        if one_fraction != 0.0:
            tmp = next_one_portion / ((i + 1) * one_fraction)
            total += tmp
            next_one_portion = path[i].pweight - tmp * zero_fraction * (unique_depth - i)
        else:
            total += path[i].pweight / (zero_fraction * (unique_depth - i))
    return total * (unique_depth + 1)


def _expectations(children_right, children_left, values, weights, i=0) -> int:
    if children_right[i] >= 0:
        left = int(children_left[i])
        right = int(children_right[i])
        dl = _expectations(children_right, children_left, values, weights, left)
        dr = _expectations(children_right, children_left, values, weights, right)
        lw = weights[left]
        rw = weights[right]
        values[i] = 0.0 if (lw + rw) == 0 else (lw * values[left] + rw * values[right]) / (lw + rw)
        return max(dl, dr) + 1
    return 0


def tree_from_sklearn(estimator_tree, learning_rate: float) -> dict:
    children_left = np.asarray(estimator_tree.children_left, dtype=np.int64)
    children_right = np.asarray(estimator_tree.children_right, dtype=np.int64)
    values = np.asarray(estimator_tree.value, dtype=float).reshape(estimator_tree.value.shape[0], -1)[:, 0].copy()
    values *= float(learning_rate)
    weights = np.asarray(estimator_tree.weighted_n_node_samples, dtype=float).copy()
    weights[weights == 0] = 1e-6
    _expectations(children_right, children_left, values, weights, 0)
    return {
        "l": children_left,
        "r": children_right,
        "f": np.asarray(estimator_tree.feature, dtype=np.int64),
        "t": np.asarray(estimator_tree.threshold, dtype=float),
        "v": values,
        "w": weights,
    }


def export_tree(tree: dict) -> dict:
    return {
        "l": tree["l"].astype(int).tolist(),
        "r": tree["r"].astype(int).tolist(),
        "f": tree["f"].astype(int).tolist(),
        "t": [float(v) for v in tree["t"]],
        "v": [float(v) for v in tree["v"]],
        "w": [float(v) for v in tree["w"]],
    }


def _recurse(tree, x, phi, node, depth, parent, pzf, pof, pfi) -> None:
    path = [_El(el.feature_index, el.zero_fraction, el.one_fraction, el.pweight) for el in parent[:depth]]
    path.append(_El(-1, 0.0, 0.0, 0.0))
    _extend(path, depth, pzf, pof, pfi)
    if int(tree["r"][node]) < 0:
        for i in range(1, depth + 1):
            w = _unwound_sum(path, depth, i)
            el = path[i]
            if el.feature_index >= 0:
                phi[el.feature_index] += w * (el.one_fraction - el.zero_fraction) * float(tree["v"][node])
        return
    split = int(tree["f"][node])
    left = int(tree["l"][node])
    right = int(tree["r"][node])
    hot = left if float(x[split]) <= float(tree["t"][node]) else right
    cold = right if hot == left else left
    weight = float(tree["w"][node])
    hot_zero = float(tree["w"][hot]) / weight
    cold_zero = float(tree["w"][cold]) / weight
    incoming_zero = 1.0
    incoming_one = 1.0
    path_index = 0
    while path_index <= depth and path[path_index].feature_index != split:
        path_index += 1
    if path_index != depth + 1:
        incoming_zero = path[path_index].zero_fraction
        incoming_one = path[path_index].one_fraction
        _unwind(path, depth, path_index)
        depth -= 1
    _recurse(tree, x, phi, hot, depth + 1, path, hot_zero * incoming_zero, incoming_one, split)
    _recurse(tree, x, phi, cold, depth + 1, path, cold_zero * incoming_zero, 0.0, split)


def shap_one_tree(tree: dict, x: np.ndarray) -> tuple[np.ndarray, float]:
    phi = np.zeros(len(x), dtype=float)
    _recurse(tree, np.asarray(x, dtype=float), phi, 0, 0, [], 1.0, 1.0, -1)
    return phi, float(tree["v"][0])


def leaf_value(tree: dict, x: np.ndarray) -> float:
    node = 0
    x = np.asarray(x, dtype=float)
    while int(tree["l"][node]) >= 0:
        feat = int(tree["f"][node])
        node = int(tree["l"][node] if x[feat] <= float(tree["t"][node]) else tree["r"][node])
    return float(tree["v"][node])


def ensemble_shap(trees: list[dict], x: np.ndarray, init_margin: float) -> tuple[np.ndarray, float, float]:
    phi = np.zeros(len(x), dtype=float)
    base = float(init_margin)
    for tree in trees:
        part, root = shap_one_tree(tree, x)
        phi += part
        base += root
    return phi, base, float(phi.sum() + base)


def ensemble_predict(trees: list[dict], x: np.ndarray, init_margin: float) -> float:
    total = float(init_margin)
    for tree in trees:
        total += leaf_value(tree, x)
    return total
