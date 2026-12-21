// gbdt-v1 model evaluator — dependency-free, exact float64 mirror of the
// Python exporter (src/ml/export_js.py) and LightGBM's own raw prediction.
//
// Model JSON contract (see models/README.md):
//   { format, model_name, task, objective_link, n_features, feature_names,
//     init_score, trees: [ flatNodeArray, ... ], categorical_maps, missing_rules }
//   internal node: { f, t, l, r, nan_dir? }   leaf: { v }
//
// Prediction rule at an internal node:
//   x = featureArray[node.f]
//   if x is null/undefined/NaN -> follow node.nan_dir (default "l")
//   else if x <= node.t        -> go left  (node.l)
//   else                       -> go right (node.r)
// predictRaw = init_score + sum of every tree's leaf value.
// applyLink converts raw score to probability ONLY in the API layer;
// parity tests compare RAW scores.

/** Raw score for one feature vector. Throws on malformed model/node data. */
export function predictRaw(modelJson, featureArray) {
  if (!modelJson || modelJson.format !== "gbdt-v1") {
    throw new Error("not a gbdt-v1 model JSON");
  }
  const x = featureArray;
  if (!Array.isArray(x) || x.length !== modelJson.n_features) {
    throw new Error(`feature array length ${x && x.length} != n_features ${modelJson.n_features}`);
  }
  let raw = modelJson.init_score;
  for (let ti = 0; ti < modelJson.trees.length; ti++) {
    const tree = modelJson.trees[ti];
    let i = 0;
    // Iterative walk; loop bound guards against cyclic/corrupt trees.
    for (let steps = 0; steps <= tree.length; steps++) {
      const node = tree[i];
      if (node === undefined) throw new Error(`tree ${ti}: child index out of range at step ${steps}`);
      if ("v" in node) { raw += node.v; break; }
      let xv = x[node.f];
      if (xv === null || xv === undefined || (typeof xv === "number" && Number.isNaN(xv))) {
        i = node.nan_dir === "r" ? node.r : node.l;
      } else if (typeof xv !== "number") {
        // Non-numeric input where a number was expected: treat as missing,
        // matching the Python side's float()-coercion-to-NaN rule.
        const coerced = Number(xv);
        if (Number.isNaN(coerced)) {
          i = node.nan_dir === "r" ? node.r : node.l;
        } else {
          i = coerced <= node.t ? node.l : node.r;
        }
      } else {
        i = xv <= node.t ? node.l : node.r;
      }
    }
  }
  return raw;
}

/** objective_link -> value. "sigmoid" for binary, "identity" for regression. */
export function applyLink(raw, link) {
  if (link === "sigmoid") return 1 / (1 + Math.exp(-raw));
  if (link === "identity") return raw;
  throw new Error(`unknown objective_link: ${link}`);
}

/** Convenience: model JSON + feature array -> calibrated probability. */
export function predictProbability(modelJson, featureArray) {
  return applyLink(predictRaw(modelJson, featureArray), modelJson.objective_link);
}