# Demo Video Production Plan (v2, aligned to Revision 2 + current roster)

Untracked draft; owner commits. Hard cap 3:00. Structure is fixed by plan Revision 2: open on the
Photo Lab scrub (0:00-0:30), then the triage decline card, then Patron Match plus the returning-donor
resurface shot. Commodity surfaces (urgency board, simulated checkout, bot-burst button, cost table)
appear only as texture scenes 8-9.

Model-chip language everywhere — positive phrasing ONLY (there is no ONNX anywhere in this project):
**"gbdt-v1 sha256-pinned JSON trees + rules-arm coefficients, manifest-verified"**. The Photo Lab
honesty line is fixed: knobs move a fitted-rules score inside a fixed band derived from OOF error;
no popularity-forecast claims, ever.

Fixtures (real roster ids from models/pet_roster.json v2, deep-link targets; display.name values
verified against the artifact, not assumed):
- `demo-showcase-calm` = Pixel, 1-month-old cat (roster Age=1; display.name "Pixel (showcase archetype)"),
  showcase archetype; staged reachable config for the triage `visibility_only` branch (calm urgency
  0.040, appeal 44.2 at/above the policy config-space p75 cut).
- `demo-neglected-lowlight` = Kuro, 5y dog (roster Age=60; display.name "Kuro (neglected archetype)"),
  neglected archetype; staged for the `photo_help_low_appeal` branch (appeal 29.3 below policy p25 cut).
  Used for both the opening Photo Lab scrub and the routing beat, so scenes 1-2 and 4 tell one
  continuous story.
- FLAG STAGING LOCATIONS (read-only contract for capture tooling): each archetype entry carries its
  exact 12-flag photo configuration in BOTH places — top-level fields (what docs/js inference_api
  reads for triage/appeal scoring) and the additive `display.flags` mirror (UI convenience; same
  build-time source, cannot drift). Capture states may read either; they are identical.
- `luna` = Luna, 6y cat, Patron Match target for the streak/resurface beats. Fallback if the
  persona-to-pet ranking on the day differs: `mochi` (1y dog); re-capture S05-S07 only.

Scene <-> UI-state mapping for capture_screenshots.mjs (post web-layer surfaces):
dashboard demo-corner chips load the archetype pets by pet_id (S1/S3/S4 entry states); triage decline
card = s03 (demo-showcase-calm); donor-home resurface panel = s07 (now backed by rankResurface:
weak-signal churn risk + HEURISTIC-labeled suggested asks); urgency board ranked table = s08;
honesty table = s10. S9's cost beat (two cards) and S11's end card are GENERATED at build time by
tools/make_video.py (gen:// slots, artifact-sourced numbers) — they need no capture; every remaining
scene slot maps to a producible captured state.

## Scenes

### S1 - Photo Lab scrub (cold open) — 20s
- surface: Photo Lab drawer over Kuro's campaign editor (`docs/index.html` dashboard path)
- fixture/roster pet: `demo-neglected-lowlight` (Kuro)
- exact UI state: open the site, deep-link to Kuro's listing, open Photo Lab; model chip visible in
  the panel header; drag Focus knob to max, then Blur knob down one step; score value and fixed
  honest band update live each drag; tips list shows exactly 3 rule-based suggestions
- screenshot: `docs/screenshots/s01_photolab_initial_kuro.png` (before any drag), plus mid-scrub
  variant `docs/screenshots/s01b_photolab_midscrub_kuro.png`
- narration: "This editor runs on shipped JSON model files. Every knob moves a fitted score inside an honest band."
- rubric point: Data Science & Modeling (models do visible genuine work) + Functionality & UX; this is the 0-30s shortlisting hook

### S2 - Provenance hover + humility glimpse — 10s
- surface: same Photo Lab page; provenance badge component (`docs/js/provenance.js`)
- fixture/roster pet: Kuro (same page, no navigation)
- exact UI state: hover the appeal score badge, tooltip expands showing dataset name, row count, CV
  scheme, metric value, trust tier from models/manifest.json; then scroll one notch to the humility
  panel and pause on the long-stay miss-rate line (39.8% at default threshold)
- screenshot: `docs/screenshots/s02_photolab_provenance_hover_kuro.png`
- narration: "Hover any number to see its dataset, validation scheme, metric, and trust tier. Failures stay visible."
- rubric point: "Real" ethos; Writeup coherence (UI matches writeup tables); radical-honesty differentiation

### S3 - Triage decline card — 20s
- surface: Triage decision card (`triage(profile)` pure client rules over M1+M2 outputs)
- fixture/roster pet: `demo-showcase-calm` (Pixel)
- exact UI state: from a dashboard demo-corner chip deep-linking `demo-showcase-calm`, open Pixel's
  triage card; it resolves to intervention `visibility_only` with the line "Visibility only. Costs
  RM0." and reason codes citing the cohort-derived policy cuts (calm urgency < p25, appeal >= config
  p75); confirm no donate button renders on this card; click one share/visibility action
- screenshot: `docs/screenshots/s03_triage_decline_pixel.png`
- narration: "Pixel is calm and photogenic. The triage card declines fundraising for him. Visibility only, costs RM0."
- rubric point: Impact & Viability (model allocates scarce donor attention); visible anti-pattern inversion vs score-everything entries

### S4 - Triage routing to photo help — 15s
- surface: Triage card again, then back into Photo Lab
- fixture/roster pet: `demo-neglected-lowlight` (Kuro)
- exact UI state: open Kuro's triage card; it resolves to `photo_help_low_appeal` ("Fix photos first")
  with reason codes; click the route button that returns to the Photo Lab already open in S1 session;
  show the card re-evaluating after a knob improvement (state may flip toward fund/campaign-ready)
- screenshot: `docs/screenshots/s04_triage_route_kuro_photohelp.png`
- narration: "Kuro waits longer and his photos undersell him. The card routes him to photo help first."
- rubric point: DS & Modeling (M1+M2 compounding); Functionality & UX (one coherent loop, not isolated widgets)

### S5 - Patron Match quiz to match — 20s
- surface: Patron Match panel (`patronMatch(bundle, persona)` pure function over the M3 bundle)
- fixture/roster pet: `luna` (fallback `mochi`)
- exact UI state: fresh localStorage profile; take the 5-question giving-style quiz; result card shows
  persona label, ranked matches with Luna first, suggested weekly amount, and a plain-language fit
  reason; synthetic-provenance label chip visible on the panel
- screenshot: `docs/screenshots/s05_patronmatch_luna_result.png`
- narration: "A short quiz maps your giving style to one pet. Your match: Luna, with a reason."
- rubric point: Community Engagement award (personalized recurring hook); DS & Modeling via M3 patron-fit (shifted-holdout AUC 0.6965)

### S6 - First recurring pledge + streak — 15s   [RE-CUT to shipped reality]
- surface: Patron Match result -> Simulated Checkout modal, then Donor Home
- fixture/roster pet: `luna`
- re-cut rationale (synced with tools/make_video.py SCENES): no "RM2/week" tier exists in the
  shipped ladder — RM25/RM50/RM100 are ONE-TIME campaign asks, and recurring weekly amounts come
  from patronMatch's documented HEURISTIC (round(5 + 20*w_recurring), labeled as such in the UI).
  The beat keeps the patron-pledge framing with that label visible in-frame.
- exact UI state: from S5's result card, start Luna's suggested weekly pledge; checkout modal opens
  AT the patron-suggested amount with SIMULATED watermark AND the heuristic ask-label clearly in
  frame; complete; land on Donor Home showing streak Week 1 and the receipt card (amount + label)
- screenshot: `docs/screenshots/s06_checkout_simulated_luna.png`, `docs/screenshots/s06b_streak_week1_donorhome.png`
- narration: "The suggested weekly ask is a labeled heuristic. Checkout stays simulated and clearly marked."
- rubric point: Safe/labeled-simulation compliance shown in one beat; Premium Feature analog (recurring commitment)

### S7 - Returning donor resurface — 20s   [FACT-CHECKED against docs/js/donor.js]
- surface: Donor Home + Resurface Panel (donor.js renderGiving + renderResurfacePanel)
- fixture/roster pet: `luna` — receipts/streak ONLY; the ranked panel lists synthetic-sample DONORS,
  not pets (donor.js resolves pet names for receipts via FIXTURE_PETS, never in the ranked table)
- exact UI state: return visit (same browser profile, next-week state via the site's date advance or
  a fresh seeded session); Donor Home shows streak Week 2 + updated receipt card; Resurface Panel
  (rankResurface over models/demo_donor_sample.json — the seeded SYNTHETIC sample only, top 10 rows)
  ranks returning donors by weak-signal churn risk: donor id, risk to 3 decimals, suggested ask as
  "RM{n}" WITH a heuristic badge (never bare), and the row's verbatim reason string; below the table
  the artifact's pedigree provenance line ("synthetic seeded sample of generator regime A; not real
  donor data") and the model's honesty band-note rendered verbatim (shifted-holdout AUC 0.5846,
  H1-snapshot protocol). Rows are display-only — there is NO replay click handler in shipped code, so
  no on-screen "one-click replay" beat; if the bundle/sample is missing the panel degrades to an
  honest unavailable notice with zero fabricated rows.
- screenshot: `docs/screenshots/s07_resurface_panel_week2.png`
- narration: "Return visits grow your streak, and the panel surfaces at-risk donors with honest, labeled scores."
- rubric point: Community Engagement award evidence (repeat-user streak + radical honesty: weak-signal
  churn line and heuristic-labeled asks rendered verbatim from artifacts)

### S8 - Urgency board texture — 10s
- surface: Urgency Board (roster pool pets demo-01..demo-10)
- fixture/roster pet: pool pets, no single focus
- exact UI state: slow pan down the ranked board; at least one provenance badge hover visible mid-pan
- screenshot: `docs/screenshots/s08_urgency_board.png`
- narration: "One model ranks every listing by long-stay risk, trained on real adoption records."
- rubric point: DS & Modeling texture (M1 OOF AUC 0.6851 grouped CV); commodity part shown, not headlined

### S9 - Cost table + bot burst — 20s   [s09a now GENERATED at build time]
- surface: cost cards (generated), then Bot-Burst demo button (M4 rules arm)
- fixture/roster pet: none (dashboard-level surfaces)
- exact UI state: two build-time-rendered text-panel cards carry the KEY MEASURED rows — hosting $0/month
  (GitHub Pages); inference $0 server-side with median/p90 ms + Node-reference provenance note; first-visit
  raw/gzip MB; Option A comparator price ($0.001125 Gemini post-increase worst case; documented floor from
  the assumptions notes) and symbolic break-even N* = F / s — every number parsed at build time from
  out/cost_table.md + out/writeup_values.json (+ docs/assumptions.json notes), each card visibly labeled
  "(measured 2026-12)" with the capture-date/source stamp line; then click the bot-burst button; simulated
  pledge flood runs; M4 flag reasons appear (sub-human interval, burst, impossible fill timing); held-count
  increments
- screenshots: `gen://cost_card_1.png`, `gen://cost_card_2.png` (RENDERED by tools/make_video.py at build —
  no capture needed) + captured `docs/screenshots/s09b_botburst_flags.png`
- narration: "Hosting costs nothing because scoring runs in your browser. Bot bursts get flagged."
- rubric point: Operating Cost & Margin (host-requested break-even framing lives in the writeup, not here) + Safe ethos

### S10 - Honesty close — 15s
- surface: Real / Simulated / Not claimed panel (same table as the writeup)
- fixture/roster pet: Luna's card fades up behind the panel
- exact UI state: static hold on the full table; camera-free, no interaction
- screenshot: `docs/screenshots/s10_honesty_close.png`
- narration: "We label what is real, what is simulated, and what we do not claim."
- rubric point: Writeup & Video + host ethos; the credibility beat that separates us from hype demos

### S11 - Title card / artifacts — 15s   [GENERATED at build time; artifact-only, no URL dependencies]
- surface: end card (fixed layout, no product UI)
- fixture/roster pet: none
- exact UI state: project name; then lines naming each artifact WITHOUT unresolvable URLs: notebook at
  kaggle.com/code/kvswim/petfinder-fur-good-entry (parsed from notebook/kernel-metadata.json); repo
  github.com/kvswim/petfinder-ai-fur-good with Pages demo at kvswim.github.io/petfinder-ai-fur-good;
  writeup "linked in the Kaggle submission"; license line (MIT code / CC BY 4.0 documentation); starter-data
  attribution line from docs/img/photos/manifest.json when present. The {DEMO_URL}/{VIDEO_URL} tokens are
  GONE from this beat — operator uploads/pastes those URLs into YouTube metadata, not the frame.
- screenshot: `gen://end_card.png` (RENDERED by tools/make_video.py at build — no capture needed)
- narration: "Everything is public: the writeup, notebook, code, and live site."
- rubric point: Writeup & Video logistics + rule compliance (accreditation) visible on screen

## Master screenshot capture checklist (ordered page states, one session)

Capture at 1920x1080, browser chrome hidden, after models/manifest.json ships with the site build.
Order matters because S06b/S07 depend on session state from S06.

1. `s01_photolab_initial_kuro.png` - deep-link `demo-neglected-lowlight`, Photo Lab open, no drags yet
2. `s01b_photolab_midscrub_kuro.png` - Focus maxed, Blur lowered one step, band visible
3. `s02_photolab_provenance_hover_kuro.png` - badge tooltip expanded; humility panel in frame
4. `s03_triage_decline_pixel.png` - `demo-showcase-calm` card resolved to visibility_only, RM0 line, no donate button
5. `s04_triage_route_kuro_photohelp.png` - Kuro card on photo_help_low_appeal with reason codes and route button
6. `s05_patronmatch_luna_result.png` - quiz result, Luna first, weekly amount, fit reason, synthetic-provenance chip
7. `s06_checkout_simulated_luna.png` - checkout modal open at Luna's patron-suggested weekly amount; heuristic ask-label AND SIMULATED watermark in frame
8. `s06b_streak_week1_donorhome.png` - Donor Home right after pledge, streak Week 1, receipt card
9. `s07_resurface_panel_week2.png` - return visit state: Donor Home streak Week 2 + receipt card; resurface panel top-10 synthetic-sample donors with heuristic badges and the pedigree/honesty band-note lines visible
10. `s08_urgency_board.png` - ranked board top section with one badge hover
11. ~~`s09a_cost_table.png`~~ SUPERSEDED — the s09a cost beat is now GENERATED at build time by tools/make_video.py from out/cost_table.md + out/writeup_values.json (+ docs/assumptions.json notes); no capture needed
12. `s09b_botburst_flags.png` - mid-burst with flag reasons and held-count visible
13. `s10_honesty_close.png` - full Real/Simulated/Not-claimed table
14. ~~`s11_title_card.png`~~ SUPERSEDED — the s11 end card is now GENERATED at build time, naming artifacts only (notebook/repo/Pages/writeup/license/attribution); no capture needed, no {DEMO_URL}/{VIDEO_URL} dependency
15. optional `s16_attributed_starter_pet.png` - one starter-dataset pet with attribution overlay, only if the
    operator confirms photo usage; host ruled demo+video photos OK with accreditation (thread 770040)

## TTS narration script (one plain-text block for PowerShell System.Speech)

Feed one line at a time to `System.Speech.Synthesis.SpeechSynthesizer` (`SpeakAsync` per non-empty
line, ~0.8s pause between lines). Total speech is about 75 seconds at a normal rate; the remaining
runtime is on-screen action and pauses. Lines map to scenes S1-S11 in order.

```text
This editor runs on shipped JSON model files. Every knob moves a fitted score inside an honest band.
Hover any number to see its dataset, validation scheme, metric, and trust tier. Failures stay visible.
Pixel is calm and photogenic. The triage card declines fundraising for him. Visibility only, costs RM0.
Kuro waits longer and his photos undersell him. The card routes him to photo help first.
A short quiz maps your giving style to one pet. Your match: Luna, with a reason.
The suggested weekly ask is a labeled heuristic. Checkout stays simulated and clearly marked.
Return visits grow your streak, and the panel surfaces at-risk donors with honest, labeled scores.
One model ranks every listing by long-stay risk, trained on real adoption records.
Hosting costs nothing because scoring runs in your browser. Bot bursts get flagged.
We label what is real, what is simulated, and what we do not claim.
Everything is public: the writeup, notebook, code, and live site.
```

## Runtime math (proof of <= 3:00)

| Scene | Seconds | Cumulative |
|---|---|---|
| S1 Photo Lab scrub | 20 | 0:20 |
| S2 Provenance hover | 10 | 0:30 |
| S3 Triage decline | 20 | 0:50 |
| S4 Triage routing | 15 | 1:05 |
| S5 Patron Match | 20 | 1:25 |
| S6 Pledge + streak | 15 | 1:40 |
| S7 Resurface | 20 | 2:00 |
| S8 Urgency board | 10 | 2:10 |
| S9 Cost table + bot burst | 20 | 2:30 |
| S10 Honesty close | 15 | 2:45 |
| S11 Title card | 15 | 3:00 |

Total = 180s = exactly the 3:00 cap. Narration totals ~150 words (~75s spoken), leaving action beats
inside every scene. Pre-decided trim if the record overruns: shorten S9 to 15s (drop the cost-table
hold) and S2 to 8s, which buys 7s of slack without touching the Revision-2 headline order.
