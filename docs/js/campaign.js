// Donor view wiring: decode #p= profile -> story card, appeal-as-"photo health",
// ML-ranked tier buttons, deterministic progress bar + localStorage pledges,
// share button, simulated Stripe-test-mode checkout.

import { readProfileFromLocation, hashString } from "./data.js";
import { loadBundle, scoreAppeal, recommendTiers } from "./app.js";
import { loadLabelMaps, toModelProfile } from "./profile_mapper.js";
import { REAL_LISTINGS, LISTING_CREDIT } from "./real_listings.js";
import { recordPledge, totalForPet, getStreak } from "./donors.js";
import { openCheckoutModal } from "./checkout.js";
import { t, onLangChange } from "./i18n.js";

const GOAL = 1500; // demo campaign goal in RM (app-side scaffolding constant, not model output)
const $ = (id) => document.getElementById(id);

let bundle = null;
let maps = null; // label_maps.json consumed verbatim by the app-layer mapper
let profile = null;
let mapNotes = []; // honest fallback disclosures from mapping this profile
let rawListing = null; // set when this campaign was opened via #raw=<pet_id> (real starter listing)

// Real-listing campaigns resolve ONLY by pet id from REAL_LISTINGS (never embed
// profile blobs in URLs). Display fields may carry nulls for codes the label
// dictionaries do not cover; the story card substitutes localized honest fallbacks.
// Exported seam for tools/check_site.mjs (#raw= round-trip verification).
export function readRawListingFromLocation(loc) {
  const hash = (loc && loc.hash) || "";
  const m = hash.match(/[#&]raw=([^&]+)/);
  if (!m) return null;
  let petId;
  try {
    petId = decodeURIComponent(m[1]);
  } catch {
    petId = m[1];
  }
  return REAL_LISTINGS.find((l) => l.pet_id === petId) || null;
}

function displayProfileFromListing(listing) {
  const d = listing.display || {};
  return {
    id: listing.pet_id,
    name: d.name != null ? d.name : null,
    species: d.species != null ? d.species : "other",
    age_years: d.age_years != null ? d.age_years : null,
    breed: d.breed_name != null ? d.breed_name : null,
    colors: [],
    gender: d.gender != null ? d.gender : "unknown",
    description: d.description != null ? d.description : null,
    photo: listing.photo || "img/pet_placeholder.svg",
  };
}

// ---- Progress math: deterministic; never Math.random at runtime ----

function seededBaseline() {
  // Head start derived only from the profile id hash: stable across reloads.
  return 120 + (hashString(String(profile.id)) % 480); // RM120..RM600
}

function currentRaised() {
  return Math.min(GOAL, seededBaseline() + totalForPet(profile.id));
}

function pledgeNote() {
  const local = totalForPet(profile.id);
  return local > 0
    ? t("camp.note_local", { n: local })
    : t("camp.note_seeded");
}

// ---- Page init ----

async function init() {
  rawListing = readRawListingFromLocation(window.location);
  profile = rawListing ? displayProfileFromListing(rawListing) : readProfileFromLocation(window.location);
  // Language switch re-renders whichever state is active.
  onLangChange(() => {
    if (profile) renderCampaign();
    else renderEmptyState();
  });
  if (!profile) {
    renderEmptyState();
    return;
  }
  bundle = await loadBundle();
  try {
    maps = await loadLabelMaps();
  } catch {
    maps = null; // honest degradation below; never fake scores
  }
  renderCampaign();
}

// Resolve the model-input profile for this campaign: roster v2 entries carry their
// feature columns and are used directly (staged fidelity); anything else is mapped
// from the friendly/display shape through label_maps.json. Returns null when the
// bundle or maps are unavailable -> caller shows an honest error instead of scores.
function resolveModelProfile() {
  if (!bundle || bundle.fallback === true) return null;
  if (rawListing) {
    // Real starter listing: raw carries the exact integer-coded train.csv feature
    // columns -> roster-v2-style passthrough. No friendlyToRaw mapping happens here.
    mapNotes = [];
    return rawListing.raw;
  }
  const rosterPet = (bundle.roster && Array.isArray(bundle.roster.pets))
    ? bundle.roster.pets.find((p) => p.pet_id === profile.id)
    : null;
  if (rosterPet) {
    mapNotes = [];
    return rosterPet; // feature columns already embedded — skip mapping
  }
  if (!maps) return null;
  const { raw, notes } = toModelProfile(profile, maps);
  mapNotes = notes;
  return raw;
}

function renderEmptyState() {
  const root = $("campaign-root");
  root.hidden = false;
  // camp.empty_body is a trusted dictionary value (only our own links inside).
  root.innerHTML =
    '<div class="card empty-state">' +
    "<h1>" + escapeHtml(t("camp.empty_title")) + "</h1>" +
    "<p>" + t("camp.empty_body") + "</p>" +
    "</div>";
}

function renderCampaign() {
  const root = $("campaign-root");
  root.hidden = false;

  const modelProfile = resolveModelProfile();
  if (!modelProfile) {
    // Honest failure state: no bundle/label maps -> no invented scores.
    root.textContent = "";
    root.append(buildStoryCard());
    const err = document.createElement("section");
    err.className = "card";
    err.innerHTML = '<p class="notice">' + escapeHtml(t("common.load_error")) + "</p>";
    root.appendChild(err);
    return;
  }

  const appeal = scoreAppeal(bundle, modelProfile);
  const tiers = recommendTiers(bundle, modelProfile);
  const ranked = [...tiers].sort((a, b) => b.p_donate - a.p_donate); // ML-ranked buttons

  root.textContent = "";
  root.append(
    buildStoryCard(),
    buildMapNotesCard(),
    buildPhotoHealthCard(appeal),
    buildProgressCard(),
    buildShareRow(),
    buildTiersCard(ranked)
  );
}

// Honest fallback disclosures (unknown breed / out-of-distribution species / unmapped
// colors), verbatim from label_maps.json declarations. Hidden when there are none.
function buildMapNotesCard() {
  const card = el("section", "card");
  if (!mapNotes.length) {
    card.hidden = true;
    return card;
  }
  const h2 = document.createElement("h2");
  h2.textContent = t("dash.map_notes_title");
  card.appendChild(h2);
  const ul = document.createElement("ul");
  for (const n of mapNotes) {
    const li = document.createElement("li");
    li.textContent = n.text; // artifact-declared text, verbatim by design
    ul.appendChild(li);
  }
  card.appendChild(ul);
  return card;
}

// ---- Card builders (all DOM built via createElement/textContent; no user HTML injection) ----

function buildStoryCard() {
  const card = el("article", "card split");

  const col1 = el("div", "");
  const img = document.createElement("img");
  // Roster display blocks carry photo:"img/pet_placeholder.svg"; neutral placeholder
  // when a published profile has no photo of its own.
  img.src = profile.photo || "img/pet_placeholder.svg";
  img.alt = t("camp.photo_alt", { name: profile.name || t("camp.unnamed") });
  img.width = 220;
  img.height = 220;
  img.style.cssText = "border-radius:12px;max-width:100%;height:auto";
  col1.appendChild(img);

  const col2 = el("div", "");
  const h1 = document.createElement("h1");
  // Honest fallbacks for real-listing nulls (dataset codes outside the label maps).
  h1.textContent = profile.name || t(rawListing ? "gallery.unnamed" : "camp.unnamed");
  const metaP = el("p", "muted");
  metaP.textContent =
    [speciesLabel(profile.species), profile.breed].filter(Boolean).join(" · ") +
    (profile.age_years != null
      ? " · " + t("camp.age", { n: profile.age_years })
      : rawListing ? " · " + t("gallery.age_unknown") : "");
  const descP = el("p", "");
  descP.textContent = profile.description || (rawListing ? t("gallery.no_desc") : "");
  // Attribution rides with the real photo on every real-listing campaign view.
  // NB: build into col2's child list directly — descP.after() would silently drop
  // the node while descP is still detached from the document.
  const children = [h1, metaP, descP];
  if (rawListing) {
    const creditP = el("p", "credit-line");
    creditP.style.textAlign = "left";
    creditP.textContent = LISTING_CREDIT;
    children.push(creditP);
  }
  col2.append(...children);

  card.append(col1, col2);
  return card;
}

// Species machine value -> localized display label (falls back to the raw value).
function speciesLabel(sp) {
  const key = "species." + String(sp).toLowerCase();
  const label = t(key);
  return label === key ? String(sp) : label;
}

function buildPhotoHealthCard(appeal) {
  const tips = appeal.tips.slice(0, 3).map((tip) => "<li>" + escapeHtml(tip) + "</li>").join("");
  const card = el("section", "card");
  card.innerHTML =
    "<h2>" + escapeHtml(t("camp.ph_title")) + "</h2>" +
    '<div class="score-row"><span class="score-big">' + appeal.score + '</span><span class="muted">' + escapeHtml(t("camp.ph_sub")) + "</span></div>" +
    "<p><strong>" + escapeHtml(t("camp.ph_tips")) + '</strong></p><ol class="tips-list">' + tips + "</ol>";
  return card;
}

function buildProgressCard() {
  const raised = currentRaised();
  const pct = Math.min(100, (raised / GOAL) * 100);
  const card = el("section", "card");
  card.innerHTML =
    "<h2>" + escapeHtml(t("camp.progress_title")) + "</h2>" +
    '<div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="' + GOAL +
    '" aria-valuenow="' + raised + '" aria-label="' + escapeHtml(t("camp.aria_raised")) + '">' +
    '<div class="progress-fill" style="width:0%"></div></div>' +
    "<p><strong id=\"raised-label\">RM" + raised + "</strong> " + escapeHtml(t("camp.raised", { goal: GOAL })) +
    '<span id="pledge-note">' + escapeHtml(pledgeNote()) + "</span></p>" +
    '<p class="muted" id="streak-line"></p>';
  requestAnimationFrame(() => {
    const fill = card.querySelector(".progress-fill");
    if (fill) fill.style.width = Math.min(100, (currentRaised() / GOAL) * 100) + "%"; // CSS transition animates it
  });
  return card;
}

function buildShareRow() {
  const p = el("p", "");
  const btn = el("button", "btn secondary");
  btn.type = "button";
  btn.textContent = t("camp.share");
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      btn.textContent = t("camp.copied");
    } catch {
      btn.textContent = t("camp.copy_failed", { url: window.location.href });
    }
  });
  p.appendChild(btn);
  return p;
}

function buildTiersCard(ranked) {
  const card = el("section", "card");
  const h2 = document.createElement("h2");
  h2.textContent = t("camp.tiers_title");
  card.appendChild(h2);

  const wrap = el("div", "tier-buttons");
  for (const tier of ranked) {
    const b = el("button", "btn tier-btn");
    b.type = "button";
    const strong = document.createElement("strong");
    strong.textContent = "RM" + tier.amount + " · " + tier.tier_label;
    b.appendChild(strong);
    if (tier.recommended) {
      const badge = el("span", "badge");
      badge.textContent = t("common.recommended");
      b.appendChild(document.createTextNode(" "));
      b.appendChild(badge);
    }
    const small = el("small", "");
    small.textContent = t("camp.tier_meta", {
      p: Math.round(tier.p_donate * 100),
      lo: tier.range[0],
      hi: tier.range[1],
    });
    b.appendChild(small);
    b.addEventListener("click", () => {
      openCheckoutModal({
        petName: profile.name,
        tier: { tier_label: tier.tier_label, amount: tier.amount },
        onPaid: handlePaid,
      });
    });
    wrap.appendChild(b);
  }
  card.appendChild(wrap);
  return card;
}

// ---- Post-pledge update (progress animates via CSS transition on width) ----

function handlePaid(amount) {
  const row = recordPledge(profile.id, amount);
  const raised = currentRaised();

  const label = $("raised-label");
  if (label) label.textContent = "RM" + raised;

  const track = document.querySelector(".progress-track");
  if (track) {
    track.setAttribute("aria-valuenow", String(raised));
    const fill = track.querySelector(".progress-fill");
    if (fill) fill.style.width = Math.min(100, (raised / GOAL) * 100) + "%";
  }

  const note = $("pledge-note");
  if (note) note.textContent = pledgeNote();

  const line = $("streak-line");
  if (line) {
    const streak = getStreak(row.donorId);
    line.textContent = t(streak === 1 ? "camp.streak_one" : "camp.streak_many", {
      id: row.donorId,
      n: streak,
    });
  }

  // Post-pledge CTA to the donor home page (receipts + streak live there).
  const cta = $("donor-cta");
  if (cta) cta.hidden = false;
}

// ---- helpers ----

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

// Escape text destined for innerHTML templates only (all user data elsewhere
// goes through textContent).
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Import-safe in Node (tools/check_site.mjs): only boot in a real page.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  init();
}