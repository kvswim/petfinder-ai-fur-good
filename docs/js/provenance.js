// Provenance badges + humility panel (Revision 2 differentiators B & G1).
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
    badge.title = "Provenance unavailable: missing " + missing.join(", ");
    badge.textContent = "provenance?";
    el.appendChild(badge);
    return badge.textContent;
  }

  const short = `${pedigree.primary_metric} ${pedigree.value} · ${pedigree.trust_tier}`;
  badge.textContent = "ⓘ " + short;
  badge.title =
    `dataset: ${pedigree.dataset}\n` +
    `rows: ${pedigree.rows}\n` +
    `cv scheme: ${pedigree.cv_scheme}\n` +
    `${pedigree.primary_metric}: ${pedigree.value}\n` +
    `trust tier: ${pedigree.trust_tier}`;
  el.appendChild(badge);
  return badge.textContent;
}

// Convenience: attach badges to every element matching selector inside root,
// each citing models[modelKey].pedigree from the loaded manifest.
export function renderManifestBadges(root, manifest, modelKey) {
  if (!root || typeof document === "undefined") return [];
  const pedigree = manifest && manifest.models && manifest.models[modelKey] && manifest.models[modelKey].pedigree;
  const out = [];
  for (const el of root.querySelectorAll("[data-provenance]")) {
    out.push(renderProvenanceBadge(el, pedigree));
  }
  return out;
}

// Humility panel: renders 2-3 known-blind-spot strings from manifest.blind_spots.
export function renderHumilityPanel(el, manifest) {
  if (!el || typeof document === "undefined") return;
  const spots = (manifest && Array.isArray(manifest.blind_spots)) ? manifest.blind_spots.slice(0, 3) : [];
  el.textContent = "";

  const h2 = document.createElement("h2");
  h2.textContent = "Model humility — known blind spots";
  el.appendChild(h2);

  if (!spots.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No blind-spot statistics shipped with this manifest yet.";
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
  note.innerHTML = "<small>Reported honestly per plan section 5 trust-tier rules; worst-miss numbers come from training metrics JSON.</small>";
  el.appendChild(note);
}

export { escapeHtml };