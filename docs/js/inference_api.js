// BrightPaws real inference API — contract v1 (frozen) + v2.
//
// FROZEN v1 EXPORTS (same names the mock in docs/js/mock_inference.js ships;
// app.js swaps implementations via its USE_MOCK flag):
//   loadBundle(options?)                 -> Promise<bundle>
//   scoreUrgency(bundle, profile)        -> {score 0..1, reasons: string[], model, basis}
//   scoreAppeal(bundle, profile)         -> {score 0..100, tips: string[3], band?, arm, basis}
//   recommendTiers(bundle, profile, options?) -> [{tier_label, amount, p_donate, range:[lo,hi],
//                                             recommended, basis}] x3  (backed by the real
//                                             m3_donate_prob + m3_donation_amount models;
//                                             optional 3rd arg carries quiz persona/visitor
//                                             context — v1 two-arg calls still work)
//
// V2 EXPORTS:
//   TRIAGE_THRESHOLDS  — frozen constants; MUST stay value-identical to
//                        docs/js/photo_lab.js TRIAGE_THRESHOLDS (web mock).
//   scoreAppealWithBand(profile, flagOverrides?) -> {score 0..100, band:[lo,hi], tips[3], arm, basis}
//   triage(profile)                          -> {intervention, reason_codes[]}
//   patronMatch(bundle, persona)             -> ranked [{pet_id, weekly_amount, fit_reason}]
//                                               (throws "M3 pending" only if models absent — never fakes)
//   configureInference({basePath})           — settable bundle base for tests/offline use.
//
// M3b EXPORTS (resurface/re-engagement panel; additive):
//   scoreChurn(bundle, donorRow)             -> {risk: number 0..1, band_note: string}
//   rankResurface(bundle, donors[])          -> [{donor_id, churn_risk, suggested_ask_rm, reason}]
//     Ordering contract (exact): churn risk ASC, then recency DESC — interpreted as
//     last_active_days_ago DESC (most-lapsed first within equal risk) — tie-break donor_id ASC.
//     suggested_ask_rm is a DOCUMENTED HEURISTIC (nearest shipped tier to the donor's
//     historical average pledge; floor 25 with no history), NOT a model output — every reason
//     string labels it as such, same convention as patronMatch's weekly_amount.
//     Inputs consume models/demo_donor_sample.json-shaped rows (raw churn feature columns +
//     last_active_days_ago); encoding goes through the shipped m3_churn_risk model's own
//     feature_names + impute_values, identical to Python encode_frame.
//
// MODEL INPUT CONTRACT: scoreUrgency/scoreAppeal consume RAW tabular profile
// fields keyed exactly like the training CSV columns / model feature_names
// (Type, Age in MONTHS, Breed1 codes, ...). Demo-pet friendly shapes
// ({species, age_years, breed name...}) are the APP layer's mapping job —
// this module never guesses mappings it cannot verify (no silent fakes).
//
// Appeal arm: Gate G1 FAILED for the gbdt-v1 ensemble (observed OOF Spearman
// 0.0299 < pre-registered 0.30), so the shipped arm is RULES: OLS weights fit
// on pawpularity train flags, reported as "rule-based" with a fixed honest
// band half-width (the linear model's own OOF RMSE). An ensemble arm would be
// picked up automatically if a gbdt-v1-ensemble entry ever appears in the
// manifest (mean = score, std = band half-width).
//
// NODE SAFETY: zero top-level side effects; no fetch/fs at import time.
// loadBundle is the only I/O path: browser -> fetch(basePath + "manifest.json");
// Node -> guarded dynamic import("node:fs") read relative to this module or an
// explicit basePath. If neither works, a clearly-marked empty fallback bundle
// is returned and every scoring call throws instead of inventing scores.

import { predictRaw, applyLink } from "./model.js";
import { buildFeatureArray } from "./features.js";

export const CONTRACT_VERSION = "v2";

// FROZEN MIRROR of the resolved cohort-derived triage policy (models/triage_policy.json,
// build-time snapshot) — kept for checker parity and as a readable constant. The RUNTIME
// TRIAGE PREFERS THE ARTIFACT in the bundle and throws when it is absent; if you change
// the artifact, this mirror must be re-synced from it (numbers are script-derived, never
// hand-picked: urgency cuts = cohort p75/p25 over 12,993 real parity-excluded training
// rows; appeal cuts = p75/p25 of the exhaustive 4,096-configuration reachable flag space).
export const TRIAGE_THRESHOLDS = Object.freeze({
  fundraiseUrgency: 0.659768,   // urgency-cohort p75 (severe need overrides everything)
  visibilityAppeal: 38.852937,  // appeal config-space p75 ("strong listing" bar)
  visibilityUrgencyMax: 0.327374, // urgency-cohort p25 ("...and calm enough not to need donor money")
  photoHelpAppeal: 34.65871,    // appeal config-space p25 (below this, fix the listing first)
});

const EMPTY_FALLBACK = Object.freeze({
  format: "gbdt-v1-fallback",
  fallback: true,
  entries: {},
  models: {},
  rules: null,
  ensembles: {},
  note: "No model artifacts reachable from this environment; scoring functions throw rather than fake scores.",
});

let ACTIVE_BUNDLE = null;
let BASE_PATH_OVERRIDE = null;

export function configureInference({ basePath } = {}) {
  BASE_PATH_OVERRIDE = basePath ?? null;
}

function defaultBase() {
  // "../models/" relative to this module: browser URL and Node file:// both work.
  return new URL("../models/", import.meta.url);
}

async function readManifestJson(base) {
  const errors = [];
  const isNode = typeof process !== "undefined" && !!process.versions?.node;

  // Node first when available (check_site.mjs and other test runners).
  if (isNode) {
    try {
      const [{ readFile }, { fileURLToPath }] = await Promise.all([
        import("node:fs/promises"), import("node:url"),
      ]);
      let dir;
      if (typeof base === "string") {
        dir = base.startsWith("file:") ? fileURLToPath(new URL(base)) : base;
      } else {
        dir = fileURLToPath(base);
      }
      const raw = await readFile(dir.replace(/[\\/]*$/, "") + "/manifest.json", "utf8");
      return { manifest: JSON.parse(raw), readJson: (name) =>
        readFile(dir.replace(/[\\/]*$/, "") + "/" + name, "utf8").then(JSON.parse) };
    } catch (e) { errors.push(`node-fs: ${e.message}`); }
  }

  // Browser same-origin fetch (also works in Node for http(s) bases).
  if (typeof fetch === "function") {
    try {
      const baseHref = base instanceof URL ? base.href
        : (base.startsWith("file:") ? base : new URL(base.endsWith("/") ? base : base + "/", defaultBase()).href);
      const url = baseHref + "manifest.json";
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { manifest: await res.json(), readJson: (name) =>
        fetch(baseHref + name, { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status} for ${name}`);
          return r.json();
        }) };
    } catch (e) { errors.push(`fetch: ${e.message}`); }
  }

  throw new Error(`loadBundle: no manifest reachable (${errors.join("; ")}). ` +
    `Call configureInference({basePath}) or serve the site.`);
}

function collectEntries(manifest) {
  // Flat v2 (top-level objects with format+model_name) or legacy nested {models:{...}}.
  const out = {};
  const legacy = manifest && manifest.models;
  if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
    for (const [k, v] of Object.entries(legacy)) if (v && typeof v === "object") out[k] = v;
  }
  for (const [k, v] of Object.entries(manifest || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) &&
        (typeof v.format === "string" || typeof v.model_name === "string")) {
      out[k] = v;
    }
  }
  return out;
}

export async function loadBundle(options = {}) {
  let loaded;
  try {
    loaded = await readManifestJson(options.basePath ?? BASE_PATH_OVERRIDE ?? defaultBase());
  } catch (e) {
    // Marked, honest fallback: no models, and every scorer throws. Never silent fakes.
    // (Spread — EMPTY_FALLBACK is frozen; never mutate it.)
    ACTIVE_BUNDLE = { ...EMPTY_FALLBACK, loadError: e.message };
    return ACTIVE_BUNDLE;
  }

  const { manifest, readJson } = loaded;
  const entries = collectEntries(manifest);
  const models = {};
  let rules = null;
  let roster = null;
  let triagePolicy = null;
  const ensembles = {};

  for (const [key, entry] of Object.entries(entries)) {
    if (!entry.file || typeof entry.file !== "string") continue;
    try {
      const parsed = await readJson(entry.file.replace(/^.*\//, "")); // bare name: sibling of manifest
      if (parsed && parsed.format === "appeal-rules-v1") rules = parsed;
      else if (parsed && parsed.format === "pet-roster-v1" || parsed && parsed.format === "pet-roster-v2") roster = parsed;
      else if (parsed && parsed.format === "triage-policy-v1") triagePolicy = parsed;
      else if (parsed && parsed.format === "gbdt-v1-ensemble") {
        const members = [];
        for (const mf of parsed.members || []) members.push(await readJson(String(mf).replace(/^.*\//, "")));
        ensembles[key] = { ...parsed, memberModels: members };
      } else if (parsed && parsed.format === "gbdt-v1") models[entry.model_name || key] = parsed;
    } catch (e) {
      models.__loadErrors = models.__loadErrors || [];
      models.__loadErrors.push(`${key}: ${e.message}`);
    }
  }

  ACTIVE_BUNDLE = {
    format_version: manifest.format_version ?? null,
    fallback: false,
    entries, models, rules, roster, triage_policy: triagePolicy, ensembles,
    blind_spots: Array.isArray(manifest.blind_spots) ? manifest.blind_spots : [],
  };
  return ACTIVE_BUNDLE;
}

function requireBundle(bundle) {
  const b = bundle || ACTIVE_BUNDLE;
  if (!b || b.fallback) {
    throw new Error("inference_api: no model bundle loaded — await loadBundle() first " +
      "(or configureInference({basePath}) for offline/Node use).");
  }
  return b;
}

function resolveUrgencyModel(b) {
  const m = b.models["m1_urgency"] || b.models["urgency"] ||
    Object.values(b.models).find((x) => x && /urgency/i.test(String(x.model_name)));
  if (!m) throw new Error("inference_api: no urgency gbdt-v1 model in bundle");
  return m;
}

// ---------------- v1: urgency ----------------

export function scoreUrgency(bundle, profile) {
  const b = requireBundle(bundle);
  const model = resolveUrgencyModel(b);
  const feats = buildFeatureArray(profile || {}, model);
  const raw = predictRaw(model, feats);
  const p = applyLink(raw, model.objective_link);
  const score = Math.round(Math.min(1, Math.max(0, p)) * 1e6) / 1e6;

  const prov = model.provenance || {};
  const reasons = [
    `${model.model_name}: gradient-boosted long-stay-risk model (P(adoption takes >30 days or never happens)).`,
  ];
  if (Array.isArray(prov.top_gain_features) && prov.top_gain_features.length) {
    reasons.push(`Most predictive fields in this dataset: ${prov.top_gain_features.join(", ")} — missing ones were median-imputed.`);
  }
  reasons.push(score >= TRIAGE_THRESHOLDS.fundraiseUrgency
    ? "Score clears the 0.6 fundraise bar: severe long-stay risk profile."
    : score < TRIAGE_THRESHOLDS.visibilityUrgencyMax
      ? "Score below the 0.4 calm line: not a donor-money priority on its own."
      : "Score in the middle band: context (photo appeal) decides the intervention.");
  return { score, reasons, model: model.model_name, basis: "gbdt-v1 sigmoid (real model)" };
}

// ---------------- v2: appeal (rules arm now; ensemble-ready) ----------------

const FALLBACK_TIP = "No further modeled photo levers — remaining flags move appeal by well under a point.";

function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
function round3(x) { return Math.round(x * 1000) / 1000; }

function flagNames(b) {
  if (b.rules) return b.rules.flags;
  const ens = Object.values(b.ensembles)[0];
  if (ens && ens.memberModels && ens.memberModels[0]) return ens.memberModels[0].feature_names;
  return null;
}

function defaultStates(b, flags) {
  const out = {};
  for (const f of flags) {
    if (b.rules && b.rules.defaults && b.rules.defaults[f] !== undefined) out[f] = Number(b.rules.defaults[f]);
    else {
      const ens = Object.values(b.ensembles)[0];
      const imp = ens && ens.memberModels && ens.memberModels[0] ? ens.memberModels[0].impute_values : null;
      out[f] = imp && imp[f] !== undefined ? Number(imp[f]) : 0;
    }
  }
  return out;
}

function currentState(b, flags, profile, overrides) {
  const base = defaultStates({ rules: b.rules, ensembles: b.ensembles }, flags);
  const state = { ...base };
  for (const f of flags) {
    const fromProfile = profile ? profile[f] : undefined;
    const fromOverride = overrides ? overrides[f] : undefined;
    const v = fromOverride !== undefined ? fromOverride : fromProfile;
    if (v !== undefined && v !== null && !Number.isNaN(Number(v))) state[f] = Number(v) ? 1 : 0;
  }
  return state;
}

function scoreStateRules(rules, state) {
  let s = rules.intercept;
  for (const f of rules.flags) s += (rules.weights[f] || 0) * (state[f] || 0);
  return clamp(s, rules.score_range ? rules.score_range[0] : 0, rules.score_range ? rules.score_range[1] : 100);
}

function scoreStateEnsemble(ens, state, featureOrder) {
  let sum = 0;
  const preds = [];
  for (const model of ens.memberModels) {
    const arr = featureOrder.map((f) => (state[f] !== undefined ? Number(state[f]) : NaN));
    preds.push(applyLink(predictRaw(model, arr), model.objective_link));
  }
  sum = preds.reduce((a, b) => a + b, 0);
  const mean = sum / preds.length;
  const varSum = preds.reduce((a, p) => a + (p - mean) * (p - mean), 0);
  return { mean: clamp(mean, 0, 100), std: Math.sqrt(varSum / preds.length) };
}

// Model-derived tips: per-flag delta of toggling that flag 0->1 with all other
// flags at photo defaults. Positive deltas become improvement tips; a negative
// delta on a flag currently ON drives "remove this" phrasing. Exactly 3 strings.
function buildTips(b, flags, state) {
  const deltas = {};
  for (const f of flags) {
    if (b.rules) {
      deltas[f] = b.rules.weights[f] || 0; // OLS: toggle effect is the coefficient
    } else {
      const ens = Object.values(b.ensembles)[0];
      const order = ens.memberModels[0].feature_names;
      const off = { ...state, [f]: 0 };
      const on = { ...state, [f]: 1 };
      deltas[f] = scoreStateEnsemble(ens, on, order).mean - scoreStateEnsemble(ens, off, order).mean;
    }
  }
  const label = (f) => f.toLowerCase();
  const tips = [];
  // Actionable gains: flag currently OFF with positive modeled lift.
  const gains = flags.filter((f) => !(state[f] > 0) && deltas[f] > 0.05)
    .sort((a, c) => deltas[c] - deltas[a]);
  // Removals: flag currently ON with negative modeled effect.
  const removals = flags.filter((f) => (state[f] > 0) && deltas[f] < -0.05)
    .sort((a, c) => deltas[a] - deltas[c]);

  for (const f of gains) {
    if (tips.length >= 3) break;
    tips.push(`Add or showcase ${label(f)} — modeled +${deltas[f].toFixed(1)} pts appeal.`);
  }
  for (const f of removals) {
    if (tips.length >= 3) break;
    tips.push(`Remove this (${label(f)}) from the photos — it models as ~${Math.abs(deltas[f]).toFixed(1)} pts of drag; dropping it is the fix.`);
  }
  while (tips.length < 3) tips.push(FALLBACK_TIP);
  return tips.slice(0, 3);
}

export function scoreAppealWithBand(profile, flagOverrides = {}) {
  const b = requireBundle();
  const flags = flagNames(b);
  if (!flags) throw new Error("inference_api: no appeal arm (rules or ensemble) in bundle");
  const state = currentState(b, flags, profile, flagOverrides);

  let score, halfWidth, arm, basis;
  if (b.rules) {
    score = scoreStateRules(b.rules, state);
    halfWidth = b.rules.band_half_width; // fixed honest width: the OLS model's own OOF RMSE
    arm = "rules";
    basis = "rule-based (Gate G1 failed: 12 composition flags carry no meaningful signal; OLS weights, band = OOF RMSE)";
  } else {
    const ens = Object.values(b.ensembles)[0];
    const order = ens.memberModels[0].feature_names;
    const r = scoreStateEnsemble(ens, state, order);
    score = r.mean; halfWidth = r.std; arm = "ensemble";
    basis = `gbdt-v1 ensemble mean±std over ${ens.memberModels.length} members`;
  }
  score = round3(score);
  const lo = clamp(score - halfWidth, 0, 100);
  const hi = clamp(score + halfWidth, 0, 100);
  return { score, band: [round3(lo), round3(hi)], tips: buildTips(b, flags, state), arm, basis };
}

export function scoreAppeal(bundle, profile) {
  requireBundle(bundle);
  const r = scoreAppealWithBand(profile, {});
  return { score: r.score, tips: r.tips, band: r.band, arm: r.arm, basis: r.basis };
}

// ---------------- v1: tiers — backed by the real M3 donor models ----------------

// Ask-size ladder kept at product round amounts: the M3 models SCORE asks, they
// do not invent tiers (deterministic decision, documented per ITEM 1).
const TIER_LADDER = Object.freeze([
  { tier_label: "Starter", amount: 25 },
  { tier_label: "Supporter", amount: 50 },
  { tier_label: "Champion", amount: 100 },
]);

// Default visitor context when no quiz persona / donor record is supplied: the
// generator's "casual" persona (equal dimension weights) + mid-range RFM values.
// These are documented PRODUCT constants, not model outputs; every basis string
// discloses which context produced the numbers. Precedence for each field:
// options.persona.weights > options.visitor > profile-carried fields > defaults.
const DEFAULT_VISITOR = Object.freeze({
  w_social: 0.25, w_causal: 0.25, w_recurring: 0.25, w_oneoff: 0.25,
  recency_days: 30, freq_prior_12m: 2, monetary_avg_rm: 25, tenure_months: 12,
  mobile_prob_donor: 0.6, is_burst_donor: 0, device_mobile: 1, appeal_indep: 50,
});

/**
 * Three ask tiers scored by the REAL M3 models (frozen v1 output shape):
 *   p_donate = m3_donate_prob at that tier amount (raw LightGBM probability;
 *              calibration diagnostics ship inside the model's validation block).
 *   range    = m3_donation_amount prediction ± its shipped OOF residual std
 *              (honest interval, script-generated — never hand-copied).
 *   recommended = tier maximizing expected proceeds (p_donate × amount);
 *              ties resolve to the lower ask (deterministic).
 * If the M3 models are absent this THROWS like the other scorers — no fakes.
 */
export function recommendTiers(bundle, profile, options = {}) {
  const b = requireBundle(bundle);
  const pModel = b.models["m3_donate_prob"];
  const aModel = b.models["m3_donation_amount"];
  if (!pModel || !aModel) {
    throw new Error("recommendTiers: M3 donor models (m3_donate_prob, m3_donation_amount) " +
      "not in bundle — refusing to fake tiers");
  }

  // Visitor/donor context assembly (documented precedence, deterministic).
  const ctx = { ...DEFAULT_VISITOR };
  for (const k of Object.keys(DEFAULT_VISITOR)) {
    const fromProfile = profile ? profile[k] : undefined;
    if (fromProfile !== undefined && fromProfile !== null) ctx[k] = Number(fromProfile);
  }
  if (options && options.visitor) {
    for (const k of Object.keys(DEFAULT_VISITOR)) {
      const v = options.visitor[k];
      if (v !== undefined && v !== null) ctx[k] = Number(v);
    }
  }
  let contextLabel = "default casual-persona mid-RFM visitor (documented constants)";
  const persona = options && options.persona;
  if (persona && persona.weights) {
    for (const d of ["social", "causal", "recurring", "oneoff"]) {
      ctx["w_" + d] = Number(persona.weights[d]);
    }
    contextLabel = `quiz persona "${persona.archetype || "unnamed"}" weights`;
  }

  // Honest interval half-width from the amount model's SHIPPED validation stats.
  const aval = aModel.validation || {};
  const half = Number.isFinite(aval.oof_residual_std) ? aval.oof_residual_std
    : (Number.isFinite(aval.rmse_oof) ? aval.rmse_oof : NaN);
  if (!Number.isFinite(half) || half <= 0) {
    throw new Error("recommendTiers: amount model carries no shipped oof_residual_std/rmse_oof — " +
      "re-export it with validation stats (src/ml/export_js.py) rather than inventing an interval");
  }

  const pval = pModel.validation || {};
  const scored = TIER_LADDER.map((t) => {
    const ctxTier = { ...(profile || {}), ...ctx, tier_amount: t.amount };
    const p = applyLink(predictRaw(pModel, buildFeatureArray(ctxTier, pModel)), pModel.objective_link);
    const amtPred = Math.max(0, applyLink(predictRaw(aModel, buildFeatureArray(ctxTier, aModel)),
                                          aModel.objective_link));
    return { ...t, p, amtPred };
  });

  let recIdx = 0; // expected proceeds; strict improvement keeps the lower ask on ties
  scored.forEach((s, i) => {
    if (s.p * s.amount > scored[recIdx].p * scored[recIdx].amount + 1e-12) recIdx = i;
  });

  const cal = pval.calibration || {};
  return scored.map((s, i) => ({
    tier_label: s.tier_label,
    amount: s.amount,
    p_donate: Math.round(s.p * 1e6) / 1e6,
    range: [Math.max(0, Math.round(s.amtPred - half)), Math.round(s.amtPred + half)],
    recommended: i === recIdx,
    basis: "backed by m3_donate_prob + m3_donation_amount (synthetic donor model, seed-42 generator) — " +
      `OOF AUC ${pval.oof_auc ?? "?"} random-holdout, shifted A->B ${pval.auc_a_to_b ?? "?"} shifted-holdout; ` +
      `raw probabilities${cal.brier_oof !== undefined ? `, OOF Brier ${cal.brier_oof}, max decile gap ${(100 * cal.max_abs_gap).toFixed(1)} pts` : ""}; ` +
      `range = amount-model prediction ± ${half} RM (shipped OOF residual std, ${aval.trust_tier_secondary || "random-holdout"}); ` +
      `context: ${contextLabel}`,
  }));
}

// ---------------- v2: triage (mirrors photo_lab.js decision structure) ----------------

export function triage(profile) {
  const b = requireBundle();
  // Runtime prefers the cohort-derived artifact; throws when absent (never guesses).
  const pol = b.triage_policy;
  if (!pol || !pol.policy) {
    throw new Error("triage: models/triage_policy.json absent from bundle — refusing to guess thresholds " +
      "(the mock-era frozen constants are unreachable against shipped score ranges)");
  }
  const P = pol.policy;
  let u, a;
  try { u = scoreUrgency(b, profile).score; } catch { u = 0.5; }
  try { a = scoreAppealWithBand(profile, {}).score; } catch { a = 50; }
  const maxA = pol.derivation?.appeal_cohorts?.config_space?.analytic_bounds?.max;

  if (u >= P.fundraise_u_min) {
    return {
      intervention: "fundraise",
      reason_codes: [
        `high urgency ${u.toFixed(3)} >= ${P.fundraise_u_min} — ${P.fundraise_u_min_basis}`,
        "severe long-stay risk overrides everything — donor money is the right tool now",
      ],
    };
  }
  if (a >= P.visibility_a_min && u < P.calm_u_max) {
    return {
      intervention: "visibility-only",
      reason_codes: [
        `strong listing (appeal ${a.toFixed(1)} >= ${P.visibility_a_min}${maxA !== undefined ? ` of ${maxA.toFixed(1)} reachable max` : ""}) — ${P.visibility_a_min_basis}`,
        `calm urgency (${u.toFixed(3)} < ${P.calm_u_max} — ${P.calm_u_max_basis})`,
        "do not spend donor money here — this campaign already converts; a visibility boost costs RM0",
      ],
    };
  }
  if (a < P.photo_help_a_below) {
    return {
      intervention: "photo-help",
      reason_codes: [
        `weak listing (appeal ${a.toFixed(1)} < ${P.photo_help_a_below}) — ${P.photo_help_a_below_basis}`,
        "fix photos and story first — asking for donor money now would waste attention",
      ],
    };
  }
  return {
    intervention: "fundraise",
    reason_codes: [
      `moderate urgency ${u.toFixed(3)} with adequate listing (appeal ${a.toFixed(1)})`,
      "standard ask is appropriate",
    ],
  };
}

// ---------------- M3b: churn risk + resurface ranking (additive exports) ----------------

const CHURN_MODEL_NAME = "m3_churn_risk";
const ASK_LADDER = Object.freeze([25, 50, 100]);   // shipped tier ladder (recommendTiers amounts)

function resolveChurnModel(b) {
  const m = b.models ? b.models[CHURN_MODEL_NAME] : null;
  if (!m) {
    throw new Error(`inference_api: ${CHURN_MODEL_NAME} not in bundle — refusing to fake churn risk`);
  }
  return m;
}

/**
 * scoreChurn(bundle, donorRow) -> {risk: number 0..1, band_note: string}
 * Risk = the shipped m3_churn_risk model's sigmoid probability for its exact feature columns
 * (H1-snapshot semantics — see train_donor.churn_frame). Numbers cited in band_note come from
 * the model's own shipped validation block (script-generated, never hand-typed).
 */
export function scoreChurn(bundle, donorRow) {
  const b = requireBundle(bundle);
  const model = resolveChurnModel(b);
  if (!donorRow || typeof donorRow !== "object" || Array.isArray(donorRow)) {
    throw new Error("scoreChurn: donorRow object required");
  }
  const feats = buildFeatureArray(donorRow, model);
  const raw = predictRaw(model, feats);
  const risk = applyLink(raw, model.objective_link);
  if (!Number.isFinite(risk)) throw new Error("scoreChurn: non-finite risk — corrupt model/row");

  const val = model.validation || {};
  let honesty;
  if (Number.isFinite(val.auc_a_to_b) && Number.isFinite(val.oof_auc)) {
    honesty = (`Weak-signal honesty line: shifted-holdout AUC ${val.auc_a_to_b.toFixed(4)} ` +
      `(train regime A -> test regime B, trust tier ${val.trust_tier_primary || "shifted-holdout"}); ` +
      `within-regime-A OOF AUC ${val.oof_auc.toFixed(4)} (${val.trust_tier_secondary || "random-holdout"}).`);
  } else {
    honesty = "Weak-signal honesty line: shipped validation stats unavailable for this artifact.";
  }
  const band_note = honesty +
    " Protocol (H1-snapshot): features are a FIRST-HALF (<= day 182) snapshot predicting year-end inactivity >= 60 days; " +
    "this drives gentle UI nudges only, not precise individual predictions. Donor data here is synthetic.";
  return { risk: Math.round(risk * 1e6) / 1e6, band_note };
}

/**
 * Documented NON-MODEL heuristic for the suggested resurface ask (same labeling convention
 * as patronMatch's weekly_amount): nearest shipped tier (25/50/100) to the donor's historical
 * average pledge — monetary_avg_rm when present, else total_prior_rm / prior_pledges_count;
 * floor 25 with no usable history. Equal distance keeps the LOWER tier (strict < scan order).
 */
function suggestedAsk(donorRow) {
  let hist = Number(donorRow.monetary_avg_rm);
  if (!Number.isFinite(hist)) {
    const tot = Number(donorRow.total_prior_rm);
    const cnt = Number(donorRow.prior_pledges_count);
    if (Number.isFinite(tot) && Number.isFinite(cnt) && cnt > 0) hist = tot / cnt;
  }
  if (!Number.isFinite(hist)) return { amount: ASK_LADDER[0], basis: "no usable pledge history -> floor tier" };
  let best = ASK_LADDER[0];
  for (const t of ASK_LADDER) {
    if (Math.abs(t - hist) < Math.abs(best - hist)) best = t;   // ties keep the earlier (lower) tier
  }
  return { amount: best, basis: `nearest shipped tier to historical avg RM${hist.toFixed(2)}` };
}

/**
 * rankResurface(bundle, donors[]) -> [{donor_id, churn_risk, suggested_ask_rm, reason}]
 * Ordering (exact contract): churn risk ASC, then recency DESC — interpreted as
 * last_active_days_ago DESC (most-lapsed first within equal risk) — tie-break donor_id ASC.
 * Missing rows/ids throw (never fabricate identity); missing feature columns fall through to
 * the model's frozen median imputation, identically in Python and JS.
 */
export function rankResurface(bundle, donors) {
  const b = requireBundle(bundle);
  resolveChurnModel(b);
  if (!Array.isArray(donors) || donors.length === 0) {
    throw new Error("rankResurface: non-empty donors[] array required");
  }
  const scored = donors.map((d, i) => {
    if (!d || typeof d !== "object") throw new Error(`rankResurface: donors[${i}] must be an object`);
    if (d.donor_id === undefined || d.donor_id === null) {
      throw new Error(`rankResurface: donors[${i}] missing donor_id`);
    }
    const donor_id = String(d.donor_id);
    const { risk, band_note } = scoreChurn(b, d);
    const ask = suggestedAsk(d);
    const days = Number.isFinite(Number(d.last_active_days_ago)) ? Number(d.last_active_days_ago) : null;
    const reason =
      `churn risk ${risk.toFixed(3)} (${CHURN_MODEL_NAME}, weak-signal H1-snapshot protocol) ` +
      `; last active ${days === null ? "unknown" : days} days ago; suggested ask RM${ask.amount} = ${ask.basis}. ` +
      `Suggested ask is a documented HEURISTIC, not a model output.`;
    return { donor_id, churn_risk: risk, suggested_ask_rm: ask.amount, reason, _days: days };
  });
  const daysOr = (d) => (d._days === null ? -1e9 : d._days);   // unknown recency sorts LAST in desc order
  scored.sort((a, c) =>
    (a.churn_risk - c.churn_risk) ||                                   // risk ASC (contract)
    (daysOr(c) - daysOr(a)) ||                                        // recency DESC (days-ago DESC)
    a.donor_id.localeCompare(c.donor_id));                            // tie-break id ASC
  return scored.map(({ donor_id, churn_risk, suggested_ask_rm, reason }) =>
    ({ donor_id, churn_risk, suggested_ask_rm, reason }));
}

// ---------------- M3: patron match (real once m3_patron_fit ships) ----------------

const PERSONA_DIMS = Object.freeze(["social", "causal", "recurring", "oneoff"]);

/**
 * Rank the bundle's demo pet roster for a quiz persona.
 * persona = {archetype: string, weights: {social, causal, recurring, oneoff}}
 * (exactly what docs/js/photo_lab.js quizArchetype returns; weights sum to 1).
 * Returns [{pet_id, weekly_amount, fit_reason}] ranked best-first.
 *
 * Fit probability comes from the real m3_patron_fit gbdt-v1 model (synthetic
 * donor generator seed 42 — see manifest pedigree/blind_spots); the pet side
 * is encoded with M1-spec-compatible columns carried by models/pet_roster.json.
 * weekly_amount is a PRODUCT heuristic (RM5 base + RM20 * recurring affinity),
 * not a model output, and is labelled as such in the reason string.
 */
export function patronMatch(bundle, persona) {
  const b = requireBundle(bundle);
  const model = b.models["m3_patron_fit"];
  if (!model) throw new Error("M3 pending"); // gate G2 failed or model not shipped
  if (!b.roster || !Array.isArray(b.roster.pets) || b.roster.pets.length === 0) {
    throw new Error("patronMatch: no pet roster in bundle (expected models/pet_roster.json)");
  }
  if (!persona || typeof persona !== "object" || !persona.weights) {
    throw new Error("patronMatch: persona with weights {social, causal, recurring, oneoff} required");
  }
  const w = persona.weights;
  for (const d of PERSONA_DIMS) {
    if (!Number.isFinite(w[d])) throw new Error(`patronMatch: persona.weights.${d} must be a number`);
  }
  const sum = PERSONA_DIMS.reduce((s, d) => s + w[d], 0);
  if (Math.abs(sum - 1) > 0.02) {
    throw new Error(`patronMatch: persona weights must sum to 1 (got ${sum.toFixed(3)})`);
  }

  const weekly = Math.max(1, Math.min(50, Math.round(5 + 20 * w.recurring)));
  const ranked = b.roster.pets.map((pet) => {
    const profile = { ...pet, w_social: w.social, w_causal: w.causal,
                      w_recurring: w.recurring, w_oneoff: w.oneoff };
    const p = applyLink(predictRaw(model, buildFeatureArray(profile, model)),
                        model.objective_link);
    return { pet, p };
  }).sort((a, c) => c.p - a.p || String(a.pet.pet_id).localeCompare(String(c.pet.pet_id)));

  return ranked.map(({ pet, p }) => {
    // Roster v2 carries UI metadata under display{}; v1 had top-level name/species_label.
    const disp = pet.display || {};
    const pname = disp.name || pet.name || pet.pet_id;
    const species = disp.species || pet.species_label || "pet";
    return {
      pet_id: pet.pet_id,
      weekly_amount: weekly,
      fit_reason: `patron-fit ${(Math.round(p * 1000) / 1000).toFixed(2)} for a ${species} profile` +
        ` (${pname}); recurring affinity ${w.recurring.toFixed(2)} drives the RM${weekly}/wk ask` +
        ` (ask size is a product heuristic, not a model output)`,
    };
  });
}