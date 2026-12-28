#!/usr/bin/env node
// BrightPaws GitHub Pages deploy automation — zero-dep Node 24, repo-local tools only.
//
//   node tools/deploy_pages.mjs              # --dry-run (default): local gates + planned network steps
//   node tools/deploy_pages.mjs --deploy     # real deploy; requires BRIGHTPAWS_GH_PAT env var (or --pat, discouraged)
//
// Token safety contract (hard requirements from the operator brief):
//   - The PAT is read ONLY from process.env.BRIGHTPAWS_GH_PAT or a --pat CLI argument.
//   - It is NEVER written to any file, git remote, commit, or log line: every error/echo path
//     runs through mask() before printing, and .git/config is grepped for the token after the
//     push with a loud failure if found.
//   - The push uses a one-shot URL (https://x-access-token:<pat>@github.com/...) that is never
//     stored; origin is then set/normalized to the credential-free HTTPS URL.
//
// Local gates (both modes, deploy re-runs them as its pre-push gate):
//   G-tree   working tree has NO tracked modifications (untracked files are listed but tolerated:
//            they can never enter the pushed commit set; anything else fails the gate)
//   G-audit  .venv python tools/audit_submission.py --skip-notebook exits 0 (secrets scan = hard gate)
//   G-site   node tools/check_site.mjs full mode exits 0
//   G-jekyll docs/.nojekyll exists (Jekyll processing on Pages would break asset serving)

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "kvswim";
const REPO = "petfinder-ai-fur-good";
const API = "https://api.github.com";
const HTTPS_REMOTE = `https://github.com/${OWNER}/${REPO}.git`;
const LIVE_URL = `https://${OWNER}.github.io/${REPO}/`;
const PY = path.join(ROOT, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

// ---- args / token ----
const argv = process.argv.slice(2);
const DEPLOY = argv.includes("--deploy");
const patIdx = argv.indexOf("--pat");
if (patIdx >= 0) {
  console.warn("[warn] --pat on the command line is visible to the process list and shell history; prefer BRIGHTPAWS_GH_PAT env var.");
}
const TOKEN = process.env.BRIGHTPAWS_GH_PAT || (patIdx >= 0 ? argv[patIdx + 1] : "") || "";
if (DEPLOY && !TOKEN) {
  console.error("REFUSED: --deploy requires the GitHub PAT in the BRIGHTPAWS_GH_PAT environment variable (or --pat <token>, discouraged).");
  console.error("Nothing was executed. Set it e.g. PowerShell: $env:BRIGHTPAWS_GH_PAT = 'ghp_...' ; then re-run.");
  process.exit(2);
}

const mask = (s) => String(s ?? "").split(TOKEN || "\u0000never").join("***REDACTED***");

function run(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", timeout: 900_000, maxBuffer: 64 * 1024 * 1024, ...opts });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: mask((e.stdout || "") + (e.stderr || "")), err: mask(e.message) };
  }
}

let gateFailures = 0;
function gate(name, ok, detail) {
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
  if (!ok) gateFailures++;
  return ok;
}

// ---- shared gates ----
function gateTree() {
  const r = run("git", ["status", "--porcelain"]);
  const lines = r.out.split("\n").map((l) => l.trim()).filter(Boolean);
  const trackedDirty = lines.filter((l) => !l.startsWith("??"));
  const untracked = lines.filter((l) => l.startsWith("??"));
  if (trackedDirty.length) {
    gate("tree: no tracked modifications", false, trackedDirty.join("; "));
    return;
  }
  gate(
    "tree: no tracked modifications",
    true,
    untracked.length ? `${untracked.length} untracked path(s) noted (cannot enter the pushed commit set): ${untracked.map((l) => l.slice(3)).join(", ")}` : "porcelain clean"
  );
}

function gateAudit(extraNote = "") {
  const r = run(PY, ["-X", "utf8", "tools/audit_submission.py", "--skip-notebook"]);
  const summary = (r.out.match(/== Summary:.*==/) || ["(no summary line)"])[0];
  gate(`audit --skip-notebook exits 0 (${summary})${extraNote}`, r.code === 0, `exit=${r.code}`);
  return r;
}

function gateChecker(args = [], note = "full mode") {
  const r = run("node", ["tools/check_site.mjs", ...args]);
  const summary = (r.out.match(/\d+\/\d+ checks passed/) || ["(no summary line)"])[0];
  gate(`check_site ${note} exits 0`, r.code === 0 && /checks passed/.test(r.out), `${summary}; exit=${r.code}`);
  return r;
}

function gateNojekyll() {
  const p = path.join(ROOT, "docs", ".nojekyll");
  gate("docs/.nojekyll present", existsSync(p), p);
}

// ---- payload estimate ----
function payloadEstimate() {
  const co = run("git", ["count-objects", "-vH"]);
  const packMiB = Number(((co.out.match(/size-pack:\s*([\d.]+)\s*MiB/) || [0, "0"])[1]));
  const tracked = run("git", ["ls-files"]).out.split("\n").filter(Boolean);
  let bytes = 0;
  for (const f of tracked) {
    try { bytes += readFileSync(path.join(ROOT, f)).length; } catch { /* vanished between listing and stat — ignore */ }
  }
  console.log(`[info] payload estimate: pack ${packMiB.toFixed(2)} MiB; tracked working files ${(bytes / 1e6).toFixed(2)} MB (${tracked.length} files)`);
  if (packMiB > 100 || bytes / 1e6 > 100) console.warn("[warn] payload exceeds 100 MB — review before pushing");
  return { packMiB, bytes };
}

function readmeDescription() {
  const line = readFileSync(path.join(ROOT, "README.md"), "utf8").split("\n").find((l) => l.trim()) || "";
  return line.replace(/^#+\s*/, "").trim();
}

// ---- GitHub API helper (deploy only) ----
async function gh(method, apiPath, body) {
  const res = await fetch(API + apiPath, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { status: res.status, json, headers: res.headers };
}

async function dryRun() {
  console.log(`=== DRY RUN — local gates + planned network steps (nothing is sent) ===\n`);
  gateTree();
  gateAudit();
  gateChecker([], "full mode");
  gateNojekyll();
  const branch = run("git", ["branch", "--show-current"]).out.trim();
  gate("on branch main", branch === "main", `current=${branch || "(detached)"}`);
  payloadEstimate();

  console.log("\n--- planned network steps (--deploy would execute exactly these) ---");
  console.log(`1. GET  ${API}/user                                  # validate token; list scopes on failure`);
  console.log(`2. GET  ${API}/repos/${OWNER}/${REPO}                 # repo existence probe`);
  console.log(`3. POST ${API}/user/repos                             # ONLY if absent:`);
  console.log(`   {"name":"${REPO}","public":true,"description":${JSON.stringify(readmeDescription())}}`);
  console.log(`4. git push https://x-access-token:<PAT>@github.com/${OWNER}/${REPO}.git main:main   # one-shot URL, never stored`);
  console.log(`5. git remote add/set-url origin ${HTTPS_REMOTE}       # credential-free; then grep .git/config for the token (fail loudly if found)`);
  console.log(`6. POST ${API}/repos/${OWNER}/${REPO}/pages            {"source":{"branch":"main","path":"/docs"}}   # idempotent: 204/409 accepted`);
  console.log(`7. GET  ${API}/repos/${OWNER}/${REPO}/pages             # poll until status=built or source verified (15 s cadence, ~5 min cap)`);
  console.log(`8. GET  ${LIVE_URL}                                   # poll every 30 s up to 15 min for HTTP 200`);
  console.log(`9. node tools/check_site.mjs --url ${LIVE_URL}   # deployed-site verification, must be all green`);
  console.log(`10. replace {DEMO_URL} in docs/writeup_final.md with ${LIVE_URL} (scripted single edit, before/after printed)`);
  console.log(`11. re-run audit --skip-notebook; expect the DEMO_URL WARN to clear; a follow-up commit of writeup_final.md is then required (never auto-committed)`);

  if (gateFailures === 0) {
    console.log(`\nDRY-RUN PASS — all ${6} local gates green; safe to run --deploy when the PAT arrives.`);
    process.exit(0);
  }
  console.error(`\nDRY-RUN FAIL — ${gateFailures} gate(s) failed (see above).`);
  process.exit(1);
}

async function deploy() {
  console.log(`=== DEPLOY to ${LIVE_URL} ===\n`);

  // G-token: validate identity + scopes, fail fast.
  const me = await gh("GET", "/user");
  if (me.status !== 200) {
    console.error(`FAIL token validation: GET /user -> HTTP ${me.status} ${mask(JSON.stringify(me.json))}`);
    process.exit(1);
  }
  console.log(`[ok] authenticated as ${me.json.login}`);
  // Identity guard BEFORE any mutation: a PAT issued under a different account must not pass
  // validation and then create a junk repo there. Fires even when the scopes header is absent
  // (fine-grained tokens), so it precedes both the scope check and the repo probe/creation below.
  if (me.json.login !== OWNER) {
    console.error(`FAIL identity: authenticated as "${me.json.login}" but this tool only deploys to "${OWNER}". Nothing was created or pushed; use a PAT issued under ${OWNER}.`);
    process.exit(1);
  }
  const scopes = me.headers.get("x-oauth-scopes");
  if (scopes) {
    const need = ["repo", "public_repo"]; // classic PAT; fine-grained tokens may expose no header
    const have = scopes.split(",").map((s) => s.trim());
    if (!need.some((n) => have.includes(n))) {
      console.error(`FAIL insufficient scopes: token has [${have.join(", ")}]; needs one of [${need.join(", ")}] for repo creation + push.`);
      process.exit(1);
    }
    console.log(`[ok] token scopes include a required grant: ${scopes}`);
  } else {
    console.log("[info] no x-oauth-scopes header (fine-grained PAT): scope sufficiency will be proven by the API calls themselves.");
  }

  // Pre-push gates (full audit + checker green) — never push past a red gate.
  gateTree();
  const audit = gateAudit("pre-push");
  const site = gateChecker([], "full mode (pre-push)");
  gateNojekyll();
  if (gateFailures > 0) {
    console.error(`\nABORT: ${gateFailures} pre-push gate(s) failed — nothing was sent to GitHub.`);
    process.exit(1);
  }

  // Repo creation (idempotent).
  const probe = await gh("GET", `/repos/${OWNER}/${REPO}`);
  if (probe.status === 404) {
    const created = await gh("POST", "/user/repos", { name: REPO, public: true, description: readmeDescription(), auto_init: false });
    if (![201, 202].includes(created.status)) {
      console.error(`FAIL repo creation: POST /user/repos -> HTTP ${created.status} ${mask(JSON.stringify(created.json))}`);
      process.exit(1);
    }
    console.log(`[ok] created public repo ${OWNER}/${REPO}`);
  } else if (probe.status === 200) {
    console.log(`[ok] repo ${OWNER}/${REPO} already exists — skipping creation`);
  } else {
    console.error(`FAIL repo probe: GET /repos/${OWNER}/${REPO} -> HTTP ${probe.status} ${mask(JSON.stringify(probe.json))}`);
    process.exit(1);
  }

  // One-shot push (URL never stored), then credential-free origin + leak check.
  const push = run("git", ["push", `https://x-access-token:${TOKEN}@github.com/${OWNER}/${REPO}.git`, "main:main"]);
  if (push.code !== 0) {
    console.error(`FAIL git push:\n${mask(push.err || push.out)}`); // defense-in-depth: run() masks at capture, but git echoes the credential URL on failure — keep the handler self-contained per the token-safety contract
    console.error("(remote may now hold an empty repo; local repo untouched. Re-run --deploy after fixing.)");
    process.exit(1);
  }
  console.log("[ok] pushed main to origin (one-shot URL, not stored)");

  const existing = run("git", ["remote", "get-url", "origin"]);
  if (existing.code === 0) run("git", ["remote", "set-url", "origin", HTTPS_REMOTE]);
  else run("git", ["remote", "add", "origin", HTTPS_REMOTE]);
  const cfg = readFileSync(path.join(ROOT, ".git", "config"), "utf8");
  if (cfg.includes(TOKEN)) {
    console.error("CREDENTIAL LEAK: token found in .git/config — scrub it immediately (git remote set-url origin " + HTTPS_REMOTE + ") and rotate the PAT.");
    process.exit(1);
  }
  console.log(`[ok] origin = ${HTTPS_REMOTE} (credential-free; .git/config verified token-free)`);

  // Pages enablement (idempotent) + status/source poll.
  const pagesPost = await gh("POST", `/repos/${OWNER}/${REPO}/pages`, { source: { branch: "main", path: "/docs" } });
  if (![201, 202, 204, 409].includes(pagesPost.status)) {
    console.error(`FAIL Pages enable: POST -> HTTP ${pagesPost.status} ${mask(JSON.stringify(pagesPost.json))}`);
    process.exit(1);
  }
  console.log(`[ok] Pages endpoint accepted (HTTP ${pagesPost.status}${pagesPost.status === 409 ? " — already configured" : ""})`);
  let pagesOk = false;
  for (let t = 0; t < 20 && !pagesOk; t++) {
    await new Promise((r) => setTimeout(r, 15_000));
    const g = await gh("GET", `/repos/${OWNER}/${REPO}/pages`);
    if (g.status === 200 && g.json) {
      if (g.json.status === "built") pagesOk = true;
      else if (g.json.source && g.json.source.branch === "main" && g.json.source.path === "/docs") pagesOk = true; // source verified per spec
    }
  }
  gate("Pages built or source verified", pagesOk, pagesOk ? "" : "timeout after ~5 min");
  if (!pagesOk) process.exit(1);

  // Live URL poll: every 30 s up to 15 min for HTTP 200.
  let live = false;
  for (let t = 0; t < 30 && !live; t++) {
    try {
      const res = await fetch(LIVE_URL, { cache: "no-store" });
      if (res.status === 200) live = true;
    } catch { /* not up yet */ }
    if (!live) await new Promise((r) => setTimeout(r, 30_000));
  }
  gate(`live URL answers HTTP 200 (${LIVE_URL})`, live, live ? "" : "timeout after 15 min");
  if (!live) process.exit(1);

  // Deployed-site verification through the same checker.
  gateChecker(["--url", LIVE_URL], "--url deployed mode");
  if (gateFailures > 0) {
    console.error("\nDEPLOY INCOMPLETE: site is live but deployed-mode checks failed — investigate before touching the writeup.");
    process.exit(1);
  }

  // Deterministic {DEMO_URL} fill + audit re-run; follow-up commit is deliberate, never automatic.
  const wf = path.join(ROOT, "docs", "writeup_final.md");
  const before = readFileSync(wf, "utf8");
  if (!before.includes("{DEMO_URL}")) {
    console.log("[info] {DEMO_URL} token already absent from docs/writeup_final.md — nothing to replace.");
  } else {
    const after = before.split("{DEMO_URL}").join(LIVE_URL);
    const bLines = before.split("\n");
    const aLines = after.split("\n");
    for (let i = 0; i < bLines.length; i++) {
      if (bLines[i].includes("{DEMO_URL}")) {
        console.log(`before[${i + 1}]: ${bLines[i]}`);
        console.log(`after [${i + 1}]: ${aLines[i]}`);
      }
    }
    const { writeFileSync } = await import("node:fs");
    writeFileSync(wf, after, "utf8");
    console.log("[ok] {DEMO_URL} replaced with the live URL (single deterministic edit).");
  }
  const audit2 = gateAudit("post-fill: DEMO_URL WARN must clear");
  if (audit2.out.includes("(d) DEMO_URL")) {
    console.warn("[warn] DEMO_URL WARN still present after replacement — inspect docs/writeup_final.md.");
  }
  console.log(`\nDEPLOY COMPLETE. FOLLOW-UP REQUIRED: commit docs/writeup_final.md deliberately (this tool never auto-commits),`);
  console.log(`then fill {VIDEO_URL} + re-edit the writeup draft per docs/SUBMISSION_CHECKLIST.md items 6-7.`);
  process.exit(gateFailures === 0 ? 0 : 1);
}

if (DEPLOY) await deploy();
else await dryRun();