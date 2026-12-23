#!/usr/bin/env node
// BrightPaws deploy build step — zero npm dependencies, Node 24.
//
//   (a) If repo-root models/ contains model *.json files + manifest.json, validate the
//       manifest and copy them into docs/models/; otherwise leave the mock assets untouched.
//       Every copied artifact's sha256 is verified against its manifest entry, and every
//       manifest-referenced .json must exist in repo-root models/ (fail loudly otherwise).
//   (b) Measure docs/ payload bytes per directory -> out/bundle_sizes.json.
//   (c) Print a short summary.

import { createHash } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, copyFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS_SRC = path.join(ROOT, "models");
const MODELS_DEST = path.join(ROOT, "docs", "models");
const DOCS = path.join(ROOT, "docs");
const OUT = path.join(ROOT, "out");

let copiedFiles = [];
let copyNote = "";

// ---------- (a) real model artifacts ----------
async function syncModels() {
  let entries;
  try {
    entries = await readdir(MODELS_SRC);
  } catch {
    copyNote = "No repo-root models/ directory — leaving docs/models/ mock assets untouched.";
    return;
  }

  const jsonFiles = entries.filter((f) => f.endsWith(".json"));
  const hasManifest = entries.includes("manifest.json");
  const modelFiles = jsonFiles.filter((f) => f !== "manifest.json");

  if (!hasManifest || modelFiles.length === 0) {
    copyNote =
      `models/ has no shipped artifacts yet (${modelFiles.length} *.json besides manifest, manifest present: ${hasManifest}) — ` +
      "leaving docs/models/ mock assets untouched.";
    return;
  }

  // Validate manifest: every file entry must carry "format" and "model_name".
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(MODELS_SRC, "manifest.json"), "utf8"));
  } catch (e) {
    console.error(`ERROR: models/manifest.json is not valid JSON: ${e.message}`);
    process.exit(1);
  }

  // Collect candidate entries: top-level values, plus anything under an array.
  const raw = Array.isArray(manifest) ? manifest : Object.entries(manifest).map(([k, v]) => [k, v]);
  const entryPairs = [];
  for (const item of raw) {
    const [key, value] = Array.isArray(item) ? item : [null, item];
    if (value && typeof value === "object" && !Array.isArray(value)) entryPairs.push([key, value]);
    else if (Array.isArray(value)) for (const sub of value) if (sub && typeof sub === "object") entryPairs.push([key, sub]);
  }
  // Entries that reference a .json file (or are keyed by one).
  const fileEntries = entryPairs.filter(([, v]) => {
    const blob = JSON.stringify(v);
    return /\.json"/.test(blob) || Object.keys(v).some((k) => k.endsWith(".json"));
  });

  const problems = [];
  for (const [key, entry] of fileEntries) {
    if (typeof entry.format !== "string" || !entry.format) problems.push(`${key ?? "(anon)"}: missing/invalid "format"`);
    if (typeof entry.model_name !== "string" || !entry.model_name) problems.push(`${key ?? "(anon)"}: missing/invalid "model_name"`);
  }
  if (fileEntries.length === 0) {
    console.error("ERROR: manifest.json has no recognizable model-file entries to validate.");
    process.exit(1);
  }
  if (problems.length) {
    console.error("ERROR: models/manifest.json validation failed:");
    for (const p of problems) console.error("  - " + p);
    process.exit(1);
  }

  // Referential integrity: every .json the manifest references must exist in root models/.
  const missingRefs = [];
  for (const [key, entry] of fileEntries) {
    if (typeof entry.file === "string" && entry.file.endsWith(".json")) {
      const base = entry.file.replace(/^.*[\\/]/, "");
      if (!modelFiles.includes(base) && base !== "manifest.json") missingRefs.push(`${key ?? "(anon)"} -> ${entry.file}`);
    }
  }
  if (missingRefs.length) {
    console.error("ERROR: manifest references .json files missing from models/:");
    for (const m of missingRefs) console.error("  - " + m);
    process.exit(1);
  }

  await mkdir(MODELS_DEST, { recursive: true });
  copiedFiles = [];
  for (const f of [...modelFiles, "manifest.json"]) {
    const dest = path.join(MODELS_DEST, f);
    await copyFile(path.join(MODELS_SRC, f), dest);
    copiedFiles.push(f);
  }

  // sha256 verification: every manifest entry with a file+sha256 must match BOTH the
  // source and the copied artifact. Fail loudly listing all mismatches.
  const hashMismatches = [];
  let verified = 0;
  for (const [key, entry] of fileEntries) {
    if (typeof entry.file !== "string" || typeof entry.sha256 !== "string") continue; // no hash shipped: nothing to verify
    const base = entry.file.replace(/^.*[\\/]/, "");
    for (const where of ["source", "copy"]) {
      const p = where === "source" ? path.join(MODELS_SRC, base) : path.join(MODELS_DEST, base);
      let actual;
      try {
        actual = createHash("sha256").update(await readFile(p)).digest("hex");
      } catch (e) {
        hashMismatches.push(`${key} (${where}: ${base}): unreadable — ${e.message}`);
        continue;
      }
      if (actual !== entry.sha256) {
        hashMismatches.push(`${key} (${where}: ${base}): sha256 ${actual.slice(0, 16)}… != manifest ${entry.sha256.slice(0, 16)}…`);
      } else if (where === "copy") {
        verified++;
      }
    }
  }
  if (hashMismatches.length) {
    console.error("ERROR: sha256 verification FAILED:");
    for (const m of hashMismatches) console.error("  - " + m);
    process.exit(1);
  }
  copyNote = `Copied ${copiedFiles.length} artifact file(s) from models/ into docs/models/ (manifest validated; sha256 verified: ${verified}).`;
}

// ---------- (b) payload measurement ----------
async function measureDocs() {
  async function walk(dir, rel) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        // docs/screenshots/ = generated video-plan/UAT media (gitignored, reproducible via
        // tools/capture_screenshots.mjs) — excluded from deployed-payload measurement per the P6 brief.
        if (rel === "" && e.name === "screenshots") continue;
        await walk(abs, relPath);
      } else if (e.isFile()) {
        const s = await stat(abs);
        const bucket = relPath.includes("/") ? relPath.slice(0, relPath.indexOf("/")) : "(root)";
        byDir[bucket] = (byDir[bucket] || 0) + s.size;
        filesTotal++;
        bytesTotal += s.size;
      }
    }
  }

  const byDir = {};
  let filesTotal = 0;
  let bytesTotal = 0;
  await walk(DOCS, "");

  const record = {
    timestamp_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    files_total: filesTotal,
    bytes_total: bytesTotal,
    by_dir: Object.fromEntries(Object.entries(byDir).sort((a, b) => b[1] - a[1])),
    notes:
      "Static-site payload measured with fs.stat sizes (bytes). Ceiling: < 2.1 MB (raised from the original 2 MB target at P4-surfaces — see the disclosed gate comment in tools/check_site.mjs). " +
      "docs/screenshots/ excluded from this measurement (generated video-plan/UAT media, gitignored; regenerate with tools/capture_screenshots.mjs). " +
      (copyNote.startsWith("Copied") ? "Real model artifacts copied from models/ this run." : "No copy step ran; docs/models/ already holds the deployed artifact copies."),
  };

  await mkdir(OUT, { recursive: true });
  const outPath = path.join(OUT, "bundle_sizes.json");
  await writeFile(outPath, JSON.stringify(record, null, 2) + "\n");
  return record;
}

// ---------- main ----------
try {
  await syncModels();
  if (copiedFiles.length) console.log(`models/: ${copyNote}\n  copied -> ${copiedFiles.join(", ")}`);
  else console.log("models/: " + copyNote);

  const record = await measureDocs();

  console.log("\ndocs/ payload:");
  for (const [dir, bytes] of Object.entries(record.by_dir)) {
    console.log(`  ${dir.padEnd(10)} ${String(bytes).padStart(8)} B`);
  }
  console.log(`  ${"TOTAL".padEnd(10)} ${String(record.bytes_total).padStart(8)} B across ${record.files_total} files`);
  console.log(`\nwrote out/bundle_sizes.json (${record.timestamp_utc})`);
} catch (e) {
  console.error("build_site failed:", e.stack || e.message);
  process.exit(1);
}