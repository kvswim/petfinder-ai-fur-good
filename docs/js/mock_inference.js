// Deterministic mock inference implementing the FROZEN UI-facing API:
//   loadBundle() -> Promise<bundle>
//   scoreUrgency(bundle, profile) -> {score: 0..1, reasons: string[]}
//   scoreAppeal(bundle, profile)  -> {score: 0..100, tips: string[3]}
//   recommendTiers(bundle, profile) -> [{tier_label, amount, p_donate, range:[lo,hi], recommended}]
//
// All math is a fixed function of the profile object. No Math.random, no I/O,
// safe to import in Node (used by tools/check_site.mjs). The real workstream's
// docs/js/inference_api.js will export the same names and be swapped in via the
// USE_MOCK flag in app.js — do not change these signatures here.

import { hashString } from "./data.js";

export const BUNDLE_FORMAT = "gbdt-v1";

const BUNDLE = Object.freeze({
  format: BUNDLE_FORMAT,
  version: "mock-0.1.0",
  models: ["urgency", "appeal"],
  note: "Mock bundle embedded in JS; real gbdt-v1 artifacts live in docs/models/.",
});

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

export function loadBundle() {
  // Promise-wrapped for API parity with the real loader (which fetches docs/models/).
  return Promise.resolve(BUNDLE);
}

// ---- Urgency: age + description signals, fixed formula ----
export function scoreUrgency(bundle, profile) {
  const age = Number(profile.age_years) || 0;
  const descLen = String(profile.description || "").length;
  const reasons = [];
  let score = 0.35;

  if (age >= 8) {
    score += 0.25;
    reasons.push("Senior pet (8+ years): longer average length of stay.");
  } else if (age <= 1) {
    score += 0.15;
    reasons.push("Very young pet: high veterinary and feeding costs soon.");
  } else if (age >= 6) {
    score += 0.08;
    reasons.push("Adult pet past prime adoption age.");
  }

  if (descLen < 40) {
    score += 0.15;
    reasons.push("Very short listing description — lower donor engagement expected.");
  } else if (descLen >= 200) {
    score -= 0.08;
    reasons.push("Detailed story already helps adoption odds.");
  }

  const species = String(profile.species || "").toLowerCase();
  if (species === "other") {
    score += 0.1;
    reasons.push("Exotic/smaller pets get fewer inquiries at most shelters.");
  } else if (species === "cat") {
    score += 0.05;
    reasons.push("Cats typically wait longer than dogs in intake pools.");
  }

  // Tiny deterministic jitter from the profile id so profiles differ slightly.
  const h = hashString(String(profile.id || profile.name || ""));
  score += ((h % 100) / 100 - 0.5) * 0.04;

  return { score: round3(clamp(score, 0.02, 0.98)), reasons };
}

// ---- Appeal: hash-derived base + listing-quality rules, exactly 3 tips ----
export function scoreAppeal(bundle, profile) {
  const desc = String(profile.description || "");
  const colors = Array.isArray(profile.colors) ? profile.colors : [];
  const h = hashString(
    [profile.name, profile.breed, species0(profile), colors.join(","), desc.length].join("|")
  );

  let score = 42 + (h % 21); // 42..62 deterministic base

  if (desc.length >= 120) score += 14;
  else if (desc.length < 60) score -= 10;

  if (colors.length >= 3) score += 6;
  if (profile.photo) score += 5;
  if (String(profile.breed || "").length > 0) score += 4;

  const tips = [];
  const pushTip = (t) => {
    if (tips.length < 3 && !tips.includes(t)) tips.push(t);
  };

  if (desc.length < 120) {
    pushTip("Add 2-3 more sentences about personality and daily routine — stories raise engagement.");
  }
  if (!profile.photo) {
    pushTip("Upload a clear, well-lit photo; listings without photos get far fewer clicks.");
  }
  if (colors.length < 2) {
    pushTip("List coat colors so donors can filter and match better.");
  }
  if ((Number(profile.age_years) || 0) >= 8) {
    pushTip("Mention senior-care needs up front to attract experienced adopters.");
  }
  // Fill any remaining slots with generic-but-rule-ordered tips.
  const filler = [
    "Post a mid-day photo update each week to refresh the campaign.",
    "Name the specific expense the funds cover (e.g., 'Luna's dental surgery').",
    "Reply to every comment within 24 hours — responsiveness correlates with pledges.",
  ];
  for (const t of filler) pushTip(t);

  return { score: Math.round(clamp(score, 0, 100)), tips: tips.slice(0, 3) };
}

function species0(profile) {
  return String(profile.species || "").toLowerCase();
}

// ---- Tiers: exactly 3, amounts + probabilities derived from appeal/urgency ----
const TIER_DEFS = [
  { tier_label: "Friend", amount: 10 },
  { tier_label: "Champion", amount: 25 },
  { tier_label: "Guardian", amount: 60 },
];

export function recommendTiers(bundle, profile) {
  const appeal = scoreAppeal(bundle, profile);
  const urgency = scoreUrgency(bundle, profile);
  const h = hashString(String(profile.id || profile.name || "") + "|tiers");

  let bestIdx = 0;
  let bestEV = -1;
  const out = TIER_DEFS.map((t, i) => {
    // p_donate: cheaper tiers convert more; appeal nudges everyone up.
    const baseP = [0.42, 0.24, 0.11][i];
    const appealLift = (appeal.score - 50) / 500; // -0.1..+0.1
    const urgencyLift = (urgency.score - 0.5) * 0.06;
    const jitter = ((h >> (i * 3)) % 7 - 3) * 0.005;
    const p = Math.min(0.95, Math.max(0.02, baseP + appealLift + urgencyLift + jitter));

    // Predicted funds range for this tier: amount plus deterministic tip spread.
    const lo = Math.round(t.amount * (0.9 + ((h >> (i * 5)) % 10) / 100));
    const hi = Math.round(lo + t.amount * (0.3 + appeal.score / 250));

    const ev = p * (lo + hi) / 2;
    if (ev > bestEV) {
      bestEV = ev;
      bestIdx = i;
    }
    return {
      tier_label: t.tier_label,
      amount: t.amount,
      p_donate: Math.round(p * 1000) / 1000,
      range: [lo, hi],
      recommended: false,
    };
  });

  out[bestIdx].recommended = true; // exactly one badge
  return out;
}