#!/usr/bin/env node
// BrightPaws perf harness — zero npm dependencies, Node 24.
//
//   (a) Loads the REAL model bundle once from docs/models/ (via configureInference +
//       loadBundle) and measures its wall time.
//   (b) Runs N=300 measured scoring iterations of the full UI analysis pipeline —
//       scoreUrgency + scoreAppealWithBand(defaults + one override) + recommendTiers —
//       over profiles alternating fixture (mapped via profile_mapper/label_maps),
//       roster-v2, and real starter-listing entries.
//   (c) Reports per-scorer median/p90 (ms) plus pipeline totals to stdout and writes
//       out/writeup_values.json for the P6 writeup injection script:
//         {generated_utc, node_version, inference_ms_p50, inference_ms_p90,
//          load_bundle_ms, first_visit_mb, notes}
//       inference_ms_* are FULL-PIPELINE per-analysis totals (what a user feels when
//       clicking "Run AI analysis"); per-scorer breakdown is printed and stored under
//       an extra key. first_visit_mb = byte totals of docs/models + docs/js + docs/css
//       (raw), with a gzipped sibling figure, exactly as the writeup cost table frames it.
//
// Deterministic: fixed profile cycle, fixed override, no randomness. Run from repo root:
//   node tools/perf_harness.mjs

import { performance } from "node:perf_hooks";
import { readFile, stat, readdir, writeFile, mkdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const MODELS_DIR = path.join(DOCS, "models");
const OUT = path.join(ROOT, "out");

const N = 300;          // measured iterations (plus warmup, excluded)
const WARMUP = 40;      // JIT warmup iterations, not recorded

function median(sorted) {
  const n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}
function p90(sorted) {
  // nearest-rank; fine for n=300
  return sorted[Math.max(0, Math.ceil(0.9 * sorted.length) - 1)];
}

async function dirBytes(dir) {
  let raw = 0;
  let gz = 0;
  async function walk(d) {
    for (const ent of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { await walk(p); continue; }
      const buf = await readFile(p);
      raw += buf.length;
      gz += gzipSync(buf).length;
    }
  }
  await walk(dir);
  return { raw, gz };
}

async function main() {
  const api = await import(pathToFileURL(path.join(DOCS, "js", "inference_api.js")).href);
  const mapper = await import(pathToFileURL(path.join(DOCS, "js", "profile_mapper.js")).href);
  const { FIXTURE_PETS } = await import(pathToFileURL(path.join(DOCS, "js", "data.js")).href);
  const { REAL_LISTINGS } = await import(pathToFileURL(path.join(DOCS, "js", "real_listings.js")).href);

  // ---- (a) bundle load, timed ----
  api.configureInference({ basePath: MODELS_DIR });
  let t0 = performance.now();
  const bundle = await api.loadBundle();
  const loadBundleMs = performance.now() - t0;
  if (!bundle || bundle.fallback === true) {
    console.error("STOP: real bundle failed to load from docs/models — run tools/build_site.mjs first.");
    process.exit(2);
  }

  // ---- profile pools: fixture (mapped), roster-v2, real listings ----
  const maps = await mapper.loadLabelMaps(MODELS_DIR);
  const fixturePool = FIXTURE_PETS.map((p) => mapper.friendlyToRaw(p, maps).raw);
  const rosterPool = (bundle.roster && bundle.roster.pets) || [];
  const listingPool = REAL_LISTINGS.map((l) => l.raw);
  if (!fixturePool.length || !rosterPool.length || !listingPool.length) {
    console.error("STOP: profile pool empty — fixture/roster/listing inputs missing.");
    process.exit(2);
  }

  const OVERRIDE = { Blur: 1 }; // one non-default photo flag, fixed for determinism
  const times = { urgency: [], appeal: [], tiers: [], pipeline: [] };

  function runOnce(profile) {
    let t = performance.now();
    const u = api.scoreUrgency(bundle, profile);
    let dt = performance.now() - t;
    times.urgency.push(dt);

    t = performance.now();
    const a = api.scoreAppealWithBand(profile, OVERRIDE);
    dt = performance.now() - t;
    times.appeal.push(dt);

    t = performance.now();
    const tiers = api.recommendTiers(bundle, profile);
    dt = performance.now() - t;
    times.tiers.push(dt);

    // sanity (cheap): outputs well-formed on every measured call
    if (!(u.score >= 0 && u.score <= 1) || a.tips.length !== 3 || tiers.length !== 3) {
      console.error("STOP: scorer output out of contract during perf run.");
      process.exit(2);
    }
    return dt; // last segment; pipeline total accumulated by caller below
  }

  function profileAt(i) {
    const pools = [fixturePool, rosterPool, listingPool];
    const pool = pools[i % 3];
    return pool[Math.floor(i / 3) % pool.length];
  }

  // ---- warmup (JIT) then measured iterations ----
  for (let i = 0; i < WARMUP; i++) {
    const p = profileAt(i);
    api.scoreUrgency(bundle, p);
    api.scoreAppealWithBand(p, OVERRIDE);
    api.recommendTiers(bundle, p);
  }
  for (let i = 0; i < N; i++) {
    const p = profileAt(i);
    const t = performance.now();
    runOnce(p);
    times.pipeline.push(performance.now() - t);
  }

  // ---- (c) report ----
  const stats = {};
  for (const k of Object.keys(times)) {
    const sorted = [...times[k]].sort((x, y) => x - y);
    stats[k] = { p50: +median(sorted).toFixed(4), p90: +p90(sorted).toFixed(4), min: +sorted[0].toFixed(4), max: +sorted[sorted.length - 1].toFixed(4) };
  }
  console.log(`perf_harness: node ${process.version} · N=${N} (+${WARMUP} warmup) · pools fixture=${fixturePool.length} roster=${rosterPool.length} listings=${listingPool.length}`);
  console.log(`loadBundle wall time: ${loadBundleMs.toFixed(1)} ms`);
  for (const k of Object.keys(stats)) {
    console.log(`  ${k.padEnd(9)} p50=${String(stats[k].p50).padStart(8)} ms  p90=${String(stats[k].p90).padStart(8)} ms  min=${stats[k].min}  max=${stats[k].max}`);
  }

  // first-visit bytes: docs/models + docs/js + docs/css (raw + gzipped)
  let firstRaw = 0;
  let firstGz = 0;
  for (const sub of ["models", "js", "css"]) {
    const b = await dirBytes(path.join(DOCS, sub));
    firstRaw += b.raw;
    firstGz += b.gz;
  }
  const firstVisitMb = +(firstRaw / 1e6).toFixed(3);

  const payload = {
    generated_utc: new Date().toISOString(),
    node_version: process.version,
    inference_ms_p50: stats.pipeline.p50,
    inference_ms_p90: stats.pipeline.p90,
    load_bundle_ms: +loadBundleMs.toFixed(1),
    first_visit_mb: firstVisitMb,
    notes: "Node 24 desktop reference; phone-class measurement pending manual browser test",
    // extra context keys (additive; P6 injection reads the canonical keys above)
    per_scorer_ms: { urgency: stats.urgency, appeal: stats.appeal, tiers: stats.tiers },
    first_visit_bytes_raw: firstRaw,
    first_visit_bytes_gzip: firstGz,
    iterations: N,
    warmup_iterations: WARMUP,
    profile_override: OVERRIDE,
  };

  await mkdir(OUT, { recursive: true });
  const outPath = path.join(OUT, "writeup_values.json");
  await writeFile(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`wrote ${path.relative(ROOT, outPath)} · first_visit_mb=${firstVisitMb} (raw ${firstRaw} B; gzipped ${firstGz} B)`);

  // touch-check the other allowlisted output so a stale file is obvious
  const bs = await stat(path.join(OUT, "bundle_sizes.json")).catch(() => null);
  if (!bs) console.log("NOTE: out/bundle_sizes.json missing — run tools/build_site.mjs");
}

main().catch((e) => {
  console.error("perf_harness failed:", e);
  process.exit(1);
});
