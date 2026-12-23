// Contract v2 MOCK implementation — the real docs/js/inference_api.js will export
// these exact names; swapping is the single USE_MOCK flag in docs/js/app.js.
//
// PROVISIONAL WEIGHTS - replaced by model-derived deltas when real inference lands; flag names reconciled 2026-12-22 against out/schema_probe.md
//
// Deterministic mock math only: no Math.random, no I/O, safe to import in Node
// (tools/check_site.mjs exercises these functions directly).

import { FIXTURE_PETS, hashString } from "./data.js";
import { t } from "./i18n.js";
import { scoreUrgency } from "./mock_inference.js";

// Real Pawpularity composition columns (petfinder-pawpularity-score), dataset order,
// reconciled 2026-12-22 against out/schema_probe.md. Values are int64 0/1 per column.
export const PHOTO_FLAGS = Object.freeze([
  "Subject Focus", "Eyes", "Face", "Near", "Action", "Accessory",
  "Group", "Collage", "Human", "Occlusion", "Info", "Blur",
]);

// 0/1 default state per flag before any user override (real schema: all columns exist as 0/1).
export const DEFAULT_FLAG_STATES = Object.freeze({
  "Subject Focus": 0,
  Eyes: 0,
  Face: 0,
  Near: 0,
  Action: 0,
  Accessory: 0,
  Group: 0,
  Collage: 0,
  Human: 0,
  Occlusion: 0,
  Info: 0,
  Blur: 0,
});

// PROVISIONAL signed appeal weight per flag ON-state — placeholder values, not
// model-derived. Positive = having the flag lifts appeal; negative = the flag
// hurts. Flipping a flag from its default moves the score by weight * delta
// (see scoreAppealWithBand). Replaced when real inference lands.
export const FLAG_WEIGHTS = Object.freeze({
  "Subject Focus": 9,
  Eyes: 7,
  Face: 5,
  Near: 3,
  Action: 2,
  Accessory: -1,
  Group: -2,
  Collage: -6,
  Human: -5,
  Occlusion: -5,
  Info: -1,
  Blur: -8,
});

// Only flags whose |weight| clears this threshold earn a dedicated improvement tip.
const TIP_WEIGHT_THRESHOLD = 5;

const FLAG_TIPS = Object.freeze({
  "Subject Focus": "photo.tip.subject_focus",
  Eyes: "photo.tip.eyes",
  Face: "photo.tip.face",
  Near: "photo.tip.near",
  Action: "photo.tip.action",
  Accessory: "photo.tip.accessory",
  Group: "photo.tip.group",
  Collage: "photo.tip.collage",
  Human: "photo.tip.human",
  Occlusion: "photo.tip.occlusion",
  Info: "photo.tip.info",
  Blur: "photo.tip.blur",
});

const FILLER_TIPS = Object.freeze([
  "photo.filler.weekly",
  "photo.filler.expense",
  "photo.filler.name",
]);

const EMPTY_BUNDLE = Object.freeze({ format: "gbdt-v1", version: "photo-lab-mock" });

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

// ---------------------------------------------------------------------------
// reconcile(): deploy-time guard for the placeholder flag list.
// Compare a candidate flag-name list (from out/schema_probe.md pawpularity
// columns) against PHOTO_FLAGS. Strict mode throws with the full mismatch list.
// ---------------------------------------------------------------------------
export function reconcile(candidateFlags, strict = true) {
  const cand = Array.isArray(candidateFlags) ? candidateFlags : [];
  const missing = PHOTO_FLAGS.filter((f) => !cand.includes(f));
  const extra = cand.filter((f) => !PHOTO_FLAGS.includes(f));
  if (!missing.length && !extra.length) return { ok: true, missing: [], extra: [] };
  const msg =
    "PHOTO_FLAGS mismatch vs provided list — reconcile docs/js/photo_lab.js against " +
    "out/schema_probe.md pawpularity columns BEFORE DEPLOY. missing=[" + missing.join(", ") +
    "] extra=[" + extra.join(", ") + "]";
  if (strict) throw new Error(msg);
  return { ok: false, missing, extra };
}

// ---------------------------------------------------------------------------
// scoreAppealWithBand(profile, overrides) -> {score, band:[lo,hi], tips[3]}
// Base = the existing hash formula from mock_inference.scoreAppeal; each flag
// flip moves the score by its fixed weight. Band half-width shrinks as more
// flags are explicitly set (mock of ensemble-std behavior: pinning inputs pins
// the prediction). Deterministic: same inputs -> identical output, always.
// ---------------------------------------------------------------------------
export function scoreAppealWithBand(profile, overrides = {}) {
  const states = { ...DEFAULT_FLAG_STATES };
  let nExplicit = 0;
  for (const [flag, value] of Object.entries(overrides || {})) {
    if (!PHOTO_FLAGS.includes(flag)) continue; // unknown flags ignored, deterministically
    states[flag] = value ? 1 : 0;
    if (states[flag] !== DEFAULT_FLAG_STATES[flag]) nExplicit++;
  }

  let score = baseAppeal(profile);
  for (const flag of PHOTO_FLAGS) {
    const delta = states[flag] - DEFAULT_FLAG_STATES[flag];
    if (delta !== 0) score += FLAG_WEIGHTS[flag] * delta;
  }
  score = Math.round(clamp(score, 0, 100) * 10) / 10;

  // Mock ensemble-std: more explicitly-set flags -> tighter band.
  const half = Math.max(2, 14 - 2 * nExplicit);
  const band = [
    Math.round(clamp(score - half, 0, 100) * 10) / 10,
    Math.round(clamp(score + half, 0, 100) * 10) / 10,
  ];

  return { score, band, tips: pickTips(states).slice(0, 3) };
}

// Mirrors mock_inference.scoreAppeal's listing-quality formula exactly, so an
// empty-override call agrees with the v1 appeal score.
function baseAppeal(profile) {
  const desc = String((profile && profile.description) || "");
  const colors = Array.isArray(profile && profile.colors) ? profile.colors : [];
  const h = hashString(
    [profile && profile.name, profile && profile.breed, String((profile && profile.species) || "").toLowerCase(), colors.join(","), desc.length].join("|")
  );
  let s = 42 + (h % 21);
  if (desc.length >= 120) s += 14;
  else if (desc.length < 60) s -= 10;
  if (colors.length >= 3) s += 6;
  if (profile && profile.photo) s += 5;
  if (String((profile && profile.breed) || "").length > 0) s += 4;
  return clamp(s, 0, 100);
}

function pickTips(states) {
  const tips = [];
  const pushTip = (tip) => {
    if (tips.length < 3 && !tips.includes(tip)) tips.push(tip);
  };
  for (const flag of PHOTO_FLAGS) {
    if (Math.abs(FLAG_WEIGHTS[flag]) < TIP_WEIGHT_THRESHOLD) continue; // threshold on weight
    const bad = FLAG_WEIGHTS[flag] > 0 ? states[flag] === 0 : states[flag] === 1;
    if (bad) pushTip(t(FLAG_TIPS[flag]));
  }
  for (const key of FILLER_TIPS) pushTip(t(key));
  return tips.slice(0, 3);
}

// ---------------------------------------------------------------------------
// patronMatch(bundle, persona) -> [{pet_id, weekly_amount, fit_reason}] ranked best-first.
// persona = {archetype: string, weights: {social, causal, recurring, oneoff}} each 0..1 summing to 1.
// Mock scoring = dot product against fixed per-pet weight vectors below. Deterministic.
// ---------------------------------------------------------------------------
export const PERSONA_DIMENSIONS = Object.freeze(["social", "causal", "recurring", "oneoff"]);

const PET_VECTORS = Object.freeze({
  luna: { social: 0.45, causal: 0.55, recurring: 0.85, oneoff: 0.3 },
  mochi: { social: 0.9, causal: 0.4, recurring: 0.5, oneoff: 0.75 },
  pepper: { social: 0.3, causal: 0.85, recurring: 0.7, oneoff: 0.2 },
  nibbles: { social: 0.5, causal: 0.6, recurring: 0.35, oneoff: 0.65 },
});

const DIM_PHRASE_KEY = Object.freeze({
  social: "patron.phrase.social",
  causal: "patron.phrase.causal",
  recurring: "patron.phrase.recurring",
  oneoff: "patron.phrase.oneoff",
});

export function patronMatch(bundle, persona) {
  validatePersona(persona);
  const rows = FIXTURE_PETS.map((pet, idx) => {
    const vec = PET_VECTORS[pet.id] || { social: 0.5, causal: 0.5, recurring: 0.5, oneoff: 0.5 };
    let dot = 0;
    for (const dim of PERSONA_DIMENSIONS) dot += (persona.weights[dim] || 0) * vec[dim];
    // Pet's strongest dimension drives the fit sentence.
    let topDim = PERSONA_DIMENSIONS[0];
    for (const dim of PERSONA_DIMENSIONS) if (vec[dim] > vec[topDim]) topDim = dim;
    return {
      pet,
      idx,
      dot,
      row: {
        pet_id: pet.id,
        weekly_amount: Math.round(2 + 18 * dot), // RM2..RM20/week — sane micro-sponsorship range
        fit_reason: t("patron.fit", {
            archetype: persona.archetype,
            pet: pet.name,
            phrase: t(DIM_PHRASE_KEY[topDim]),
            pct: Math.round(dot * 100),
          }),
      },
    };
  });
  rows.sort((a, b) => b.dot - a.dot || a.idx - b.idx); // deterministic tie-break by fixture order
  return rows.map((r) => r.row);
}

function validatePersona(persona) {
  if (!persona || typeof persona !== "object" || typeof persona.archetype !== "string" || !persona.archetype) {
    throw new Error("patronMatch: persona must be {archetype: string, weights: {...}}");
  }
  const w = persona.weights;
  if (!w || typeof w !== "object") throw new Error("patronMatch: persona.weights missing");
  let sum = 0;
  for (const dim of PERSONA_DIMENSIONS) {
    const v = w[dim];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) {
      throw new Error(`patronMatch: persona.weights.${dim} must be a number in [0,1]`);
    }
    sum += v;
  }
  if (Math.abs(sum - 1) > 0.02) throw new Error(`patronMatch: persona weights must sum to 1 (got ${sum.toFixed(3)})`);
}

// ---------------------------------------------------------------------------
// triage(profile) -> {intervention, reason_codes}: pure client rules over the
// v1 urgency score and v2 banded appeal. Willing to decline monetization.
// ---------------------------------------------------------------------------
// Cohort-derived cuts, mirrored from models/triage_policy.json (urgency-cohort
// p75/p25 over 12,993 real parity-excluded rows; appeal config-space p75/p25 over
// the 4,096 reachable flag configurations). inference_api.js documents this module's
// constants as a required value-identical mirror — keep both in sync. The live site
// uses inference_api.triage(), which reads the artifact at runtime; these values back
// the USE_MOCK=true legacy path and the parity guard in tools/check_site.mjs.
export const TRIAGE_THRESHOLDS = Object.freeze({
  fundraiseUrgency: 0.659768, // urgency-cohort p75 (severe need overrides everything)
  visibilityAppeal: 38.852937, // appeal config-space p75 ("strong listing" bar)
  visibilityUrgencyMax: 0.327374, // urgency-cohort p25 ("...and calm enough not to need donor money")
  photoHelpAppeal: 34.65871, // appeal config-space p25 (below this, fix the listing first)
});

export function triage(profile) {
  const u = scoreUrgency(EMPTY_BUNDLE, profile);
  const a = scoreAppealWithBand(profile, {});
  const T = TRIAGE_THRESHOLDS;

  if (u.score >= T.fundraiseUrgency) {
    return {
      intervention: "fundraise",
      reason_codes: [
        t("triage.rc.high_urgency", { u: u.score.toFixed(2), thr: T.fundraiseUrgency }),
        ...u.reasons.slice(0, 2),
      ],
    };
  }
  if (a.score >= T.visibilityAppeal && u.score < T.visibilityUrgencyMax) {
    return {
      intervention: "visibility-only",
      reason_codes: [
        t("triage.rc.strong_listing", { a: a.score, thr: T.visibilityAppeal }),
        t("triage.rc.calm_urgency", { u: u.score.toFixed(2), thr: T.visibilityUrgencyMax }),
        t("triage.rc.decline"),
      ],
    };
  }
  if (a.score < T.photoHelpAppeal) {
    return {
      intervention: "photo-help",
      reason_codes: [
        t("triage.rc.weak_listing", { a: a.score, thr: T.photoHelpAppeal }),
        t("triage.rc.fix_first"),
      ],
    };
  }
  return {
    intervention: "fundraise",
    reason_codes: [
      t("triage.rc.moderate", { u: u.score.toFixed(2), a: a.score }),
      t("triage.rc.standard_ask"),
    ],
  };
}

// ---------------------------------------------------------------------------
// quizArchetype(answers) -> persona {archetype, weights}: 5 fixed questions,
// 3 choices each, mapped deterministically to archetype + weight vector.
// answers = array of 5 choice indices (0..2).
// ---------------------------------------------------------------------------
export const QUIZ_QUESTIONS = Object.freeze([
  {
    qKey: "patron.q1",
    choices: [
      { key: "patron.q1c1", dims: { social: 2 } },
      { key: "patron.q1c2", dims: { causal: 2 } },
      { key: "patron.q1c3", dims: { recurring: 2 } },
    ],
  },
  {
    qKey: "patron.q2",
    choices: [
      { key: "patron.q2c1", dims: { oneoff: 2 } },
      { key: "patron.q2c2", dims: { recurring: 2 } },
      { key: "patron.q2c3", dims: { oneoff: 1, causal: 1 } },
    ],
  },
  {
    qKey: "patron.q3",
    choices: [
      { key: "patron.q3c1", dims: { social: 2 } },
      { key: "patron.q3c2", dims: { causal: 2 } },
      { key: "patron.q3c3", dims: { recurring: 1, causal: 1 } },
    ],
  },
  {
    qKey: "patron.q4",
    choices: [
      { key: "patron.q4c1", dims: { recurring: 2 } },
      { key: "patron.q4c2", dims: { causal: 1, recurring: 1 } },
      { key: "patron.q4c3", dims: { oneoff: 2 } },
    ],
  },
  {
    qKey: "patron.q5",
    choices: [
      { key: "patron.q5c1", dims: { social: 2 } },
      { key: "patron.q5c2", dims: { causal: 2 } },
      { key: "patron.q5c3", dims: { recurring: 2 } },
    ],
  },
]);

const ARCHETYPE_KEY = Object.freeze({
  social: "patron.arch.social",
  causal: "patron.arch.causal",
  recurring: "patron.arch.recurring",
  oneoff: "patron.arch.oneoff",
});

export function quizArchetype(answers) {
  if (!Array.isArray(answers) || answers.length !== QUIZ_QUESTIONS.length) {
    throw new Error(`quizArchetype: expected ${QUIZ_QUESTIONS.length} answers, got ${Array.isArray(answers) ? answers.length : typeof answers}`);
  }
  const sums = { social: 0, causal: 0, recurring: 0, oneoff: 0 };
  QUIZ_QUESTIONS.forEach((question, i) => {
    const choice = answers[i];
    if (!Number.isInteger(choice) || choice < 0 || choice > question.choices.length - 1) {
      throw new Error(`quizArchetype: answer ${i} must be an integer 0..${question.choices.length - 1}`);
    }
    const dims = question.choices[choice].dims;
    for (const [dim, v] of Object.entries(dims)) sums[dim] += v;
  });

  // Normalize to weights in [0,1] summing to 1 (2-decimal rounding, drift fixed on the largest dim).
  const total = PERSONA_DIMENSIONS.reduce((s, d) => s + sums[d], 0) || 1;
  const weights = {};
  for (const dim of PERSONA_DIMENSIONS) weights[dim] = Math.round((sums[dim] / total) * 100) / 100;
  let top = PERSONA_DIMENSIONS[0];
  for (const dim of PERSONA_DIMENSIONS) if (weights[dim] > weights[top]) top = dim;
  const drift = Math.round((1 - PERSONA_DIMENSIONS.reduce((s, d) => s + weights[d], 0)) * 100) / 100;
  weights[top] = Math.round((weights[top] + drift) * 100) / 100;

  return { archetype: t(ARCHETYPE_KEY[top]), weights };
}