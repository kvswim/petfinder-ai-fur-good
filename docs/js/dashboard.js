// Rescuer view wiring: pet profile form -> inference (v1 + v2 via app.js facade)
// -> results panel, triage card, Photo Lab, Patron Match, provenance badges,
// humility panel, and the safety panel with a deterministic bot-burst button.

import { FIXTURE_PETS, encodeProfileBase64Url } from "./data.js";
import {
  loadBundle, scoreUrgency, scoreAppeal, recommendTiers,
  scoreAppealWithBand, patronMatch, triage, quizArchetype,
  loadManifest, FALLBACK_MANIFEST,
} from "./app.js";
import { generateTrafficEvents, makeBotBurst, renderSafetyPanel } from "./bots.js";
import { PHOTO_FLAGS, DEFAULT_FLAG_STATES, QUIZ_QUESTIONS } from "./photo_lab.js";
import { renderProvenanceBadge, renderHumilityPanel } from "./provenance.js";

const $ = (id) => document.getElementById(id);

let bundle = null;
let manifest = FALLBACK_MANIFEST;
let currentProfile = null;
let trafficEvents = [];
let burstCount = 0;

async function init() {
  bundle = await loadBundle();
  manifest = await loadManifest(FALLBACK_MANIFEST);
  bindForm();
  bindDemoButton();
  trafficEvents = generateTrafficEvents(48);
  renderSafetyPanel(trafficEvents, $("safety-panel"));
  wireBotBurstButton();
  buildPhotoLab();
  wirePatronMatch();
  renderHumilityPanel($("humility-panel"), manifest);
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
    $("results").innerHTML = '<p class="notice">Please enter at least a pet name before running the analysis.</p>';
    return;
  }
  currentProfile = profile;

  const urgency = scoreUrgency(bundle, profile);
  const appeal = scoreAppeal(bundle, profile);
  const tiers = recommendTiers(bundle, profile);

  // Urgency block (with provenance badge)
  const pct = Math.round(urgency.score * 100);
  const reasonsHtml = urgency.reasons.map((r) => "<li>" + escapeHtml(r) + "</li>").join("");
  $("urgency-card").innerHTML =
    '<h2>Urgency score <span data-prov="urgency"></span></h2>' +
    '<div class="score-row"><span class="score-big">' + urgency.score.toFixed(3) + '</span>' +
    '<span class="muted">' + pct + '% of the way to “act now” (0–1 scale)</span></div>' +
    '<ul class="reason-list">' + reasonsHtml + "</ul>";

  // Appeal block — exactly 3 tips (with provenance badge)
  const tipsHtml = appeal.tips.slice(0, 3).map((t) => "<li>" + escapeHtml(t) + "</li>").join("");
  $("appeal-card").innerHTML =
    '<h2>Appeal score <span data-prov="appeal"></span></h2>' +
    '<div class="score-row"><span class="score-big">' + appeal.score + '</span><span class="muted">out of 100</span></div>' +
    '<p><strong>3 improvement tips:</strong></p><ol class="tips-list">' + tipsHtml + "</ol>";

  // Tier table (header carries the donor-model provenance badge)
  const rows = tiers
    .map(
      (t) =>
        "<tr><td>" + escapeHtml(t.tier_label) + " " + (t.recommended ? '<span class="badge">recommended</span>' : "") + "</td>" +
        "<td>$" + t.amount + "</td>" +
        "<td>" + Math.round(t.p_donate * 100) + "%</td>" +
        "<td>$" + t.range[0] + " – $" + t.range[1] + "</td></tr>"
    )
    .join("");
  $("tiers-card").innerHTML =
    "<h2>Recommended donation tiers <span data-prov=\"donor_response\"></span></h2>" +
    '<table class="tiers"><thead><tr><th scope="col">Tier</th><th scope="col">Amount</th><th scope="col">P(donate)</th><th scope="col">Predicted funds</th></tr></thead><tbody>' +
    rows + "</tbody></table>";

  wireBadges($("results"));
  renderTriage(profile);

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
  const t = triage(profile);
  const codesHtml = t.reason_codes.map((c) => "<li>" + escapeHtml(c) + "</li>").join("");
  const costNote =
    t.intervention === "visibility-only"
      ? '<p class="ok-text">Cost RM0 — visibility boost only. No donor money is spent on this campaign.</p>'
      : "";
  $("triage-card").innerHTML =
    "<h2>Triage decision</h2>" +
    '<p class="score-row"><span class="badge intervention-' + escapeHtml(t.intervention) + '">' + escapeHtml(t.intervention) + "</span></p>" +
    '<ul class="reason-list">' + codesHtml + "</ul>" + costNote;
  $("triage-card").hidden = false;
}

// ---------------- Photo Lab (v2) ----------------

function photoLabProfile() {
  const p = collectProfile();
  return p.name ? p : FIXTURE_PETS[0]; // Luna placeholder until the form has a name
}

function photoLabOverrides() {
  const overrides = {};
  for (const cb of document.querySelectorAll('input[name="pflags"]')) {
    const on = cb.checked ? 1 : 0;
    if (on !== DEFAULT_FLAG_STATES[cb.value]) overrides[cb.value] = on;
  }
  return overrides;
}

function buildPhotoLab() {
  const wrap = $("photo-lab-flags");
  wrap.textContent = "";
  for (const flag of PHOTO_FLAGS) {
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.name = "pflags";
    cb.value = flag;
    cb.checked = DEFAULT_FLAG_STATES[flag] === 1;
    cb.addEventListener("change", renderPhotoLab);
    label.append(cb, document.createTextNode(" " + flag));
    wrap.appendChild(label);
  }
  renderPhotoLab();
}

function renderPhotoLab() {
  const profile = photoLabProfile();
  const overrides = photoLabOverrides();
  const res = scoreAppealWithBand(profile, overrides);
  $("photo-lab-result").innerHTML =
    '<div class="score-row"><span class="score-big">' + res.score + '</span>' +
    '<span class="muted">band [' + res.band[0] + ", " + res.band[1] + "] · " +
    Object.keys(overrides).length + " flag(s) pinned</span></div>" +
    '<svg class="sparkline" viewBox="0 0 320 46" role="img" aria-label="Appeal ' + res.score + ' with band ' + res.band[0] + " to " + res.band[1] + '">' +
    sparkBandSvg(res) +
    "</svg>" +
    '<ol class="tips-list">' + res.tips.map((t) => "<li>" + escapeHtml(t) + "</li>").join("") + "</ol>";
  if (!collectProfile().name) {
    $("photo-lab-hint").textContent = "Showing Luna's demo profile — fill the form above to scrub your own pet.";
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
  backdrop.setAttribute("aria-label", "Giving-style quiz");
  const modal = el("div", "modal");

  const h3 = document.createElement("h3");
  h3.textContent = "Giving-style quiz (5 questions)";
  const note = el("p", "muted");
  note.textContent = "Deterministic persona mapping — your answers are not stored or sent anywhere.";
  modal.append(h3, note);

  const form = el("form", "");
  QUIZ_QUESTIONS.forEach((question, qi) => {
    const fs = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = (qi + 1) + ". " + question.q;
    fs.appendChild(legend);
    question.choices.forEach((choice, ci) => {
      const label = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "quiz-" + qi;
      radio.value = String(ci);
      if (ci === 0) radio.required = true;
      label.append(radio, document.createTextNode(" " + choice.label));
      fs.appendChild(label);
    });
    form.appendChild(fs);
  });

  const btnRow = el("div", "modal-btn-row");
  const submit = el("button", "btn");
  submit.type = "submit";
  submit.textContent = "See my matches";
  const cancel = el("button", "btn secondary");
  cancel.type = "button";
  cancel.textContent = "Cancel";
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
  const ranked = patronMatch(bundle, persona);
  const list = $("patron-results");
  list.textContent = "";

  const head = el("p", "");
  head.innerHTML = "<strong>Persona:</strong> " + escapeHtml(persona.archetype) +
    " (" + Object.entries(persona.weights).map(([k, v]) => k + " " + v).join(", ") + ")";
  list.appendChild(head);

  const ol = document.createElement("ol");
  for (const row of ranked) {
    const pet = FIXTURE_PETS.find((p) => p.id === row.pet_id);
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = "campaign.html#p=" + encodeProfileBase64Url(pet);
    link.textContent = pet.name + " — $" + row.weekly_amount + "/week";
    const reason = el("span", "muted");
    reason.textContent = " · " + row.fit_reason;
    li.append(link, reason);
    ol.appendChild(li);
  }
  list.appendChild(ol);
  $("patron-quiz-btn").textContent = "Retake the quiz";
}

// ---------------- safety panel + bot burst ----------------

function wireBotBurstButton() {
  $("bot-burst-btn").addEventListener("click", () => {
    // Deterministic per click index: same sequence of bursts every page load.
    const startTs = Date.UTC(2026, 0, 1, 18, 30, 0) + burstCount * 60_000;
    trafficEvents = trafficEvents.concat(makeBotBurst("s-burst-demo", startTs, 12));
    burstCount++;
    renderSafetyPanel(trafficEvents, $("safety-panel"));
  });
}

// ---------------- provenance badges ----------------

function wireBadges(root) {
  const map = { urgency: "urgency", appeal: "appeal", donor_response: "donor_response" };
  for (const span of root.querySelectorAll("[data-prov]")) {
    const key = map[span.getAttribute("data-prov")];
    const pedigree = manifest && manifest.models && manifest.models[key] ? manifest.models[key].pedigree : null;
    renderProvenanceBadge(span, pedigree);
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