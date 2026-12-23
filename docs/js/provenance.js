// Provenance badges + humility panel (Revision 2 differentiators B & G1).

import { t } from "./i18n.js";
// Badges cite the loaded manifest's per-model "pedigree" object; the humility
// panel renders the manifest's "blind_spots" strings. DOM-safe in Node: all
// rendering functions guard on `document`.

const REQUIRED_PEDIGREE_KEYS = ["dataset", "rows", "cv_scheme", "primary_metric", "value", "trust_tier"];

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// pedigree = manifest.models.<name>.pedigree (or the mock bundle's equivalent).
// Renders a small hover-badge inside `el` and returns its text content.
export function renderProvenanceBadge(el, pedigree) {
  if (!el || typeof document === "undefined") return "";
  const missing = REQUIRED_PEDIGREE_KEYS.filter((k) => !(k in (pedigree || {})));
  el.textContent = "";

  const badge = document.createElement("span");
  badge.className = "prov-badge";
  badge.tabIndex = 0;

  if (missing.length) {
    badge.classList.add("prov-missing");
    badge.title = t("prov.badge_missing") + ": " + missing.join(", ");
    badge.textContent = t("prov.badge_missing");
    el.appendChild(badge);
    return badge.textContent;
  }

  const short = `${pedigree.primary_metric} ${pedigree.value} · ${pedigree.trust_tier}`;
  badge.textContent = "ⓘ " + short;
  badge.title =
    t("prov.lbl_dataset") + ": " + pedigree.dataset + "\n" +
    t("prov.lbl_rows") + ": " + pedigree.rows + "\n" +
    t("prov.lbl_cv") + ": " + pedigree.cv_scheme + "\n" +
    pedigree.primary_metric + ": " + pedigree.value + "\n" +
    t("prov.lbl_tier") + ": " + pedigree.trust_tier;
  el.appendChild(badge);
  return badge.textContent;
}

// Convenience: attach badges to every element matching selector inside root,
// each citing a flat-v2 manifest entry's pedigree (manifest[modelKey].pedigree).
export function renderManifestBadges(root, manifest, modelKey) {
  if (!root || typeof document === "undefined") return [];
  const entry = manifest && manifest[modelKey];
  const pedigree = entry ? entry.pedigree : undefined;
  const out = [];
  for (const el of root.querySelectorAll("[data-provenance]")) {
    out.push(renderProvenanceBadge(el, pedigree));
  }
  return out;
}

// Humility panel: renders the full manifest.blind_spots array (real entries include
// threshold miss-rates, over-firing rates, validation gaps, synthetic-layer framing,
// and amount-model degradation). Conditional m4 "SIMULATED logs" framing is rendered
// ONLY when present in the artifacts (currently absent -> nothing fabricated).
export function renderHumilityPanel(el, manifest) {
  if (!el || typeof document === "undefined") return;
  const spots = (manifest && Array.isArray(manifest.blind_spots)) ? [...manifest.blind_spots] : [];
  el.textContent = "";

  const h2 = document.createElement("h2");
  h2.textContent = t("prov.humility_title");
  el.appendChild(h2);

  if (!spots.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = t("prov.humility_empty");
    el.appendChild(p);
    return;
  }

  const ul = document.createElement("ul");
  for (const spot of spots) {
    const li = document.createElement("li");
    li.textContent = spot;
    ul.appendChild(li);
  }
  el.appendChild(ul);
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent = t("prov.humility_note");
  el.appendChild(note);

  // Conditional M4 framing: rendered verbatim only if the artifacts ship it.
  const m4 = manifest && (manifest.m4_simulated_logs || manifest.bot_filter_simulated);
  if (m4 && typeof m4.note === "string" && m4.note.trim()) {
    const det = document.createElement("details");
    const sum = document.createElement("summary");
    sum.textContent = "M4 bot-filter framing (simulated logs)";
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = m4.note;
    det.append(sum, p);
    el.appendChild(det);
  }
}

export { escapeHtml };