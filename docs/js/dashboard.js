// Rescuer view wiring: pet profile form -> inference (v1 + v2 via app.js facade)
// -> results panel, triage card, Photo Lab, Patron Match, provenance badges,
// humility panel, and the safety panel with a deterministic bot-burst button.
// All user-visible copy goes through i18n t(); injected panels re-render on
// language change (static [data-i18n] markup is handled by i18n.applyI18n).

import { FIXTURE_PETS, encodeProfileBase64Url } from "./data.js";
import {
  loadBundle, scoreUrgency, scoreAppeal, recommendTiers,
  scoreAppealWithBand, patronMatch, triage, quizArchetype,
  loadManifest,
} from "./app.js";
import { loadLabelMaps, toModelProfile } from "./profile_mapper.js";
import { generateTrafficEvents, makeBotBurst, renderSafetyPanel } from "./bots.js";
import { PHOTO_FLAGS, DEFAULT_FLAG_STATES, QUIZ_QUESTIONS } from "./photo_lab.js";
import { renderProvenanceBadge, renderHumilityPanel } from "./provenance.js";
import { REAL_LISTINGS, LISTING_CREDIT } from "./real_listings.js";
import { t, onLangChange } from "./i18n.js";

const $ = (id) => document.getElementById(id);

let bundle = null;
let manifest = null; // real flat-v2 models/manifest.json (null when unreachable -> graceful degradation)
let maps = null; // label_maps.json consumed verbatim by the app-layer mapper
let currentProfile = null;
let lastPersona = null; // for Patron Match re-render after language switch
let trafficEvents = [];
const burstHistory = []; // {startTs} of every injected burst, replayed on re-render

async function init() {
  bundle = await loadBundle();
  manifest = await loadManifest();
  try {
    maps = await loadLabelMaps();
  } catch (e) {
    maps = null; // honest degradation: analysis below shows an error instead of guessing
  }
  bindForm();
  bindDemoButton();
  rebuildTraffic();
  renderSafetyPanel(trafficEvents, $("safety-panel"));
  wireBotBurstButton();
  buildPhotoLab();
  wirePatronMatch();
  renderHumilityPanel($("humility-panel"), manifest);
  renderArmLine();
  renderGallery();

  // Language switch: regenerate deterministic traffic (same seed -> same ts/session/
  // numbers, freshly translated flags) and re-render every injected panel.
  onLangChange(() => {
    rebuildTraffic();
    renderSafetyPanel(trafficEvents, $("safety-panel"));
    if (!$("results").hidden && currentProfile) runAnalysis();
    {
      // Preserve the visitor's chip toggles across the language re-render.
      const saved = photoLabOverrides();
      buildPhotoLab();
      for (const cb of document.querySelectorAll('input[name="pflags"]')) {
        if (cb.value in saved) cb.checked = saved[cb.value] === 1;
      }
      renderPhotoLab();
    }
    renderHumilityPanel($("humility-panel"), manifest);
    renderArmLine();
    renderGallery(); // chip labels are localized; card order/data is static
    if (lastPersona) renderPatronResults(lastPersona);
    const quizBtn = $("patron-quiz-btn");
    if (quizBtn && lastPersona) quizBtn.textContent = t("patron.retake");
  });
}

// True when the real bundle loaded with model artifacts present.
function bundleReady() {
  return !!bundle && bundle.fallback !== true;
}

// Deterministic traffic rebuild: base stream + every burst previously injected.
function rebuildTraffic() {
  trafficEvents = generateTrafficEvents(48);
  for (const b of burstHistory) {
    trafficEvents = trafficEvents.concat(makeBotBurst("s-burst-demo", b.startTs, 12));
  }
}

// ---------------- form + demo pet ----------------

function bindForm() {
  $("pet-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    runAnalysis();
  });
  // Live Photo Lab refresh as the profile is edited.
  $("pet-form").addEventListener("input", () => renderPhotoLab());
}

function bindDemoButton() {
  $("load-demo").addEventListener("click", () => {
    const luna = FIXTURE_PETS[0]; // Luna fixture
    $("f-name").value = luna.name;
    $("f-species").value = luna.species;
    $("f-breed").value = luna.breed;
    $("f-age").value = luna.age_years;
    for (const cb of document.querySelectorAll('input[name="colors"]')) {
      cb.checked = luna.colors.includes(cb.value);
    }
    $("f-gender").value = luna.gender;
    $("f-description").value = luna.description;
    const photoRadio = document.querySelector(`input[name="photo"][value="${luna.photo}"]`);
    if (photoRadio) photoRadio.checked = true;
    runAnalysis(); // load-demo also scores immediately, per the demo flow
  });
}

function collectProfile() {
  const colors = [...document.querySelectorAll('input[name="colors"]:checked')].map((cb) => cb.value);
  const photo = document.querySelector('input[name="photo"]:checked');
  const name = $("f-name").value.trim();
  return {
    id: "pet-" + Date.now().toString(36), // fresh campaign id; scores remain deterministic per profile content
    name,
    species: $("f-species").value,
    age_years: Number($("f-age").value) || 0,
    breed: $("f-breed").value.trim(),
    colors,
    gender: $("f-gender").value,
    description: $("f-description").value.trim(),
    photo: photo ? photo.value : null,
  };
}

// ---------------- main analysis (v1) + triage card ----------------

function runAnalysis() {
  const profile = collectProfile();
  if (!profile.name) {
    $("results").innerHTML = '<p class="notice">' + escapeHtml(t("dash.err_no_name")) + "</p>";
    return;
  }
  currentProfile = profile;

  // App-layer mapping: friendly form shape -> dataset-format raw columns via label_maps.json.
  if (!maps || !bundleReady()) {
    $("results").innerHTML = '<p class="notice">' + escapeHtml(t("common.load_error")) + "</p>";
    return;
  }
  const { raw, notes } = toModelProfile(profile, maps);

  const urgency = scoreUrgency(bundle, raw);
  const appeal = scoreAppeal(bundle, raw);
  const tiers = recommendTiers(bundle, raw);

  // Urgency block (with provenance badge)
  const pct = Math.round(urgency.score * 100);
  const reasonsHtml = urgency.reasons.map((r) => "<li>" + escapeHtml(r) + "</li>").join("");
  $("urgency-card").innerHTML =
    "<h2>" + escapeHtml(t("dash.urgency_title")) + ' <span data-prov="urgency"></span></h2>' +
    '<div class="score-row"><span class="score-big">' + urgency.score.toFixed(3) + "</span>" +
    '<span class="muted">' + escapeHtml(t("dash.urgency_scale", { pct })) + "</span></div>" +
    '<ul class="reason-list">' + reasonsHtml + "</ul>";

  // Appeal block — exactly 3 tips (with provenance badge)
  const tipsHtml = appeal.tips.slice(0, 3).map((tip) => "<li>" + escapeHtml(tip) + "</li>").join("");
  $("appeal-card").innerHTML =
    "<h2>" + escapeHtml(t("dash.appeal_title")) + ' <span data-prov="appeal"></span></h2>' +
    '<div class="score-row"><span class="score-big">' + appeal.score + '</span><span class="muted">' + escapeHtml(t("dash.out_of_100")) + "</span></div>" +
    "<p><strong>" + escapeHtml(t("dash.tips_intro")) + '</strong></p><ol class="tips-list">' + tipsHtml + "</ol>";

  // Tier table (header carries the donor-model provenance badge). Amounts render in RM:
  // the M3 models' own basis strings quote RM, so displaying "$" would misreport the model.
  const rows = tiers
    .map(
      (tier) =>
        "<tr><td>" + escapeHtml(tier.tier_label) + " " + (tier.recommended ? '<span class="badge">' + escapeHtml(t("common.recommended")) + "</span>" : "") + "</td>" +
        "<td>RM" + tier.amount + "</td>" +
        "<td>" + Math.round(tier.p_donate * 100) + "%</td>" +
        "<td>RM" + tier.range[0] + " – RM" + tier.range[1] + "</td></tr>"
    )
    .join("");
  $("tiers-card").innerHTML =
    "<h2>" + escapeHtml(t("dash.tiers_title")) + ' <span data-prov="donor_response"></span></h2>' +
    '<table class="tiers"><thead><tr><th scope="col">' + escapeHtml(t("dash.col_tier")) + "</th><th scope=\"col\">" + escapeHtml(t("dash.col_amount")) + "</th><th scope=\"col\">" + escapeHtml(t("dash.col_pdonate")) + "</th><th scope=\"col\">" + escapeHtml(t("dash.col_funds")) + "</th></tr></thead><tbody>" +
    rows + "</tbody></table>";

  renderMapNotes(notes);
  wireBadges($("results"));
  renderTriage(raw);

  const publishBtn = $("publish");
  publishBtn.disabled = false;
  publishBtn.onclick = () => {
    const frag = "#p=" + encodeProfileBase64Url(currentProfile);
    window.location.href = "campaign.html" + frag;
  };

  $("results").hidden = false;
}

// ---------------- triage decision card (v2) ----------------

function renderTriage(profile) {
  const decision = triage(profile);
  const codesHtml = decision.reason_codes.map((c) => "<li>" + escapeHtml(c) + "</li>").join("");
  const costNote =
    decision.intervention === "visibility-only"
      ? '<p class="ok-text">' + escapeHtml(t("triage.rm0_note")) + "</p>"
      : "";
  $("triage-card").innerHTML =
    "<h2>" + escapeHtml(t("triage.title")) + "</h2>" +
    '<p class="score-row"><span class="badge intervention-' + escapeHtml(decision.intervention) + '">' + escapeHtml(interventionLabel(decision.intervention)) + "</span></p>" +
    '<ul class="reason-list">' + codesHtml + "</ul>" + costNote;
  $("triage-card").hidden = false;
}

// Intervention machine-code -> translated display label (triage.int.* keys).
function interventionLabel(code) {
  return t("triage.int." + String(code).replace(/-/g, "_"));
}

// ---------------- Photo Lab (v2) ----------------

function photoLabProfile() {
  const p = collectProfile();
  return p.name ? p : FIXTURE_PETS[0]; // Luna placeholder until the form has a name
}

// Effective flag defaults: the shipped rules' `defaults` block when the real bundle is
// live (m2_appeal_rules.json), else the mock-era photo_lab constants. Chips and the
// "N flags pinned" count both derive from this so they never disagree with the model.
function flagDefaults() {
  const d = { ...DEFAULT_FLAG_STATES };
  const rules = bundle && !bundle.fallback ? bundle.rules : null;
  if (rules && rules.defaults) {
    for (const f of PHOTO_FLAGS) {
      if (rules.defaults[f] !== undefined) d[f] = Number(rules.defaults[f]) ? 1 : 0;
    }
  }
  return d;
}

function photoLabOverrides() {
  const defaults = flagDefaults();
  const overrides = {};
  for (const cb of document.querySelectorAll('input[name="pflags"]')) {
    const on = cb.checked ? 1 : 0;
    if (on !== (defaults[cb.value] ?? 0)) overrides[cb.value] = on;
  }
  return overrides;
}

function buildPhotoLab() {
  const wrap = $("photo-lab-flags");
  const defaults = flagDefaults();
  wrap.textContent = "";
  for (const flag of PHOTO_FLAGS) {
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.name = "pflags";
    cb.value = flag;
    cb.checked = (defaults[flag] ?? 0) === 1;
    cb.addEventListener("change", renderPhotoLab);
    label.append(cb, document.createTextNode(" " + flag));
    wrap.appendChild(label);
  }
  renderPhotoLab();
}

// Honest mapping notes (unknown-breed / out-of-distribution fallbacks declared by
// label_maps.json) rendered verbatim under a localized heading.
function renderMapNotes(notes) {
  const box = $("map-notes");
  if (!box) return;
  if (!notes || !notes.length) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.hidden = false;
  box.textContent = "";
  const h2 = document.createElement("h2");
  h2.textContent = t("dash.map_notes_title");
  box.appendChild(h2);
  const ul = document.createElement("ul");
  for (const n of notes) {
    const li = document.createElement("li");
    li.textContent = n.text; // artifact-declared text, verbatim by design
    ul.appendChild(li);
  }
  box.appendChild(ul);
}

function renderPhotoLab() {
  if (!bundleReady()) return; // arm line + honesty note carry the failure state instead
  const profile = photoLabProfile();
  const overrides = photoLabOverrides();
  const res = scoreAppealWithBand(profile, overrides);
  $("photo-lab-result").innerHTML =
    '<div class="score-row"><span class="score-big">' + res.score + '</span>' +
    '<span class="muted">' + escapeHtml(t("photo_lab.band", { lo: res.band[0], hi: res.band[1], n: Object.keys(overrides).length })) + "</span></div>" +
    '<svg class="sparkline" viewBox="0 0 320 46" role="img" aria-label="' + escapeHtml(t("photo_lab.band", { lo: res.band[0], hi: res.band[1], n: Object.keys(overrides).length })) + '">' +
    sparkBandSvg(res) +
    "</svg>" +
    '<ol class="tips-list">' + res.tips.map((tip) => "<li>" + escapeHtml(tip) + "</li>").join("") + "</ol>";
  if (!collectProfile().name) {
    $("photo-lab-hint").textContent = t("photo_lab.hint_demo");
  } else {
    $("photo-lab-hint").textContent = "";
  }
}

// Inline SVG sparkline: horizontal 0..100 track, translucent band rect, score marker.
function sparkBandSvg(res) {
  const X = (v) => 8 + (v / 100) * 304; // 8..312 px across a 320-wide viewBox
  const lo = X(res.band[0]);
  const hi = X(res.band[1]);
  const mid = X(res.score);
  let ticks = "";
  for (const v of [0, 25, 50, 75, 100]) {
    ticks += '<line x1="' + X(v) + '" y1="34" x2="' + X(v) + '" y2="38" stroke="#94a3b8" stroke-width="1"/>' +
      '<text x="' + X(v) + '" y="45" font-size="8" fill="#64748b" text-anchor="middle">' + v + "</text>";
  }
  return (
    '<line x1="8" y1="20" x2="312" y2="20" stroke="#cbd5e1" stroke-width="2"/>' +
    ticks +
    '<rect x="' + lo.toFixed(1) + '" y="12" width="' + Math.max(1, hi - lo).toFixed(1) + '" height="16" rx="4" fill="#0b6e4f" opacity="0.25"/>' +
    '<line x1="' + mid.toFixed(1) + '" y1="8" x2="' + mid.toFixed(1) + '" y2="32" stroke="#0b6e4f" stroke-width="3" stroke-linecap="round"/>'
  );
}

// ---------------- Patron Match (v2) ----------------

function wirePatronMatch() {
  $("patron-quiz-btn").addEventListener("click", openQuizModal);
}

function openQuizModal() {
  if (typeof document === "undefined") return;
  const backdrop = el("div", "modal-backdrop");
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", t("patron.quiz_title"));
  const modal = el("div", "modal");

  const h3 = document.createElement("h3");
  h3.textContent = t("patron.quiz_title");
  const note = el("p", "muted");
  note.textContent = t("patron.quiz_note");
  modal.append(h3, note);

  const form = el("form", "");
  QUIZ_QUESTIONS.forEach((question, qi) => {
    const fs = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = (qi + 1) + ". " + t(question.qKey);
    fs.appendChild(legend);
    question.choices.forEach((choice, ci) => {
      const label = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "quiz-" + qi;
      radio.value = String(ci);
      if (ci === 0) radio.required = true;
      label.append(radio, document.createTextNode(" " + t(choice.key)));
      fs.appendChild(label);
    });
    form.appendChild(fs);
  });

  const btnRow = el("div", "modal-btn-row");
  const submit = el("button", "btn");
  submit.type = "submit";
  submit.textContent = t("patron.submit");
  const cancel = el("button", "btn secondary");
  cancel.type = "button";
  cancel.textContent = t("common.cancel");
  btnRow.append(submit, cancel);
  form.appendChild(btnRow);
  modal.appendChild(form);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);

  function close() {
    backdrop.remove();
  }
  cancel.addEventListener("click", close);
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop) close();
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const answers = QUIZ_QUESTIONS.map((_, qi) => {
      const picked = form.querySelector(`input[name="quiz-${qi}"]:checked`);
      return picked ? Number(picked.value) : NaN;
    });
    if (answers.some((a) => !Number.isInteger(a))) return; // browser `required` should prevent this
    let persona;
    try {
      persona = quizArchetype(answers);
    } catch {
      return;
    }
    close();
    renderPatronResults(persona);
  });
}

function renderPatronResults(persona) {
  lastPersona = persona;
  if (!bundleReady()) {
    $("patron-results").innerHTML = '<p class="notice">' + escapeHtml(t("common.load_error")) + "</p>";
    return;
  }
  const ranked = patronMatch(bundle, persona);
  const list = $("patron-results");
  list.textContent = "";

  const head = el("p", "");
  head.innerHTML = "<strong>" + escapeHtml(t("patron.persona")) + "</strong> " + escapeHtml(persona.archetype) +
    " (" + Object.entries(persona.weights).map(([k, v]) => k + " " + v).join(", ") + ")";
  list.appendChild(head);

  // Roster v2 is the source of truth for display fields (16 pets: fixtures + staged
  // archetypes + pool). Fixture ids also resolve through FIXTURE_PETS as a fallback.
  const rosterPets = (bundle && bundle.roster && Array.isArray(bundle.roster.pets)) ? bundle.roster.pets : [];
  const findPet = (petId) => {
    const rp = rosterPets.find((p) => p.pet_id === petId);
    if (rp) return { ...rp.display, id: rp.pet_id };
    const fp = FIXTURE_PETS.find((p) => p.id === petId);
    return fp ? { ...fp } : null;
  };

  const ol = document.createElement("ol");
  for (const row of ranked) {
    const pet = findPet(row.pet_id);
    if (!pet) continue; // never happened in tests; skip rather than render undefined
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = "campaign.html#p=" + encodeProfileBase64Url(pet);
    link.textContent = pet.name + " — " + t("patron.weekly", { n: "RM" + row.weekly_amount });
    const reason = el("span", "muted");
    reason.textContent = " · " + row.fit_reason; // patronMatch output, verbatim
    li.append(link, reason);
    ol.appendChild(li);
  }
  list.appendChild(ol);
  $("patron-quiz-btn").textContent = t("patron.retake");
}

// ---------------- safety panel + bot burst ----------------

function wireBotBurstButton() {
  $("bot-burst-btn").addEventListener("click", () => {
    // Deterministic per click index: same sequence of bursts every page load.
    const startTs = Date.UTC(2026, 0, 1, 18, 30, 0) + burstHistory.length * 60_000;
    burstHistory.push({ startTs });
    rebuildTraffic();
    renderSafetyPanel(trafficEvents, $("safety-panel"));
  });
}

// ---------------- provenance badges + arm/note line ----------------

// Flat-v2 manifest keys per scored surface (real models/manifest.json shape).
const PROV_MANIFEST_KEYS = { urgency: "m1_urgency", appeal: "m2_appeal_rules", donor_response: "m3_donate_prob" };

function wireBadges(root) {
  for (const span of root.querySelectorAll("[data-prov]")) {
    const key = PROV_MANIFEST_KEYS[span.getAttribute("data-prov")];
    const entry = manifest && manifest[key] ? manifest[key] : null;
    renderProvenanceBadge(span, entry ? entry.pedigree : null);
  }
}

// Photo Lab honesty line: the shipped appeal arm + the Gate G1 failure note VERBATIM
// from the real manifest (m2_appeal_rules.note). Degrades to nothing when offline.
function renderArmLine() {
  const box = $("photo-lab-arm");
  if (!box) return;
  box.textContent = "";
  const entry = manifest && manifest.m2_appeal_rules ? manifest.m2_appeal_rules : null;
  if (!entry || !entry.arm) return; // no manifest -> no fabricated claims
  const head = el("p", "muted");
  head.innerHTML = "<strong>" + escapeHtml(t("photo_lab.arm_prefix")) + "</strong> " + escapeHtml(entry.arm);
  box.appendChild(head);
  if (entry.note) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Gate G1 note (verbatim, from manifest)";
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = entry.note; // artifact text, verbatim by design
    details.append(summary, p);
    box.appendChild(details);
  }
}

// ---------------- real starter-listings gallery ----------------
// Cards link to campaign.html#raw=<pet_id>; the campaign page resolves the listing
// from REAL_LISTINGS by id (never embed profile blobs in URLs). Every card carries
// the attribution credit required by the dataset license / host rulings.

function renderGallery() {
  renderGalleryGrid($("gallery-grid"));
}

// Exported seam for tools/check_site.mjs: renders the full gallery into any grid
// element under a stubbed document (Node-side DOM verification of credits/chips).
export function renderGalleryGrid(grid) {
  if (!grid) return; // section absent (e.g. older cached page) — degrade quietly
  grid.textContent = "";
  for (const listing of REAL_LISTINGS) {
    const d = listing.display || {};
    const name = d.name || t("gallery.unnamed");

    const card = el("a", "listing-card");
    // pet id only in the URL — never embed profile blobs (they live in REAL_LISTINGS)
    card.href = "campaign.html#raw=" + encodeURIComponent(listing.pet_id);
    card.setAttribute("aria-label", t("gallery.open_aria", { name }));

    const img = document.createElement("img");
    img.src = listing.photo;
    img.alt = name;
    img.loading = "lazy";
    img.width = 300;
    img.height = 225;
    card.appendChild(img);

    const nm = el("span", "listing-name");
    nm.textContent = name; // dataset text via textContent — no injection surface
    card.appendChild(nm);

    const chips = el("span", "chips");
    const chipTexts = [];
    if (d.species) {
      const key = "species." + String(d.species).toLowerCase();
      const label = t(key);
      chipTexts.push(label === key ? String(d.species) : label);
    }
    if (d.age_years != null) chipTexts.push(t("camp.age", { n: d.age_years }));
    else chipTexts.push(t("gallery.age_unknown"));
    chipTexts.push(d.breed_name || t("gallery.breed_unknown"));
    for (const text of chipTexts) {
      const chip = el("span", "listing-chip");
      chip.textContent = text;
      chips.appendChild(chip);
    }
    card.appendChild(chips);

    const credit = el("span", "credit-badge");
    credit.textContent = LISTING_CREDIT; // verbatim attribution (manifest credit_line), every card
    card.appendChild(credit);

    grid.appendChild(card);
  }
}

// ---------------- helpers ----------------

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Import-safe in Node (tools/check_site.mjs): only boot in a real page.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  init();
}