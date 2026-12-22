#!/usr/bin/env node
// BrightPaws static-site checker — Node 24, zero npm dependencies.
//
//   node tools/check_site.mjs                # local server on 127.0.0.1:8123 (repo root)
//   node tools/check_site.mjs --url <base>   # check a deployed URL instead of starting a server
//   node tools/check_site.mjs --logic-only   # skip page/asset fetching; run module imports + Luna fixture test
//
// Checks:
//   (a) every html/css/js/img/json asset referenced by the three pages returns HTTP 200
//   (b) each pure js module dynamically imports cleanly in Node (syntax + import-safety)
//   (c) Luna fixture logic test through the frozen inference API (score ranges, 3 tips, 3 tiers)
//   (d) PASS/FAIL table; non-zero exit on any failure.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const PAGES = ["index.html", "dashboard.html", "campaign.html"];
const PURE_MODULES = [
  "js/data.js",
  "js/mock_inference.js",
  "js/photo_lab.js",
  "js/provenance.js",
  "js/app.js", // imports the active inference impls via config flag (v1 + v2)
  "js/donors.js",
  "js/bots.js",
  "js/checkout.js",
];

// ---- args ----
const argv = process.argv.slice(2);
function argVal(name) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}
const LOGIC_ONLY = argv.includes("--logic-only");
const URL_BASE = argVal("--url"); // e.g. https://user.github.io/repo — serves docs/ at root

if (URL_BASE && !/^https?:\/\//.test(URL_BASE)) {
  console.error(`--url must be an http(s) base URL, got: ${URL_BASE}`);
  process.exit(2);
}

const results = []; // {name, ok, detail}
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`[${mark}] ${name}${detail ? " — " + detail : ""}`);
}

// ---------- static server (serves repo root) ----------
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
        let filePath = path.normalize(path.join(ROOT, urlPath));
        if (!filePath.startsWith(ROOT)) {
          res.writeHead(403).end("forbidden");
          return;
        }
        if (existsSync(filePath) && (await stat(filePath)).isDirectory()) {
          filePath = path.join(filePath, "index.html");
        }
        const buf = await readFile(filePath); // throws -> 404 below
        res.writeHead(200, { "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
        res.end(buf);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      }
    });
    server.once("error", reject);
    server.listen(8123, "127.0.0.1", () => resolve(server));
  });
}
// ---------- asset discovery ----------
async function fetchText(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.text();
}

// Collect every local asset URL referenced (recursively through js/css) from a page.
async function collectAssets(baseUrl, visited = new Set()) {
  const html = await fetchText(baseUrl);
  const queue = [baseUrl];
  while (queue.length) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    let text;
    try {
      text = await fetchText(current);
    } catch {
      continue; // recorded by the 200-check pass instead
    }
    const baseDir = new URL(".", current);
    const refs = new Set();
    if (current.endsWith(".html")) {
      for (const m of text.matchAll(/(?:src|href)\s*=\s*["']([^"'#?]+)["']/g)) refs.add(m[1]);
    } else if (/\.(js|mjs)$/.test(current)) {
      for (const m of text.matchAll(/(?:import\s+(?:[\w*{}\s,]*from\s*)?|import\()\s*["'](\.[^"']+)["']/g)) refs.add(m[1]);
    } else if (current.endsWith(".css")) {
      for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.add(m[1]);
    }
    for (const ref of refs) {
      if (/^(https?:)?\/\//.test(ref) || ref.startsWith("data:") || ref.startsWith("mailto:")) continue;
      const abs = new URL(ref, baseDir);
      if (abs.origin !== new URL(baseUrl).origin) continue; // same-origin only by design
      queue.push(abs.href);
    }
  }
  return [...visited];
}

// ---------- checks ----------
async function checkAssets(pageUrls) {
  const all = new Set();
  for (const p of pageUrls) {
    try {
      const assets = await collectAssets(p);
      for (const a of assets) all.add(a);
    } catch (e) {
      record(`page ${path.basename(new URL(p).pathname)} reachable`, false, e.message);
    }
  }
  let okCount = 0;
  const failures = [];
  for (const url of [...all].sort()) {
    try {
      const r = await fetch(url, { method: "GET" });
      if (r.status === 200) okCount++;
      else failures.push(`${url} -> ${r.status}`);
    } catch (e) {
      failures.push(`${url} -> ${e.message}`);
    }
  }
  record(`all referenced assets return 200 (${okCount}/${all.size})`, failures.length === 0, failures.join("; "));
}

async function checkModuleImports() {
  for (const mod of PURE_MODULES) {
    const abs = path.join(DOCS, mod);
    try {
      await import(pathToFileURL(abs).href);
      record(`module imports cleanly: ${mod}`, true);
    } catch (e) {
      record(`module imports cleanly: ${mod}`, false, e.message.split("\n")[0]);
    }
  }
}

async function checkLunaFixture() {
  const dataUrl = pathToFileURL(path.join(DOCS, "js", "data.js")).href;
  const implUrl = pathToFileURL(path.join(DOCS, "js", "mock_inference.js")).href;
  try {
    const { FIXTURE_PETS } = await import(dataUrl);
    const impl = await import(implUrl);
    const luna = FIXTURE_PETS.find((p) => p.id === "luna");
    if (!luna) throw new Error("luna fixture missing from data.js");

    // Fixture shape exactly as the test contract requires.
    const expected = {
      id: "luna", name: "Luna", species: "cat", age_years: 6,
      breed: "Domestic Shorthair", colors: ["brown", "white"], gender: "female",
      description: "Luna is a calm 6-year-old Domestic Shorthair...", photo: "img/luna.svg",
    };
    for (const [k, v] of Object.entries(expected)) {
      const got = JSON.stringify(luna[k]);
      if (got !== JSON.stringify(v)) throw new Error(`fixture.${k} is ${got}, expected ${JSON.stringify(v)}`);
    }

    const bundle = await impl.loadBundle();
    if (!bundle || typeof bundle !== "object") throw new Error("loadBundle() did not resolve an object");

    // Determinism: same input twice -> same output.
    const u1 = impl.scoreUrgency(bundle, luna);
    const u2 = impl.scoreUrgency(bundle, luna);
    if (JSON.stringify(u1) !== JSON.stringify(u2)) throw new Error("scoreUrgency not deterministic");

    record(
      "scoreUrgency: score in [0,1] with reason codes",
      Number.isFinite(u1.score) && u1.score >= 0 && u1.score <= 1 && Array.isArray(u1.reasons) && u1.reasons.length > 0 && u1.reasons.every((r) => typeof r === "string"),
      `score=${u1.score}, reasons=${u1.reasons.length}`
    );

    const a = impl.scoreAppeal(bundle, luna);
    record(
      "scoreAppeal: score 0..100 with exactly 3 tips",
      Number.isFinite(a.score) && a.score >= 0 && a.score <= 100 && Array.isArray(a.tips) && a.tips.length === 3 && a.tips.every((t) => typeof t === "string" && t.length > 0),
      `score=${a.score}, tips=${a.tips.length}`
    );

    const tiers = impl.recommendTiers(bundle, luna);
    let tiersOk = Array.isArray(tiers) && tiers.length === 3;
    let detail = `tiers=${Array.isArray(tiers) ? tiers.length : "n/a"}`;
    if (tiersOk) {
      for (const t of tiers) {
        const rangeOk = Array.isArray(t.range) && t.range.length === 2 && Number.isFinite(t.range[0]) && Number.isFinite(t.range[1]) && t.range[0] <= t.range[1];
        const pOk = Number.isFinite(t.p_donate) && t.p_donate >= 0 && t.p_donate <= 1;
        if (!rangeOk || !pOk || typeof t.tier_label !== "string" || !Number.isFinite(t.amount)) {
          tiersOk = false;
          detail = `bad tier: ${JSON.stringify(t)}`;
          break;
        }
      }
      const recCount = tiers.filter((t) => t.recommended).length;
      if (recCount !== 1) { tiersOk = false; detail = `${recCount} recommended badges (want exactly 1)`; }
    }
    record("recommendTiers: 3 tiers, finite ranges, p_donate in [0,1], one recommended", tiersOk, detail);

    // Determinism across repeated calls for appeal + tiers too.
    const a2 = impl.scoreAppeal(bundle, luna);
    const t2 = impl.recommendTiers(bundle, luna);
    record(
      "inference deterministic (repeat calls identical)",
      JSON.stringify(a) === JSON.stringify(a2) && JSON.stringify(tiers) === JSON.stringify(t2)
    );
  } catch (e) {
    record("Luna fixture logic test", false, e.message);
  }
}

// ---------- Contract v2 checks (photo_lab.js mocks) ----------
async function checkContractV2() {
  try {
    const dataUrl = pathToFileURL(path.join(DOCS, "js", "data.js")).href;
    const labUrl = pathToFileURL(path.join(DOCS, "js", "photo_lab.js")).href;
    const provUrl = pathToFileURL(path.join(DOCS, "js", "provenance.js")).href;
    const { FIXTURE_PETS } = await import(dataUrl);
    const lab = await import(labUrl);
    const luna = FIXTURE_PETS.find((p) => p.id === "luna");

    // --- flag names reconciled against the real Pawpularity schema (out/schema_probe.md) ---
    const REAL_FLAGS = ["Subject Focus", "Eyes", "Face", "Near", "Action", "Accessory", "Group", "Collage", "Human", "Occlusion", "Info", "Blur"];
    record(
      "PHOTO_FLAGS matches real pawpularity columns (12, dataset order)",
      JSON.stringify([...lab.PHOTO_FLAGS]) === JSON.stringify(REAL_FLAGS),
      `n=${lab.PHOTO_FLAGS.length}`
    );

    // --- scoreAppealWithBand: determinism + band containment ---
    const overrides = { "Subject Focus": 0, Blur: 1 };
    const r1 = lab.scoreAppealWithBand(luna, overrides);
    const r2 = lab.scoreAppealWithBand(luna, overrides);
    record(
      "photoLab scoreAppealWithBand deterministic (same overrides twice)",
      JSON.stringify(r1) === JSON.stringify(r2),
      `score=${r1.score} band=[${r1.band}]`
    );
    const bandOk = [ {}, { "Subject Focus": 1 }, { Blur: 1 }, { Eyes: 1, Face: 1, Near: 1 }, overrides ]
      .every((ov) => {
        const r = lab.scoreAppealWithBand(luna, ov);
        return Number.isFinite(r.score) && r.band[0] <= r.score && r.score <= r.band[1];
      });
    record("photoLab band contains score across override sets", bandOk);

    // --- exactly 3 tips at all-flag extremes ---
    const allZero = Object.fromEntries(lab.PHOTO_FLAGS.map((f) => [f, 0]));
    const allOne = Object.fromEntries(lab.PHOTO_FLAGS.map((f) => [f, 1]));
    const tipCounts = [allZero, allOne].map((ov) => lab.scoreAppealWithBand(luna, ov).tips.length);
    record("photoLab exactly 3 tips at all-0 and all-1 extremes", tipCounts[0] === 3 && tipCounts[1] === 3, `counts=${tipCounts.join(",")}`);

    // --- triage: visibility-only for cute/strong/calm, fundraise for severe ---
    const cute = {
      id: "cute-test", name: "Button", species: "dog", age_years: 2, breed: "Corgi Mix",
      colors: ["brown", "white", "black"], gender: "male", photo: "img/mochi.svg",
      description: "Button is a bright 2-year-old Corgi mix who loves the beach, fetches every single time, and greets every volunteer at the fence with total joy. His story raises plenty of funds already.",
    };
    const severe = {
      id: "severe-test", name: "Grizzles", species: "cat", age_years: 13, breed: "", colors: [],
      gender: "unknown", photo: null, description: "short",
    };
    const tCute = lab.triage(cute);
    const tSevere = lab.triage(severe);
    record(
      "triage: cute high-appeal low-urgency profile -> visibility-only with RM0 reason code",
      tCute.intervention === "visibility-only" && tCute.reason_codes.some((c) => /RM0|do not spend donor money/i.test(c)),
      `intervention=${tCute.intervention}`
    );
    record(
      "triage: severe profile -> fundraise",
      tSevere.intervention === "fundraise",
      `intervention=${tSevere.intervention}, codes=${tSevere.reason_codes.length}`
    );

    // --- patronMatch: deterministic, sane weekly_amount, all pets ranked ---
    const persona = { archetype: "Test Persona", weights: { social: 0.25, causal: 0.25, recurring: 0.25, oneoff: 0.25 } };
    const m1 = lab.patronMatch(null, persona);
    const m2 = lab.patronMatch(null, persona);
    const sane = m1.every((r) => Number.isFinite(r.weekly_amount) && r.weekly_amount >= 1 && r.weekly_amount <= 50 && typeof r.fit_reason === "string" && r.fit_reason.length > 0);
    record(
      "patronMatch deterministic with sane weekly_amount and fit reasons",
      JSON.stringify(m1) === JSON.stringify(m2) && sane && m1.length === FIXTURE_PETS.length,
      `n=${m1.length}, amounts=[${m1.map((r) => r.weekly_amount).join(",")}]`
    );

    // Invalid personas must throw (contract guard), deterministically.
    let threw = false;
    try { lab.patronMatch(null, { archetype: "x", weights: { social: 2, causal: 0, recurring: 0, oneoff: 0 } }); } catch { threw = true; }
    record("patronMatch rejects out-of-range persona weights", threw);

    // --- provenance badge renders non-empty text (minimal DOM stub, no deps) ---
    const prov = await import(provUrl);
    const savedDoc = globalThis.document;
    try {
      const makeEl = () => ({
        children: [], className: "", title: "", tabIndex: 0, _text: "",
        classList: { classes: new Set(), add(c) { this.classes.add(c); } },
        appendChild(child) { this.children.push(child); return child; },
        get textContent() { return this._text; },
        set textContent(v) { this._text = v; this.children.length = 0; },
      });
      globalThis.document = { createElement: () => makeEl() };
      const pedigree = {
        dataset: "petfinder-adoption-prediction", rows: 14993,
        cv_scheme: "StratifiedGroupKFold(5)", primary_metric: "ROC AUC", value: 0.78, trust_tier: "holdout",
      };
      const host = makeEl();
      const text = prov.renderProvenanceBadge(host, pedigree);
      record("provenance badge renders non-empty text with metric + tier", typeof text === "string" && text.length > 0 && /ROC AUC/.test(text) && /holdout/.test(text), `text="${text}"`);
      // Missing-pedigree path still renders (degrades, never throws).
      const host2 = makeEl();
      const t2 = prov.renderProvenanceBadge(host2, null);
      record("provenance badge degrades gracefully without pedigree", typeof t2 === "string" && t2.length > 0, `text="${t2}"`);
    } finally {
      if (savedDoc === undefined) delete globalThis.document;
      else globalThis.document = savedDoc;
    }

    // --- reconcile() strict-mode guard ---
    let recThrew = false;
    try { lab.reconcile(["Subject Focus", "Eyes"], true); } catch { recThrew = true; }
    const recOk = lab.reconcile([...lab.PHOTO_FLAGS], true).ok === true;
    record("photo_lab reconcile() strict guard throws on mismatch, accepts canonical list", recThrew && recOk);

    // --- manifest carries pedigree objects + blind spots (format-conformant) ---
    const manifest = JSON.parse(await readFile(path.join(DOCS, "models", "mock_manifest.json"), "utf8"));
    const keys = ["dataset", "rows", "cv_scheme", "primary_metric", "value", "trust_tier"];
    const pedOk = ["urgency", "appeal"].every((k) => {
      const ped = manifest.models?.[k]?.pedigree;
      return ped && keys.every((key) => key in ped);
    });
    record("mock_manifest has pedigree objects for urgency+appeal and blind_spots list", pedOk && Array.isArray(manifest.blind_spots) && manifest.blind_spots.length >= 2);
  } catch (e) {
    record("Contract v2 checks", false, e.message);
  }
}

// ---------- main ----------
let server = null;
try {
  let pageUrls;
  if (!LOGIC_ONLY) {
    if (URL_BASE) {
      const base = URL_BASE.replace(/\/+$/, "");
      pageUrls = PAGES.map((p) => `${base}/${p}`);
    } else {
      server = await startServer();
      const origin = "http://127.0.0.1:8123";
      pageUrls = PAGES.map((p) => `${origin}/docs/${p}`);
      record("static server listening on 127.0.0.1:8123", true);
    }
    await checkAssets(pageUrls);
  } else {
    console.log("(--logic-only: skipping page/asset fetch checks)");
  }

  await checkModuleImports();
  await checkLunaFixture();
  await checkContractV2();
} catch (e) {
  record("checker runtime", false, e.stack || e.message);
} finally {
  if (server) server.close();
}

const failed = results.filter((r) => !r.ok);
console.log("\n==== SUMMARY ====");
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? " | " + r.detail : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);