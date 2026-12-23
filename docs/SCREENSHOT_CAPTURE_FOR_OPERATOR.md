# Screenshot capture status & operator checklist

Generated 2026-12-23 (UTC) by `tools/capture_screenshots.mjs` against the local
static build. This document maps every filename in `video/script.md`'s master
checklist to its capture status, doubles as the UAT click-through record, and
lists what remains for the operator before `tools/make_video.py --build` can run.

## How captures were made (and how to redo them)

- Tool: `node tools/capture_screenshots.mjs` (Node 24, zero npm deps in-repo;
  Playwright lives in the gitignored scratch dir `tools/.capture/`).
- Setup on a fresh checkout: `cd tools/.capture && npm init -y && npm i playwright && npx playwright install chromium`.
- Guardrails honored by design: ONE headless chromium (`--no-sandbox --disable-gpu`,
  viewport 1280x720), docs/ served same-origin from `127.0.0.1:8127` by an inline
  static server, chrome RSS polled via PowerShell between captures with a hard
  700 MB single-process kill (scoped to `ms-playwright` executables only — the
  operator's personal Chrome can never trip or be touched by the guard), plus a
  240 s wall-clock budget. Result of the recorded run: **13/13 captured, 0 RAM
  breaches, 0 failures**.
- Every capture is asserted in-page BEFORE the PNG is written (e.g. quiz results
  must rank Luna #1; checkout banner must equal the verbatim simulated-payment
  string; `#raw=` listing must render `pet_01.jpg` with `naturalWidth > 0` and
  the manifest credit line). A state that cannot be faithfully produced fails
  loudly instead of producing a mislabeled image.
- Subset re-run: `node tools/capture_screenshots.mjs --only s05,s16`.

## Status map — video/script.md master checklist (15 items)

| # | Filename | Status | Notes / operator action |
|---|----------|--------|-------------------------|
| 1 | `s01_photolab_initial_kuro.png` | CAPTURED | Kuro (`demo-neglected-lowlight`) display fields typed into the real dashboard form — the shipped UI has no roster deep link into Photo Lab, so typing his display values is the faithful equivalent. Default flag state; arm label + band visible. |
| 2 | `s01b_photolab_midscrub_kuro.png` | CAPTURED | Subject Focus checked, Eyes unchecked (real checkbox clicks); score asserted to move vs #1; Gate G1 note expanded in frame. |
| 3 | `s02_photolab_provenance_hover_kuro.png` | CAPTURED (deviation) | Full-page frame after analysis: provenance badges + humility panel in one image. Native hover tooltips cannot render headless — badge `title` attributes are asserted in the DOM instead (>=2 badges with pedigree text). Operator may re-shoot a real hover for the video if desired. |
| 4 | `s03_triage_decline_pixel.png` | **MISSING — no UI path exists** | Requires triage of roster pet `demo-showcase-calm` resolving to visibility-only + RM0 code. The dashboard renders triage only from form-submitted profiles; form-mapped profiles carry no photo-flag columns, so appeal is pinned at the rules-arm default (~37.8), which sits between the photo-help floor (34.66) and the visibility floor (38.85). **The dashboard triage card can therefore only ever show fundraise branches.** Fixing this needs a product change (roster deep link into the dashboard, or making triage respect Photo Lab overrides) — out of scope for this leg; reported to Main verbatim in the report. |
| 5 | `s04_triage_route_kuro_photohelp.png` | **MISSING — same gap as #4** | photo-help branch is unreachable from any current UI surface (appeal pinned ~37.8 > 34.66 floor). Same product change would unlock it. |
| 6 | `s05_patronmatch_luna_result.png` | CAPTURED | Quiz answered via real radios; combo asserted to rank **Luna #1** in-page before capture (weekly amount + verbatim fit reason visible; synthetic-layer provenance is in the fit-reason text). |
| 7 | `s06_checkout_simulated_luna.png` | CAPTURED (deviation) | Checkout modal opened on the Luna campaign via a real tier-button click. Verbatim banner asserted: "Simulated checkout - Stripe test-mode demo, no real payment is processed". Note: script.md says "RM2/week" — the shipped checkout sells one-time tiers RM25/50/100; the RM/week framing belongs to Patron Match results (#6), not checkout. |
| 8 | `s06b_streak_week1_donorhome.png` | **MISSING — page does not exist** | There is no "Donor Home" page in the shipped UI. Closest real state captured instead: `extra_post_pledge_campaign.png` (campaign immediately after a simulated pledge — progress bar raised, donor streak line populated). Operator: reuse that image for scene S6b or recut the narration; building a Donor Home is a product decision, not a capture task. |
| 9 | `s07_resurface_panel_week2.png` | **MISSING — feature not built** | No resurface/re-engagement panel exists in `docs/` (donors.js stores streaks; no week-2 UI). Not capturable until the feature is built or scene S7 is recut. |
| 10 | `s08_urgency_board.png` | **MISSING — no ranked board** | The dashboard shows a single-pet urgency card, not a ranked board. Closest real state: `extra_dashboard_luna_scored.png` (urgency card with provenance badge + reason codes). Operator: substitute or defer. |
| 11 | `s09a_cost_table.png` | **MISSING — not a site page** | The cost table lives in `out/cost_table.md` (writeup artifact; all MEASURED tokens now filled: first visit 1.558 MB raw / 0.348 MB gzip, inference p50 0.056 ms / p90 0.083 ms). script.md itself says "re-capture after P6 fills measured numbers" — capture it from the rendered writeup/notebook at submission time, not from the demo site. |
| 12 | `s09b_botburst_flags.png` | CAPTURED | Bot-burst button clicked; safety panel asserted to contain flagged rows (22 at capture time) with per-event flag reasons + held-count summary in frame. |
| 13 | `s10_honesty_close.png` | **MISSING — no such table in UI** | No "Real / Simulated / Not-claimed" table exists anywhere in the site. Closest shipped honesty surfaces: the humility panel (blind spots + Gate G1 arm note) and the checkout SIMULATED banner — both visible in `extra_dashboard_default.png` / `s02` full-page / `s06`. Operator decision needed; building the table is a product change. |
| 14 | `s11_title_card.png` | **MISSING — deferred by design** | script.md: "capture last, after all URLs exist" and it is a fixed-layout end card with no product UI — `tools/make_video.py` renders title cards during `--build`. Depends on deploy (GitHub PAT) + final notebook slug. Not capturable now. |
| 15 | `s16_attributed_starter_pet.png` (optional) | CAPTURED | `campaign.html#raw=0291e8ca0` — real starter photo `pet_01.jpg` rendered (decode-asserted) with the manifest credit line in the story card; attribution overlay per host rulings (threads 769579/770040). |

**Score: 7 of 15 checklist filenames captured faithfully (incl. the optional
s16); 8 missing for the documented reasons above; s02 captured with a headless
tooltip deviation.**

## Extra captures (brief states not named in script.md)

| File | State |
|------|-------|
| `extra_dashboard_default.png` | Dashboard default, real bundle loaded (gallery of 12 + humility panel visible). |
| `extra_dashboard_luna_scored.png` | "Load demo pet (Luna)" → Run AI analysis: urgency/appeal/tiers/triage results. |
| `extra_campaign_roster_luna.png` | Campaign page for roster pet Luna via the real Publish flow (`#p=` fragment). |
| `extra_gallery_credit_badges.png` | Real starter-listings gallery — 12 cards, credit badge on every card. |
| `extra_bm_toggle_dashboard.png` | Dashboard in Bahasa Melayu after the EN|BM toggle (`lang=ms` + translated nav asserted). |
| `extra_post_pledge_campaign.png` | Campaign right after a simulated pledge (test card 4242…, progress + streak line). Candidate substitute for s06b. |

## UAT checklist (operator, in a real browser — `node tools/check_site.mjs` serves docs/ locally)

1. Dashboard loads with 12 gallery cards; every card shows the PetFinder.my credit badge. *(matches `extra_dashboard_default.png`, `extra_gallery_credit_badges.png`)*
2. Photo Lab: toggling any flag moves the score inside a fixed-width band; arm line says "rule-based" with the Gate G1 note. *(s01/s01b)*
3. Patron quiz (answers 2,1,1,1,1 in 1-based choice order — i.e. q1 option B then all option A): result list ranks **Luna first** with an RM/week amount and a fit reason mentioning the heuristic caveat. *(s05)*
4. Publish → campaign page shows Luna's story, 3 tips, RM25/50/100 tiers, one "recommended" badge. *(extra_campaign_roster_luna.png)*
5. Checkout modal shows the verbatim SIMULATED banner; empty card number is rejected client-side; `4242 4242 4242 4242` / `12/28` / `123` pays and the streak line appears. *(s06, extra_post_pledge_campaign.png)*
6. "Simulate bot burst" adds flagged rows with reasons to the safety panel. *(s09b)*
7. EN|BM toggle switches the whole dashboard to Malay and persists across reload. *(extra_bm_toggle_dashboard.png)*
8. `campaign.html#raw=0291e8ca0` renders Bobby's real photo + credit line; no download affordance beyond the 12-file subset exists anywhere on the site. *(s16)*
9. DevTools Network tab shows zero requests outside the local origin during all of the above.

## Before `make_video.py --build`

The assembler refuses while any required screenshot is missing. The 8 missing
files split into three buckets for Main/operator decision:

- **Product gaps** (need code or scene recut): s03, s04 (triage branches
  unreachable from UI), s06b/s07/s08/s10 (Donor Home / resurface panel / ranked
  board / honesty table were never built in `docs/`).
- **External artifacts** (capture later, not from the site): s09a (writeup cost
  table), s11 (end card rendered at video assembly after deploy URLs exist).
- Options: recut scenes S3/S4/S6b/S7/S8/S10 around captured extras, build the
  missing UI surfaces as a separate product leg, or trim the video to the
  captured story. Decision belongs to Main; this document intentionally does
  not fake any state.
