// Rescuer view wiring: pet profile form -> mock inference -> results panel.

import { FIXTURE_PETS, encodeProfileBase64Url } from "./data.js";
import { loadBundle, scoreUrgency, scoreAppeal, recommendTiers } from "./app.js";
import { generateTrafficEvents, renderSafetyPanel } from "./bots.js";

const $ = (id) => document.getElementById(id);

let bundle = null;
let currentProfile = null;

async function init() {
  bundle = await loadBundle();
  bindForm();
  bindDemoButton();
  renderSafetyPanel(generateTrafficEvents(48), $("safety-panel"));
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

function bindForm() {
  $("pet-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    runAnalysis();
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

  // Urgency block
  const pct = Math.round(urgency.score * 100);
  const reasonsHtml = urgency.reasons.map((r) => "<li>" + escapeHtml(r) + "</li>").join("");
  $("urgency-card").innerHTML =
    '<h2>Urgency score</h2>' +
    '<div class="score-row"><span class="score-big">' + urgency.score.toFixed(3) + '</span>' +
    '<span class="muted">' + pct + '% of the way to “act now” (0–1 scale)</span></div>' +
    '<ul class="reason-list">' + reasonsHtml + "</ul>";

  // Appeal block — exactly 3 tips
  const tipsHtml = appeal.tips.slice(0, 3).map((t) => "<li>" + escapeHtml(t) + "</li>").join("");
  $("appeal-card").innerHTML =
    '<h2>Appeal score</h2>' +
    '<div class="score-row"><span class="score-big">' + appeal.score + '</span><span class="muted">out of 100</span></div>' +
    '<p><strong>3 improvement tips:</strong></p><ol class="tips-list">' + tipsHtml + "</ol>";

  // Tier table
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
    "<h2>Recommended donation tiers</h2>" +
    '<table class="tiers"><thead><tr><th scope="col">Tier</th><th scope="col">Amount</th><th scope="col">P(donate)</th><th scope="col">Predicted funds</th></tr></thead><tbody>' +
    rows + "</tbody></table>";

  const publishBtn = $("publish");
  publishBtn.disabled = false;
  publishBtn.onclick = () => {
    const frag = "#p=" + encodeProfileBase64Url(currentProfile);
    window.location.href = "campaign.html" + frag;
  };

  $("results").hidden = false;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Import-safe in Node (tools/check_site.mjs): only boot in a real page.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  init();
}