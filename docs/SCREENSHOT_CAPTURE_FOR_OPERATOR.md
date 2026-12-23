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
  240 s wall-clock budget. Result of the recorded run (P4-surfaces): **19/19
  captured, 0 RAM breaches, 0 failures**.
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
| 4 | `s03_triage_decline_pixel.png` | CAPTURED | Demo-corner chip click stages Pixel (`demo-showcase-calm`) and scores his exact roster vector (passthrough — the same input the parity checker verifies): visibility-only badge + RM0 note asserted in DOM, plus the `#demo-note` passthrough disclosure. The old "no UI path" gap is closed by the P4-surfaces demo corner. |
| 5 | `s04_triage_route_kuro_photohelp.png` | CAPTURED | Kuro chip -> photo-help badge + "Route me to the Photo Lab →" button; the capture additionally clicks the route button and asserts focus lands on the first Photo Lab flag checkbox (the route is real, not decorative). |
| 6 | `s05_patronmatch_luna_result.png` | CAPTURED | Quiz answered via real radios; combo asserted to rank **Luna #1** in-page before capture (weekly amount + verbatim fit reason visible; synthetic-layer provenance is in the fit-reason text). |
| 7 | `s06_checkout_simulated_luna.png` | CAPTURED (deviation) | Checkout modal opened on the Luna campaign via a real tier-button click. Verbatim banner asserted: "Simulated checkout - Stripe test-mode demo, no real payment is processed". Historical note (superseded): this item originally flagged that the PRE-recut script.md quoted an "RM2/week" tier — no such tier exists in the shipped ladder (one-time RM25/50/100; recurring weekly amounts come only from Patron Match, #6). The recut script fixed the framing upstream (see the re-cut rationale lines in `video/script.md`), so nothing remains to reconcile here. |
| 8 | `s06b_streak_week1_donorhome.png` | CAPTURED | After the simulated pledge, the campaign's new "View your donor home →" CTA is revealed and clicked; donor home shows the 1-day streak line + receipt row (streak asserted in DOM) with the resurface panel loaded. `donor.html` is a real page now (nav link on every page). |
| 9 | `s07_resurface_panel_week2.png` | CAPTURED (seeded session) | script.md S7 sanctions "a fresh seeded session" for the week-later state: the capture seeds 8 consecutive UTC-day pledges under the browser's donor id, reloads, asserts the 8-day streak + top-10 resurface rows + verbatim pedigree/weak-signal honesty lines. The panel ranks the shipped `demo_donor_sample.json` donors through the real churn model; every suggested ask carries its "heuristic — not a model output" label. |
| 10 | `s08_urgency_board.png` | CAPTURED | New dashboard "Urgency board": one sortable table ranking all 28 profiles (16 roster + 12 starter listings) through the shipped m1_urgency model; monotone-descending order asserted in DOM before capture; cohort-context line interpolates `triage_policy.json` quantiles (no hardcoded numbers). |
| 11 | `s09a_cost_table.png` | **MISSING — not a site page** | The cost table lives in `out/cost_table.md` (writeup artifact; all MEASURED tokens now filled: first visit 1.558 MB raw / 0.348 MB gzip, inference p50 0.056 ms / p90 0.083 ms). script.md itself says "re-capture after P6 fills measured numbers" — capture it from the rendered writeup/notebook at submission time, not from the demo site. |
| 12 | `s09b_botburst_flags.png` | CAPTURED | Bot-burst button clicked; safety panel asserted to contain flagged rows (22 at capture time) with per-event flag reasons + held-count summary in frame. |
| 13 | `s10_honesty_close.png` | CAPTURED | New dashboard honesty section renders the writeup's Real / Simulated / Not Claimed table verbatim (4 rows from `tools/build_honesty.py` -> `docs/js/honesty_table.js`; row count asserted in DOM). Cells stay in the source language by design — they are artifact text, not UI chrome. |
| 14 | `s11_title_card.png` | **MISSING — deferred by design** | script.md: "capture last, after all URLs exist" and it is a fixed-layout end card with no product UI — `tools/make_video.py` renders title cards during `--build`. Depends on deploy (GitHub PAT) + final notebook slug. Not capturable now. |
| 15 | `s16_attributed_starter_pet.png` (optional) | CAPTURED | `campaign.html#raw=0291e8ca0` — real starter photo `pet_01.jpg` rendered (decode-asserted) with the manifest credit line in the story card; attribution overlay per host rulings (threads 769579/770040). |

**Score: 13 of 15 checklist filenames captured faithfully (incl. the optional
s16); only s09a and s11 remain, both external artifacts by design (see below);
s02 captured with a headless tooltip deviation.**

## Extra captures (brief states not named in script.md)

| File | State |
|------|-------|
| `extra_dashboard_default.png` | Dashboard default, real bundle loaded (gallery of 12 + humility panel visible). |
| `extra_dashboard_luna_scored.png` | "Load demo pet (Luna)" → Run AI analysis: urgency/appeal/tiers/triage results. |
| `extra_campaign_roster_luna.png` | Campaign page for roster pet Luna via the real Publish flow (`#p=` fragment). |
| `extra_gallery_credit_badges.png` | Real starter-listings gallery — 12 cards, credit badge on every card. |
| `extra_bm_toggle_dashboard.png` | Dashboard in Bahasa Melayu after the EN|BM toggle (`lang=ms` + translated nav asserted). |
| `extra_post_pledge_campaign.png` | Campaign right after a simulated pledge (test card 4242…, progress + streak line + Donor-home CTA revealed). |

## UAT checklist (operator, in a real browser — `node tools/check_site.mjs` serves docs/ locally)

1. Dashboard loads with 12 gallery cards; every card shows the PetFinder.my credit badge. *(matches `extra_dashboard_default.png`, `extra_gallery_credit_badges.png`)*
2. Photo Lab: toggling any flag moves the score inside a fixed-width band; arm line says "rule-based" with the Gate G1 note. *(s01/s01b)*
3. Patron quiz (answers 2,1,1,1,1 in 1-based choice order — i.e. q1 option B then all option A): result list ranks **Luna first** with an RM/week amount and a fit reason mentioning the heuristic caveat. *(s05)*
4. Publish → campaign page shows Luna's story, 3 tips, RM25/50/100 tiers, one "recommended" badge. *(extra_campaign_roster_luna.png)*
5. Checkout modal shows the verbatim SIMULATED banner; empty card number is rejected client-side; `4242 4242 4242 4242` / `12/28` / `123` pays and the streak line appears. *(s06, extra_post_pledge_campaign.png)*
6. "Simulate bot burst" adds flagged rows with reasons to the safety panel. *(s09b)*
7. EN|BM toggle switches the whole dashboard to Malay and persists across reload. *(extra_bm_toggle_dashboard.png)*
8. `campaign.html#raw=0291e8ca0` renders Bobby's real photo + credit line; no download affordance beyond the 12-file subset exists anywhere on the site. *(s16)*
9. Demo corner: clicking the Pixel chip shows visibility-only + RM0 and disables nothing else; Kuro shows photo-help with a route button that scrolls to the Photo Lab and focuses the first flag checkbox; the severe-vector chip disables Publish (fixture has no roster identity). Editing any form field after a chip reverts to friendly mapping. *(s03/s04)*
10. After paying, "View your donor home →" appears on the campaign; donor home shows the streak + receipt table; the resurface panel lists 10 seeded donors with heuristic-labeled asks and verbatim provenance/honesty lines. *(s06b/s07)*
11. Urgency board ranks all 28 profiles and re-sorts on header clicks; honesty section shows the 4-row Real/Simulated/Not-claimed replica. *(s08/s10)*
12. DevTools Network tab shows zero requests outside the local origin during all of the above.

## Before `make_video.py --build`

The assembler refuses while any required screenshot is missing. As of the
P4-surfaces run only the two external artifacts remain (confirmed by
`python tools/make_video.py --dry` -> "DRY RESULT: PASS ... 2 screenshot(s)
still missing"):

- **s09a_cost_table.png** — writeup artifact (`out/cost_table.md`, all MEASURED
  tokens filled). Capture from the rendered writeup/notebook at submission time;
  it is not a site page and cannot be screenshotted from docs/.
- **s11_title_card.png** — end card rendered by `make_video.py --build` after
  deploy URLs exist (GitHub PAT + final notebook slug).

All former product gaps (s03, s04, s06b, s07, s08, s10) are now real captured
UI states: demo corner with staged-vector passthrough, donor home page,
resurface panel, urgency board, and the honesty-table replica. This document
intentionally does not fake any state — every CAPTURED row above was asserted
in-page before its PNG was written.
