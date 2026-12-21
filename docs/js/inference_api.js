// Thin API layer over model.js + features.js: the ONLY place where the
// sigmoid link is applied. Parity tests bypass this and compare RAW scores.

import { buildFeatureArray } from "./features.js";
import { predictRaw, applyLink, predictProbability } from "./model.js";

export { predictRaw, applyLink };

/**
 * Score a raw profile object with a gbdt-v1 model JSON.
 * @param {Object} profile raw fields keyed by source column name
 * @param {Object} modelJson parsed models/<name>.json
 * @returns {{raw: number, probability: number}}
 */
export function scoreProfile(profile, modelJson) {
  const features = buildFeatureArray(profile, modelJson);
  const raw = predictRaw(modelJson, features);
  return { raw, probability: applyLink(raw, modelJson.objective_link) };
}

export { buildFeatureArray, predictProbability };