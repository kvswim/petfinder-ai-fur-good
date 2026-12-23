// Donor home wiring: this browser's pledge receipts + streak (donors.js), and the
// resurface panel from the seeded synthetic demo donor sample ranked by the shipped
// churn model. All inference goes through the app.js facade; every panel degrades to
// an honest notice when its artifact or model export is missing — nothing fabricated.

import { myDonorId, getStreak, listPledges } from "./donors.js";
import { FIXTURE_PETS } from "./data.js";
import { REAL_LISTINGS } from "./real_listings.js";
import { loadBundle, scoreChurn, rankResurface } from "./app.js";
import { t, onLangChange } from "./i18n.js";

const $ = (id) => document.getElementById(id);

let bundle = null;
let resurface = null; // {rows, total, pedigree, bandNote} once loaded; null = unavailable

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

// Resolve a pledge's petId to a display name. Unknown ids render verbatim — never guessed.
function petName(petId) {
  const fp = FIXTURE_PETS.find((p) => p.id === petId);
  if (fp) return fp.name;
  const rl = REAL_LISTINGS.find((l) => l.pet_id === petId);
  if (rl && rl.display && rl.display.name) return rl.display.name;
  const pets = (bundle && bundle.roster && Array.isArray(bundle.roster.pets)) ? bundle.roster.pets : [];
  const rp = pets.find((p) => p.pet_id === petId);
  if (rp && rp.display && rp.display.name) return rp.display.name;
  return String(petId);
}

// ---------------- your giving: streak + receipts (localStorage only) ----------------

function renderGiving() {
  const streakHost = $("donor-streak");
  const receiptsHost = $("donor-receipts");
  if (!streakHost || !receiptsHost) return;
  streakHost.textContent = "";
  receiptsHost.textContent = "";

  const pledges = listPledges();
  const donorId = myDonorId();
  if (!pledges.length || !donorId) {
    const p = el("p", "notice");
    p.textContent = t("donor.no_pledges");
    streakHost.appendChild(p);
    return;
  }

  const streak = getStreak(donorId);
  const line = el("p", "");
  line.textContent = t(streak === 1 ? "camp.streak_one" : "camp.streak_many", { id: donorId, n: streak });
  streakHost.appendChild(line);

  const h3 = document.createElement("h3");
  h3.textContent = t("donor.receipts_title");
  receiptsHost.appendChild(h3);

  const table = document.createElement("table");
  table.className = "tiers";
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const key of ["donor.col_date", "donor.col_pet", "donor.col_amount"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = t(key);
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const p of [...pledges].reverse()) { // newest first
    const tr = document.createElement("tr");
    const tdDate = document.createElement("td");
    tdDate.textContent = new Date(p.ts).toISOString().slice(0, 10); // UTC date — deterministic display
    const tdPet = document.createElement("td");
    tdPet.textContent = petName(p.petId);
    const tdAmt = document.createElement("td");
    tdAmt.textContent = "RM" + p.amount;
    tr.append(tdDate, tdPet, tdAmt);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  receiptsHost.appendChild(table);

  const sim = el("p", "muted");
  sim.textContent = t("donor.sim_chip"); // every row above is a simulated pledge
  receiptsHost.appendChild(sim);
}

// ---------------- resurface panel (shipped churn model, seeded synthetic sample) --------

// Exported seam for tools/check_site.mjs: renders ranked rows into any host under a
// stubbed document. Row order === rankResurface output order (the ordering contract).
export function renderResurfaceRows(host, rows) {
  if (!host || !Array.isArray(rows)) return;
  const table = document.createElement("table");
  table.className = "tiers resurface-table";
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const key of ["donor.col_donor", "donor.col_risk", "donor.col_ask", "donor.col_reason"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = t(key);
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const r of rows) {
    const tr = document.createElement("tr");
    const tdId = document.createElement("td");
    tdId.textContent = String(r.donor_id); // verbatim donor id from the ranked output
    const tdRisk = document.createElement("td");
    tdRisk.textContent = Number(r.churn_risk).toFixed(3);
    const tdAsk = document.createElement("td");
    const amt = el("span", "ask-amt");
    amt.textContent = "RM" + r.suggested_ask_rm;
    const heuristic = el("span", "badge");
    heuristic.textContent = t("donor.ask_heuristic"); // ask provenance labeled, never bare
    tdAsk.append(amt, heuristic); // spacing via CSS gap — no text nodes (stub-safe)
    const tdReason = document.createElement("td");
    tdReason.className = "reason-cell";
    tdReason.textContent = String(r.reason); // model string, verbatim by design
    tr.append(tdId, tdRisk, tdAsk, tdReason);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  host.appendChild(table);
}

function renderResurfacePanel(host) {
  if (!host) return;
  host.textContent = "";
  const desc = $("donor-resurface-desc");
  if (!resurface) {
    if (desc) desc.textContent = "";
    const p = el("p", "notice");
    p.textContent = t("donor.resurface_unavailable"); // honest degrade; no fake rows
    host.appendChild(p);
    return;
  }
  if (desc) desc.textContent = t("donor.resurface_desc", { top: resurface.rows.length, n: resurface.total });
  renderResurfaceRows(host, resurface.rows);

  // Sample provenance + weak-signal honesty line: artifact text, verbatim, labeled.
  const prov = el("p", "muted");
  prov.textContent = t("donor.provenance_prefix") + " " + resurface.pedigree;
  host.appendChild(prov);
  if (resurface.bandNote) {
    const honesty = el("p", "muted");
    honesty.textContent = t("donor.honesty_prefix") + " " + resurface.bandNote;
    host.appendChild(honesty);
  }
}

async function loadResurface() {
  try {
    bundle = await loadBundle();
    // M3b exports exist only on the real inference path; mock builds degrade honestly.
    if (typeof rankResurface !== "function" || typeof scoreChurn !== "function") return;
    const res = await fetch(new URL("models/demo_donor_sample.json", document.baseURI));
    if (!res.ok) return;
    const sample = await res.json();
    if (sample.format !== "demo-donor-sample-v1" || !Array.isArray(sample.donors) || !sample.donors.length) return;
    const ranked = rankResurface(bundle, sample.donors);
    const top = ranked.slice(0, 10);
    let bandNote = "";
    const first = sample.donors.find((d) => d.donor_id === top[0].donor_id);
    if (first) bandNote = scoreChurn(bundle, first).band_note; // model-level string; identical for every row
    resurface = { rows: top, total: ranked.length, pedigree: String(sample.pedigree_note || ""), bandNote };
  } catch {
    resurface = null; // offline/corrupt/missing artifact — the panel says so
  }
}

async function init() {
  renderGiving();
  await loadResurface();
  renderResurfacePanel($("donor-resurface-host"));
  onLangChange(() => {
    renderGiving();
    renderResurfacePanel($("donor-resurface-host"));
  });
}

// Import-safe in Node (tools/check_site.mjs): only boot in a real page.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  init();
}