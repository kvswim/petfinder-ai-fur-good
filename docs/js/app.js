// App-level config + re-export of the FROZEN UI-facing inference APIs.
// Flip USE_MOCK to false once docs/js/inference_api.js (real workstream) exports
// BOTH contract versions — that is the ONLY edit needed.
//
// v1 (frozen, mock_inference.js / inference_api.js):
//   loadBundle, scoreUrgency, scoreAppeal, recommendTiers
// v2 (Contract v2 additions, photo_lab.js / inference_api.js):
//   scoreAppealWithBand(profile, overrides), patronMatch(bundle, persona),
//   triage(profile), quizArchetype(answers)

export const USE_MOCK = true; // <- single config flag for BOTH contract versions

const impl = USE_MOCK
  ? await import("./mock_inference.js")
  : await import("./inference_api.js");

const lab = USE_MOCK
  ? await import("./photo_lab.js")
  : await import("./inference_api.js");

// v1
export const loadBundle = impl.loadBundle;
export const scoreUrgency = impl.scoreUrgency;
export const scoreAppeal = impl.scoreAppeal;
export const recommendTiers = impl.recommendTiers;

// v2 — signatures must match exactly:
export const scoreAppealWithBand = lab.scoreAppealWithBand;
export const patronMatch = lab.patronMatch;
export const triage = lab.triage;
export const quizArchetype = lab.quizArchetype;

// Same-origin manifest fetch for provenance badges / humility panel.
// Falls back to the embedded mock copy when there is no HTTP origin (file://)
// or the fetch fails, so rendering never throws.
export async function loadManifest(fallback) {
  try {
    if (typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
      const res = await fetch(new URL("models/mock_manifest.json", document.baseURI));
      if (res.ok) return await res.json();
    }
  } catch {
    /* offline or file:// — use fallback */
  }
  return fallback;
}

// Embedded fallback manifest used when the fetch path is unavailable.
export const FALLBACK_MANIFEST = Object.freeze({
  format: "gbdt-v1",
  version: "mock-0.2.0-embedded",
  models: {
    urgency: {
      file: "mock_urgency.gbdt-v1.json",
      target: "urgency_score",
      pedigree: {
        dataset: "petfinder-adoption-prediction (MOCK PLACEHOLDER)",
        rows: 14993,
        cv_scheme: "StratifiedGroupKFold(5) by RescuerID (MOCK)",
        primary_metric: "ROC AUC",
        value: 0.78,
        trust_tier: "mock-placeholder",
      },
    },
    appeal: {
      file: "mock_appeal.gbdt-v1.json",
      target: "appeal_score",
      pedigree: {
        dataset: "petfinder-pawpularity-score (MOCK PLACEHOLDER)",
        rows: 9912,
        cv_scheme: "5-fold random CV (MOCK)",
        primary_metric: "Spearman rho",
        value: 0.34,
        trust_tier: "mock-placeholder",
      },
    },
    donor_response: {
      file: null,
      target: "p_donate",
      pedigree: {
        dataset: "src/ml/synthetic_donors.py seeded generator (MOCK PLACEHOLDER)",
        rows: 0,
        cv_scheme: "shifted holdout regime B (MOCK)",
        primary_metric: "log loss",
        value: null,
        trust_tier: "synthetic-untrained",
      },
    },
  },
  blind_spots: [
    "MOCK: underperforms on 'other'-species listings — few training rows, wider prediction bands.",
    "MOCK: senior-pet miss rate is higher than the global average; treat scores above 8 years with caution.",
    "MOCK: appeal model is uncalibrated for group photos — single-subject listings only.",
  ],
});