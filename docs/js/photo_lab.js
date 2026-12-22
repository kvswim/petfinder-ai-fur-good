// Contract v2 MOCK implementation — the real docs/js/inference_api.js will export
// these exact names; swapping is the single USE_MOCK flag in docs/js/app.js.
//
// PROVISIONAL WEIGHTS - replaced by model-derived deltas when real inference lands; flag names reconciled 2026-12-22 against out/schema_probe.md
//
// Deterministic mock math only: no Math.random, no I/O, safe to import in Node
// (tools/check_site.mjs exercises these functions directly).

import { FIXTURE_PETS, hashString } from "./data.js";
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
  "Subject Focus": "Recapture with the pet's eyes tack-sharp — subject focus is the heaviest positive signal in the flag table.",
  Eyes: "Get eye contact: photos where the animal looks into the lens rate markedly higher.",
  Face: "Show the full face unobstructed; partial-face shots underperform consistently.",
  Near: "Move the camera closer — near-frame shots put the pet, not the background, front and center.",
  Action: "Add one candid action moment (play, stride); static posed frames read flat.",
  Accessory: "Keep accessories minimal — a distracting collar or prop pulls attention off the face.",
  Group: "Feature a single subject; group shots split donor attention and score lower.",
  Collage: "Use single photos, not collages — multi-panel images read as filler and score worse.",
  Human: "Keep hands and people out of frame where possible; they distract from the pet.",
  Occlusion: "Remove obstructions (bars, blankets, shadows) covering the pet's body or face.",
  Info: "Strip overlaid text and watermarks — clean frames photograph better for appeal.",
  Blur: "Replace any blurry frame — motion blur is the single heaviest penalty in the flag table.",
});

const FILLER_TIPS = Object.freeze([
  "Add a mid-day photo update each week to refresh the campaign.",
  "Name the exact expense the funds cover (for example 'Luna's dental surgery').",
  "Lead with the pet's name in the first sentence of the story.",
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
  const pushTip = (t) => {
    if (tips.length < 3 && !tips.includes(t)) tips.push(t);
  };
  for (const flag of PHOTO_FLAGS) {
    if (Math.abs(FLAG_WEIGHTS[flag]) < TIP_WEIGHT_THRESHOLD) continue; // threshold on weight
    const bad = FLAG_WEIGHTS[flag] > 0 ? states[flag] === 0 : states[flag] === 1;
    if (bad) pushTip(FLAG_TIPS[flag]);
  }
  for (const t of FILLER_TIPS) pushTip(t);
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

const DIM_PHRASE = Object.freeze({
  social: "highly shareable, feel-good profile",
  causal: "transparent care-cost story with clear outcomes",
  recurring: "steady companion suited to weekly micro-sponsorship",
  oneoff: "charisma that converts impulse giving",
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
        weekly_amount: Math.round(2 + 18 * dot), // $2..$20/week — sane micro-sponsorship range
        fit_reason:
          "You lean " + persona.archetype + "; " + pet.name + ": " + DIM_PHRASE[topDim] +
          " (match " + Math.round(dot * 100) + "%).",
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
export const TRIAGE_THRESHOLDS = Object.freeze({
  fundraiseUrgency: 0.6, // severe need overrides everything
  visibilityAppeal: 65, // "strong listing" bar (reachable by any rich-listing profile)
  visibilityUrgencyMax: 0.4, // "...and calm enough not to need donor money"
  photoHelpAppeal: 55, // below this, fix the listing before asking for money
});

export function triage(profile) {
  const u = scoreUrgency(EMPTY_BUNDLE, profile);
  const a = scoreAppealWithBand(profile, {});
  const T = TRIAGE_THRESHOLDS;

  if (u.score >= T.fundraiseUrgency) {
    return {
      intervention: "fundraise",
      reason_codes: [
        `high urgency ${u.score.toFixed(2)} >= ${T.fundraiseUrgency} threshold`,
        ...u.reasons.slice(0, 2),
      ],
    };
  }
  if (a.score >= T.visibilityAppeal && u.score < T.visibilityUrgencyMax) {
    return {
      intervention: "visibility-only",
      reason_codes: [
        `strong listing (appeal ${a.score} >= ${T.visibilityAppeal})`,
        `calm urgency (${u.score.toFixed(2)} < ${T.visibilityUrgencyMax})`,
        "do not spend donor money here — this campaign already converts; a visibility boost costs RM0",
      ],
    };
  }
  if (a.score < T.photoHelpAppeal) {
    return {
      intervention: "photo-help",
      reason_codes: [
        `weak listing (appeal ${a.score} < ${T.photoHelpAppeal})`,
        "fix photos and story first — asking for donor money now would waste attention",
      ],
    };
  }
  return {
    intervention: "fundraise",
    reason_codes: [
      `moderate urgency ${u.score.toFixed(2)} with adequate listing (appeal ${a.score})`,
      "standard ask is appropriate",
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
    q: "How do you usually find causes to support?",
    choices: [
      { label: "Friends and social feeds share them with me", dims: { social: 2 } },
      { label: "I research the cause and its impact myself", dims: { causal: 2 } },
      { label: "A few organizations I follow year after year", dims: { recurring: 2 } },
    ],
  },
  {
    q: "Your ideal giving rhythm is...",
    choices: [
      { label: "One-off gifts when something moves me", dims: { oneoff: 2 } },
      { label: "Small weekly amounts", dims: { recurring: 2 } },
      { label: "Bigger occasional donations", dims: { oneoff: 1, causal: 1 } },
    ],
  },
  {
    q: "What makes you pledge?",
    choices: [
      { label: "A heart-melting photo I want to share", dims: { social: 2 } },
      { label: "A concrete expense with a clear outcome", dims: { causal: 2 } },
      { label: "Trust in an organization I already know", dims: { recurring: 1, causal: 1 } },
    ],
  },
  {
    q: "How do you feel about subscriptions?",
    choices: [
      { label: "Love them — set and forget", dims: { recurring: 2 } },
      { label: "Fine for causes I care deeply about", dims: { causal: 1, recurring: 1 } },
      { label: "I prefer manual control each time", dims: { oneoff: 2 } },
    ],
  },
  {
    q: "After donating, you usually...",
    choices: [
      { label: "Share the campaign with friends", dims: { social: 2 } },
      { label: "Watch the impact report closely", dims: { causal: 2 } },
      { label: "Come back next month anyway", dims: { recurring: 2 } },
    ],
  },
]);

const ARCHETYPE_LABELS = Object.freeze({
  social: "Social Sharer",
  causal: "Cause Driver",
  recurring: "Steady Patron",
  oneoff: "Occasional Booster",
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

  return { archetype: ARCHETYPE_LABELS[top], weights };
}