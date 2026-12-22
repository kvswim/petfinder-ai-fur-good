// Feature construction mirroring src/ml/features.py EXACTLY.
//
// Encoding rules (frozen):
//   numeric column     -> Number(value); null/undefined/""/non-finite/NaN -> NaN
//   categorical column -> map[String(value)]; hit -> code (number); miss -> NaN
// Absent source fields produce NaN for that feature (never an error).
//
// The maps ship INSIDE the model JSON (categorical_maps + feature order via
// feature_names), so buildFeatureArray(profile, modelJson) is self-contained.
// A standalone feature-spec JSON (out/m1_feature_spec.json shape) is also
// accepted for pre-embedding use.

function toFloat(value) {
  if (value === null || value === undefined) return NaN;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const f = Number(String(value).trim() === "" ? NaN : value);
  return Number.isFinite(f) ? f : NaN;
}

function encodeCategorical(value, map) {
  if (value === null || value === undefined) return NaN;
  if (typeof value === "number" && Number.isNaN(value)) return NaN;
  const code = map[String(value)];
  return code === undefined ? NaN : code;
}

// Normalize either a model JSON ({feature_names, categorical_maps,
// impute_values}) or a feature spec ({features: [{name, kind, source_column,
// map, impute}]}) into a list of {name, kind, source, map, impute}.
export function normalizeSpec(specOrModel) {
  if (specOrModel.features) {
    return specOrModel.features.map((f) => ({
      name: f.name,
      kind: f.kind,
      source: f.source_column,
      map: f.map || null,
      impute: f.impute !== undefined ? f.impute : null,
    }));
  }
  const maps = specOrModel.categorical_maps || {};
  const imputes = specOrModel.impute_values || {};
  return specOrModel.feature_names.map((name) => {
    const map = maps[name];
    return {
      name,
      kind: map ? "categorical" : "numeric",
      source: name,
      map: map || null,
      impute: imputes[name] !== undefined ? imputes[name] : null,
    };
  });
}

/**
 * Build the feature array for one raw profile object.
 * @param {Object} profile raw fields keyed by source column name
 * @param {Object} specOrModel model JSON or feature spec JSON
 * @returns {number[]} float64 array aligned with the model's feature order
 */
export function buildFeatureArray(profile, specOrModel) {
  const feats = normalizeSpec(specOrModel);
  const out = new Array(feats.length);
  for (let j = 0; j < feats.length; j++) {
    const f = feats[j];
    const v = profile ? profile[f.source] : undefined;
    if (f.kind === "numeric") {
      let x = toFloat(v);
      // Frozen missingness policy: numeric NaN is replaced by the training
      // median before it can reach a tree (mirrors src/ml/features.py).
      if (Number.isNaN(x) && f.impute !== null && f.impute !== undefined) x = f.impute;
      out[j] = x;
    } else {
      out[j] = encodeCategorical(v, f.map);
    }
  }
  return out;
}

/** Same as buildFeatureArray but returns {name: value} pairs (debugging). */
export function buildFeatureObject(profile, specOrModel) {
  const feats = normalizeSpec(specOrModel);
  const arr = buildFeatureArray(profile, specOrModel);
  const obj = {};
  feats.forEach((f, j) => { obj[f.name] = arr[j]; });
  return obj;
}