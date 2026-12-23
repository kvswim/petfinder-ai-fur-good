#!/usr/bin/env node
// BrightPaws headless screenshot capture — zero npm deps beyond locally-installed
// Playwright (tools/.capture/, gitignored scratch). Node 24.
//
//   node tools/capture_screenshots.mjs            # capture everything reachable
//   node tools/capture_screenshots.mjs --only s05,s16   # subset by filename stem
//
// Guarded per the P6 chore brief:
//   - ONE headless chromium instance (--no-sandbox --disable-gpu), viewport 1280x720.
//   - docs/ served by an inline node:http static server on 127.0.0.1:8127 (same
//     approach as tools/check_site.mjs; no external network, same-origin only).
//   - Between captures, chrome RSS is polled via powershell Get-Process; if ANY
//     single chrome process exceeds 700 MB the browser is killed immediately and
//     the run reports partial progress (exit 3). Wall-clock budget: 240 s.
//   - Every captured state is asserted in-page BEFORE the PNG is written (no
//     mislabeled screenshots): quiz results must rank Luna first, the checkout
//     banner must match the verbatim simulated-payment string, the #raw= listing
//     must render pet_01.jpg with naturalWidth > 0 and the manifest credit line.
//
// Output: docs/screenshots/*.png + a JSON summary on stdout. Unreachable
// script.md checklist items are NOT faked — see docs/SCREENSHOT_CAPTURE_FOR_OPERATOR.md.

import { createServer } from "node:http";
import { readFile, mkdir, readdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const SHOTS = path.join(DOCS, "screenshots");
const PORT = 8127;
const RAM_CAP_BYTES = 700 * 1024 * 1024; // hard kill threshold per chrome process
const BUDGET_MS = 240_000;

const ONLY = (() => {
  const i = process.argv.indexOf("--only");
  return i >= 0 && process.argv[i + 1] ? new Set(process.argv[i + 1].split(",").map((s) => s.trim())) : null;
})();

// ---- static server (docs/ root, no traversal, common mimes) ----
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon",
};
function startServer() {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
        let rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
        const abs = path.resolve(DOCS, rel);
        if (!abs.startsWith(DOCS + path.sep) && abs !== DOCS) { res.writeHead(403).end("forbidden"); return; }
        const buf = await readFile(abs);
        res.writeHead(200, { "content-type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream" });
        res.end(buf);
      } catch {
        res.writeHead(404).end("not found");
      }
    });
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

// ---- RAM guard: max working set across OUR chromium processes only ----
// Scoped to executables under ms-playwright so the operator's personal Chrome on
// this host can never trip the guard (and can never be killed by it).
const PS_PATH_FILTER = "*ms-playwright*";
function pollChromeRss() {
  return new Promise((resolve) => {
    const ps = `Get-Process | Where-Object { $_.Path -like '${PS_PATH_FILTER}' } | Measure-Object WorkingSet64 -Maximum | Select-Object -ExpandProperty Maximum`;
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
      { timeout: 8000, windowsHide: true }, (err, stdout) => {
        if (err) return resolve(null); // polling unavailable -> never crash the run
        const n = Number(String(stdout).trim());
        resolve(Number.isFinite(n) && n > 0 ? n : null);
      });
  });
}

// Kill only playwright-path chromium processes (never user-owned browsers).
function killOurChromium() {
  return new Promise((resolve) => {
    const ps = `Get-Process | Where-Object { $_.Path -like '${PS_PATH_FILTER}' } | Stop-Process -Force -ErrorAction SilentlyContinue`;
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
      { timeout: 10000, windowsHide: true }, () => resolve());
  });
}

const started = Date.now();
const results = []; // {file, state, status: captured|failed|skipped, detail}
let browser = null;
let server = null;

async function ramGuard(step) {
  const rss = await pollChromeRss();
  if (rss != null && rss > RAM_CAP_BYTES) {
    console.error(`RAM GUARD BREACH at "${step}": our chromium working set ${(rss / 1048576).toFixed(0)} MB > ${RAM_CAP_BYTES / 1048576} MB — killing browser, reporting partial progress.`);
    try { if (browser) await browser.close(); } catch { /* already dead */ }
    await killOurChromium(); // belt and braces: never leave our chromium running
    process.exitCode = 3;
    throw new Error("RAM_BREACH");
  }
  if (Date.now() - started > BUDGET_MS) {
    console.error(`TIME BUDGET exceeded at "${step}" — stopping, reporting partial progress.`);
    try { if (browser) await browser.close(); } catch { /* noop */ }
    process.exitCode = 4;
    throw new Error("TIME_BUDGET");
  }
}

function want(file) {
  return !ONLY || [...ONLY].some((s) => file.includes(s));
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const manifest = JSON.parse(await readFile(path.join(DOCS, "img", "photos", "manifest.json"), "utf8"));
  const firstPet = manifest.photos[0]; // pet_01 -> source_pet_id for the #raw= capture

  // Playwright resolves from the local scratch install (tools/.capture/node_modules).
  const { createRequire } = await import("node:module");
  const require = createRequire(path.join(ROOT, "tools", ".capture", "package.json"));
  const { chromium } = require("playwright");

  server = await startServer();
  const base = `http://127.0.0.1:${PORT}`;
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

  async function shot(file, state, target) {
    if (!want(file)) { results.push({ file, state, status: "skipped", detail: "--only filter" }); return; }
    await ramGuard(state);
    const out = path.join(SHOTS, file);
    if (target) await target.screenshot({ path: out });
    else await page.screenshot({ path: out });
    results.push({ file, state, status: "captured", detail: "" });
    console.log(`OK  ${file}  (${state})`);
  }

  // ---------- A. dashboard default (models ready) ----------
  await page.goto(`${base}/dashboard.html`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll("#gallery-grid .listing-card").length === 12, null, { timeout: 15000 });
  await page.waitForFunction(() => (document.getElementById("photo-lab-result") || {}).childElementCount > 0, null, { timeout: 15000 });
  await shot("extra_dashboard_default.png", "dashboard default, bundle loaded", null);

  // ---------- B. Kuro profile typed into the form -> Photo Lab initial (s01) ----------
  // script.md asks for a "deep-link demo-neglected-lowlight" state; the shipped UI has
  // no roster deep link into the dashboard, so the faithful equivalent is typing Kuro's
  // roster display fields into the real form (the only input path that exists).
  const roster = JSON.parse(await readFile(path.join(DOCS, "models", "pet_roster.json"), "utf8"));
  const kuroPet = roster.pets.find((p) => p.pet_id === "demo-neglected-lowlight");
  const kd = kuroPet.display;
  await page.fill("#f-name", kd.name);
  await page.selectOption("#f-species", kd.species);
  await page.fill("#f-age", String(Math.round(kd.age_years)));
  await page.fill("#f-breed", "");
  await page.check('input[name="colors"][value="gray"]');
  await page.selectOption("#f-gender", kd.gender);
  await page.fill("#f-description", kd.description);
  await page.waitForFunction(() => (document.getElementById("photo-lab-result") || {}).textContent !== "", null, { timeout: 10000 });
  const scoreBefore = await page.textContent("#photo-lab-result .score-big");
  // full-page: the Kuro-filled form AND the lab (arm label + band) must both be in frame.
  await shot("s01_photolab_initial_kuro.png", "Photo Lab, Kuro profile typed into the form (no deep-link UI exists), default flags", null);

  // ---------- C. mid-scrub: toggle two real checkboxes -> score must move (s01b) ----------
  await page.check('#photo-lab-flags input[value="Subject Focus"]');
  await page.uncheck('#photo-lab-flags input[value="Eyes"]');
  const armDetails = page.locator("#photo-lab-arm details summary");
  if (await armDetails.count()) await armDetails.first().click(); // show the Gate G1 honesty note
  await page.waitForFunction((prev) => {
    const el = document.querySelector("#photo-lab-result .score-big");
    return el && el.textContent !== prev;
  }, scoreBefore, { timeout: 10000 });
  await shot("s01b_photolab_midscrub_kuro.png", "Photo Lab mid-scrub (Subject Focus on, Eyes off) — arm label + Gate G1 note + band visible; score moved vs s01", null);

  // ---------- D. provenance badges + humility panel in one frame (s02) ----------
  await page.click('#pet-form button[type="submit"]');
  await page.waitForSelector("#results:not([hidden]) #urgency-card .score-big", { timeout: 15000 });
  const badgeTitles = await page.$$eval("#results [title]", (els) => els.filter((e) => (e.getAttribute("title") || "").length > 8).length);
  if (badgeTitles < 2) throw new Error(`s02: expected >=2 provenance badges with title text, found ${badgeTitles}`);
  // Full-page frame so results badges AND the humility panel share one image. Native hover
  // tooltips cannot render headless — badge title attributes are asserted in the DOM instead.
  if (want("s02_photolab_provenance_hover_kuro.png")) {
    await ramGuard("s02 provenance frame");
    await page.screenshot({ path: path.join(SHOTS, "s02_photolab_provenance_hover_kuro.png"), fullPage: true });
    results.push({ file: "s02_photolab_provenance_hover_kuro.png", state: "post-analysis full page: provenance badges (titles asserted in DOM; native hover not renderable headless) + humility panel", status: "captured", detail: "" });
    console.log("OK  s02_photolab_provenance_hover_kuro.png  (post-analysis full page)");
  } else {
    results.push({ file: "s02_photolab_provenance_hover_kuro.png", state: "provenance frame", status: "skipped", detail: "--only filter" });
  }

  // ---------- D2. P4-surfaces: urgency board + honesty table element frames (s08, s10) ----------
  await page.waitForFunction(() => document.querySelectorAll("#urgency-board-host tbody tr").length === 28, null, { timeout: 15000 });
  const boardMono = await page.$$eval("#urgency-board-host tbody tr", (trs) => {
    const scores = trs.map((tr) => Number(tr.children[2].textContent));
    return scores.every((s, i) => i === 0 || scores[i - 1] >= s);
  });
  if (!boardMono) throw new Error("s08: urgency board is not monotone descending in the DOM");
  await shot("s08_urgency_board.png", "Urgency board — 28 rows (16 roster + 12 listings), urgency-desc monotone asserted in DOM, cohort-context line from triage_policy.json", page.locator("#urgency-board"));

  const honestyRows = await page.$$eval("#honesty-section tbody tr", (trs) => trs.length);
  if (honestyRows < 3) throw new Error(`s10: expected >=3 honesty rows, found ${honestyRows}`);
  await shot("s10_honesty_close.png", `Honesty table close — ${honestyRows} verbatim Real/Simulated/Not-claimed rows from the generated writeup replica`, page.locator("#honesty-section"));

  // ---------- D3. demo corner: Pixel -> visibility-only (s03), Kuro -> photo-help + route (s04) ----------
  await page.click('#demo-chips [data-chip="demo-showcase-calm"]');
  await page.waitForSelector("#triage-card:not([hidden]) .badge.intervention-visibility-only", { timeout: 15000 });
  const rm0Text = await page.textContent("#triage-card");
  if (!/RM0/.test(rm0Text)) throw new Error("s03: visibility-only triage card must carry the RM0 cost note");
  const demoNoteVisible = await page.$eval("#demo-note", (n) => !n.hidden && n.textContent.length > 0);
  if (!demoNoteVisible) throw new Error("s03: staged-profile honesty note (#demo-note) not visible");
  await shot("s03_triage_decline_pixel.png", "Demo corner: Pixel staged -> triage declines fundraising (visibility-only badge + RM0 note asserted; #demo-note passthrough disclosure visible)", page.locator("#triage-card"));

  await page.click('#demo-chips [data-chip="demo-neglected-lowlight"]');
  await page.waitForSelector("#triage-card:not([hidden]) .badge.intervention-photo-help", { timeout: 15000 });
  await page.waitForSelector("#triage-route-lab", { timeout: 5000 });
  await shot("s04_triage_route_kuro_photohelp.png", "Demo corner: Kuro staged -> photo-help triage with 'Route me to the Photo Lab' button visible", page.locator("#triage-card"));
  // route button actually routes: scrolls to the lab and focuses the first flag checkbox
  await page.click("#triage-route-lab");
  const routedFocus = await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a.name === "pflags" && !!a.closest("#photo-lab-flags");
  });
  if (!routedFocus) throw new Error("s04: route button did not focus the first Photo Lab flag checkbox");

  // ---------- E. patron quiz -> Luna first (s05) ----------
  await page.click("#patron-quiz-btn");
  await page.waitForSelector(".modal-backdrop input[name='quiz-0']", { timeout: 10000 });
  const combo = [1, 0, 0, 0, 0]; // verified in Node: ranks Luna #1 (Social Sharer)
  for (let q = 0; q < combo.length; q++) {
    await page.check(`input[name="quiz-${q}"][value="${combo[q]}"]`);
  }
  await page.click(".modal-backdrop button[type='submit']");
  await page.waitForSelector("#patron-results ol li", { timeout: 15000 });
  const firstLine = (await page.textContent("#patron-results ol li:first-child")).trim();
  if (!firstLine.startsWith("Luna")) throw new Error(`s05: expected Luna first, got "${firstLine.slice(0, 60)}"`);
  await shot("s05_patronmatch_luna_result.png", "Patron Match quiz result — Luna ranked #1 with weekly amount + fit reason", page.locator("#patron-match"));

  // ---------- F. bot burst -> safety panel flags (s09b) ----------
  await page.click("#bot-burst-btn");
  await page.waitForFunction(() => document.querySelectorAll("#safety-panel table tbody tr").length > 0, null, { timeout: 10000 });
  const flaggedRows = await page.$$eval("#safety-panel table tbody tr", (r) => r.length);
  await shot("s09b_botburst_flags.png", `Safety panel mid-burst — ${flaggedRows} flagged rows with reasons + held-count summary`, page.locator("section.safety-card"));

  // ---------- G. gallery section with credit badges ----------
  await page.locator("#real-listings").scrollIntoViewIfNeeded();
  const cards = await page.$$eval("#gallery-grid .listing-card", (els) => els.length);
  if (cards !== 12) throw new Error(`gallery: expected 12 cards, found ${cards}`);
  await shot("extra_gallery_credit_badges.png", "Real starter listings gallery — 12 cards, credit badge on each", page.locator("#real-listings"));

  // ---------- H. BM language toggle state ----------
  await page.click(".lang-toggle .lang-btn:nth-child(2)"); // BM
  await page.waitForFunction(() => document.documentElement.lang === "ms", null, { timeout: 5000 });
  const navMs = (await page.textContent("nav a[href$='index.html']")).trim();
  if (navMs !== "Utama") throw new Error(`BM toggle: expected translated nav 'Utama', got "${navMs}"`);
  await shot("extra_bm_toggle_dashboard.png", "Dashboard in Bahasa Melayu after EN|BM toggle (lang=ms asserted)", null);
  await page.click(".lang-toggle .lang-btn:nth-child(1)"); // back to EN for the campaign flow
  await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 5000 });

  // ---------- I. Luna scored via Load demo -> Publish -> campaign (roster pet) ----------
  await page.goto(`${base}/dashboard.html`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll("#gallery-grid .listing-card").length === 12, null, { timeout: 15000 });
  await page.click("#load-demo");
  await page.click('#pet-form button[type="submit"]');
  await page.waitForSelector("#results:not([hidden]) #tiers-card table tbody tr", { timeout: 15000 });
  await shot("extra_dashboard_luna_scored.png", "Dashboard with Luna scored — urgency/appeal/tiers/triage results", page.locator("#results"));
  await page.click("#publish");
  await page.waitForURL(/campaign\.html#p=/, { timeout: 15000 });
  await page.waitForSelector("#campaign-root h1", { timeout: 15000 });
  const campName = (await page.textContent("#campaign-root h1")).trim();
  if (campName !== "Luna") throw new Error(`campaign roster pet: expected Luna story card, got "${campName}"`);
  await shot("extra_campaign_roster_luna.png", "Campaign page for roster pet Luna via real Publish flow (#p= fragment)", null);

  // ---------- J. checkout modal (s06) then post-pledge state ----------
  await page.locator(".tier-btn").first().click(); // strict mode: three tier buttons exist
  await page.waitForSelector(".modal-backdrop .sim-banner", { timeout: 10000 });
  const banner = (await page.textContent(".modal-backdrop .sim-banner")).trim();
  const EXPECTED_BANNER = "Simulated checkout - Stripe test-mode demo, no real payment is processed";
  if (banner !== EXPECTED_BANNER) throw new Error(`s06: banner mismatch: "${banner.slice(0, 80)}"`);
  await shot("s06_checkout_simulated_luna.png", "Checkout modal open on Luna campaign — verbatim SIMULATED banner asserted in DOM", null);
  // pay with the documented test card -> pledge persists -> streak line appears
  await page.fill("#cc-number", "4242 4242 4242 4242");
  await page.fill("#cc-expiry", "12/28");
  await page.fill("#cc-cvc", "123");
  await page.locator(".modal-backdrop button[type='submit']").first().click();
  await page.waitForFunction(() => (document.getElementById("streak-line") || {}).textContent !== "", null, { timeout: 10000 });
  await page.locator(".progress-track").scrollIntoViewIfNeeded();
  await shot("extra_post_pledge_campaign.png", "Campaign immediately after simulated pledge — progress raised + donor streak line + Donor-home CTA revealed", null);

  // ---------- J2. post-pledge CTA -> donor home, week-1 state (s06b) ----------
  await page.waitForSelector("#donor-cta:not([hidden])", { timeout: 5000 });
  await page.click("#donor-cta a");
  await page.waitForURL(/donor\.html/, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll("#donor-receipts tbody tr").length >= 1, null, { timeout: 15000 });
  const week1Streak = await page.textContent("#donor-streak");
  if (!/1 day/.test(week1Streak)) throw new Error(`s06b: expected 1-day streak on donor home, got "${week1Streak.slice(0, 80)}"`);
  // resurface panel must have loaded before the frame (same localStorage session)
  await page.waitForFunction(() => document.querySelectorAll("#donor-resurface-host tbody tr").length === 10, null, { timeout: 15000 });
  await shot("s06b_streak_week1_donorhome.png", "Donor home right after the week-1 pledge — 1-day streak line + receipt row + resurface panel loaded (streak asserted in DOM)", null);

  // ---------- J3. seeded return visit, week-2 state (s07) ----------
  // script.md S7 sanctions a "fresh seeded session" for the week-later state: seed 8 consecutive
  // UTC-day pledges (today + prior 7) under this browser's donor id, then reload.
  await page.evaluate(() => {
    const now = Date.now();
    const day = 86400000;
    const rows = [];
    for (let k = 0; k < 8; k++) rows.push({ donorId: "donor-week2", petId: "luna", amount: 25, ts: now - k * day });
    localStorage.setItem("brightpaws.pledges.v1", JSON.stringify(rows));
    localStorage.setItem("brightpaws.mydonor.v1", "donor-week2");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const s = document.getElementById("donor-streak");
    return s && /8 days/.test(s.textContent);
  }, null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll("#donor-resurface-host tbody tr").length === 10, null, { timeout: 15000 });
  const panelText = await page.textContent("#donor-resurface");
  if (!/Weak-signal honesty line/.test(panelText)) throw new Error("s07: resurface panel missing the verbatim weak-signal honesty line");
  await shot("s07_resurface_panel_week2.png", "Donor home on a seeded week-2 return visit — 8-day streak asserted + top-10 resurface rows with heuristic-labeled asks, verbatim pedigree + weak-signal honesty lines", page.locator("#donor-resurface"));

  // ---------- K. #raw= real listing with attribution (s16) ----------
  // about:blank first: a hash-only goto on the same URL would NOT reload the page,
  // so campaign init() would never re-run for the new fragment.
  await page.goto("about:blank");
  await page.goto(`${base}/campaign.html#raw=${encodeURIComponent(firstPet.source_pet_id)}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#campaign-root .card.split img", { timeout: 15000 });
  // wait for decode, then assert src + naturalWidth in one pass (no race)
  await page.waitForFunction(() => {
    const img = document.querySelector("#campaign-root .card.split img");
    return img && img.complete && img.naturalWidth > 0;
  }, null, { timeout: 15000 });
  const srcOk = await page.$eval("#campaign-root .card.split img", (img) => img.src.includes("img/photos/pet_01.jpg"));
  if (!srcOk) throw new Error("s16: story-card photo is not img/photos/pet_01.jpg");
  const bodyText = await page.textContent("#campaign-root");
  if (!bodyText.includes(manifest.credit_line)) throw new Error("s16: manifest credit line missing from campaign story card");
  await shot("s16_attributed_starter_pet.png", `Campaign #raw=${firstPet.source_pet_id} — real starter photo rendered + manifest credit line asserted`, null);

  await browser.close();
  browser = null;
  server.close();

  const captured = results.filter((r) => r.status === "captured").length;
  const failed = results.filter((r) => r.status === "failed");
  console.log(`\nSUMMARY: ${captured} captured, ${results.filter((r) => r.status === "skipped").length} skipped, ${failed.length} failed (of ${results.length} planned)`);
  if (failed.length) { console.log(JSON.stringify(failed, null, 2)); process.exitCode = 2; }
}

main().catch(async (e) => {
  if (e.message === "RAM_BREACH" || e.message === "TIME_BUDGET") {
    // partial progress already printed per-step; summarize what exists
    let files = [];
    try { files = await readdir(SHOTS); } catch { /* none yet */ }
    console.log(`PARTIAL PROGRESS: ${files.length} PNG(s) on disk: ${files.join(", ")}`);
  } else {
    console.error("capture failed:", e.message);
    // flush partial results for the report
    if (results.length) console.log(JSON.stringify(results, null, 2));
    process.exitCode = 1;
  }
  try { if (server) server.close(); } catch { /* noop */ }
  process.exit(process.exitCode || 0);
});
