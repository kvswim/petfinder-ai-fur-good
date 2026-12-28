*DRAFT v1 (skeleton) - finalize via script-injected numbers at P6; word budget 1500*

# BrightPaws: The Entry That Puts Its Models on Trial

Most entries show a sponsor board with one urgency score behind it. BrightPaws leads with the models themselves, in public, under interrogation. A visitor scrubs photo knobs and watches the shipped appeal rules respond inside an honest band. Every number carries a badge citing its dataset, validation scheme, metric, and trust tier. The triage card sometimes refuses to raise money for a pet. Two pre-registered checks failed, and we ship those failures beside the wins. The site is static, inference runs in the visitor's browser, and hosting costs $0 per month.

## Real / Simulated / Not Claimed

| Real | Simulated | Not claimed |
|---|---|---|
| M1 urgency trained on 14,993 real adoption records | Donor behavior from a documented seeded generator (seed 42) | Any fundraising or adoption lift |
| Grouped and shifted holdout metrics as printed here | Stripe test-mode checkout UI, watermarked SIMULATED | That the 12 photo flags predict popularity (Gate G1 failed) |
| sha256-pinned model files; browser parity max diff 0.0 on carved rows | Injected bot traffic; fictional sponsor brands | Real-world bot-detection performance |
| Client-side inference, $0/month static hosting | Pledges and streaks stored only in your browser | Predicted donation amounts (indicative only under shift) |

## Data Science & Modeling

Every metric names its trust tier: random-holdout, shifted-holdout, or read-back. Gates were pre-registered before fitting and logged in experiments/ledger.md before any tuning work.

**M1 urgency (long-stay risk).** LightGBM on the real Adoption Prediction dataset, 14,993 rows, with 2,000 parity rows carved out before training and every fold. Label: AdoptionSpeed at or above 3. Validation is StratifiedGroupKFold, 5 folds, grouped by RescuerID so no rescuer sits on both sides. OOF ROC AUC 0.6851 (random-holdout), fold range 0.6698 to 0.7138, log loss 0.6449 (random-holdout). Isotonic calibration moved Brier from 0.2255 to 0.2242 (random-holdout). A public Kaggle CPU kernel replicated the fit; read-back AUC 0.6825, delta 0.0026 inside a pre-set ±0.02 tolerance (read-back). Classes are near-balanced at 49.7% positive, so we report AUC and Brier only; accuracy carries no information.

**M2 appeal: Gate G1 FAILED, and that is the finding.** We trained a 5-member ensemble on the 12 Pawpularity composition flags (8,496 training rows after carving 1,416 parity rows). The pre-registered floor was ensemble-mean OOF Spearman of 0.30. Observed: 0.0299 (random-holdout), members 0.0280 to 0.0323. Ensemble RMSE 20.629 did not beat the mean-predictor baseline of 20.587 (random-holdout). Decision, logged before tuning: ship a rule-based tips arm fitted on the same flags, OOF RMSE 20.596 (random-holdout), with a fixed band at the honest error width. The Photo Lab labels this arm "rule-based" in the UI and offers ranking guidance, never a popularity forecast.

**M3 donor bundle: Gate G2 PASSED.** No public donor data exists, so behavior comes from a seeded generator (seed 42) with five documented personas: steady weekly 30%, big once 20%, social spreader 20%, cause first 18%, casual 12%. We trained on regime A (30,740 rows) and tested on shifted regime B (44,535 rows). Patron-fit AUC 0.6965 under shift versus 0.6745 within-regime (shifted-holdout), above the pre-registered 0.65 floor. Donation probability: shifted AUC 0.7672 (shifted-holdout); OOF Brier 0.2026, max decile gap 0.0835 (random-holdout). Churn is weak and we say so: AUC 0.5846 (shifted-holdout), using a first-half snapshot protocol that cannot read its own label. Amount predictions degrade under shift, Spearman 0.1577 versus 0.3160 within-regime; the UI labels them indicative only.

**M4 bot filter: Gate G3 PASSED on rules.** On 2,000 held-out simulated sessions (30% injected bots), native thresholds ported from the shipped JS flagged bursts and sub-human gaps at 100%, repeat floods at 96.1%, overall recall 0.9878 at FP rate 0.0, precision 1.0 (random-holdout on simulated data). An IsolationForest cross-check failed as a detector, recall 0.0455; it ships nowhere and is reported as evidence that the simple rules earned their place.

**Parity.** Each model exports to sha256-pinned JSON listed in models/manifest.json. tools/parity_test.py compares Python and browser scorers on carved rows; measured max absolute difference 0.0 — n=2,000 carved rows each for the four model tasks, while the churn task uses its own 469-row donor-level carve (parity suite). Total payload: 1.39 MB raw across ten bundled JSON artifacts (five models plus five support files), 0.28 MB gzipped (measured locally).

## Impact & Viability

In the production design, pet lovers pay and shelters receive through PetFinder.my's own channels; the site never holds money. The demo names every hook: a Stripe test-mode checkout watermarked SIMULATED, donor behavior from the seeded generator above, and fictional sponsor brands. Repeat giving runs through Patron Match streaks and a resurface panel that explains each return visit with a modeled reason. Abuse protection is the M4 rules arm; a demo button replays a bot burst so judges can watch flags fire. Client-side rate limits are advisory, and we say so rather than overselling them. We claim no fundraising lift because we measured none. The honest claim is narrower: triage declines to spend donor attention where the model sees little need, and every cost line stays open for audit.

## Functionality & UX

Four interactive surfaces carry the entry. Photo Lab: scrub composition knobs and watch the shipped rule arm move a score inside an honest band. Provenance badges: hover any number for dataset, rows, CV scheme, metric, and trust tier, sourced from the public manifest; a humility panel lists known miss rates, including that 39.8% of long-stay pets are missed at the default threshold (random-holdout). Patron Match: a five-question quiz maps a giving persona to ranked pets with suggested weekly amounts and fit reasons, labeled with its synthetic provenance. Triage card: routes each pet to fundraise, photo help, or visibility only, with reason codes; it declines cute low-risk kittens by design. Judges can score any fresh listing through the same in-browser path. The site needs no account, install, or backend, and stays online through judging.

## Operating Cost & Margin

Host-requested comparison (discussion thread 768559): Option A, a third-party API per analysis; Option B, this design with static hosting and client-side inference.

| Component | A: third-party API | B: BrightPaws |
|---|---|---|
| Hosting/month | 5 | $0 (GitHub Pages) |
| Per-analysis inference | 0.001125 | $0; runs on visitor device, median 0.0623 ms |
| Bandwidth | bundled above | first visit 1.627 MB; models 0.28 MB gzipped |
| Maintenance/month | 4-8 | 0-2 |

Break-even: let F be our fixed monthly cost and s the per-analysis saving versus the API, so s equals c_api because our marginal cost is about $0. Then N* = F / s analyses per month before Option A costs more than ours. With $0 hosting, F is maintenance labor plus CDN overflow at $0 at demo scale beyond free tiers. Caveats we state plainly: free tiers and their terms change; client-side inference moves compute to the visitor's device and battery; API list prices were captured on 2026-12-23; and any cost figure involving M3 or M4 prices compute only, not proven lift; CDN egress carries no per-GB charge: the priced comparator bills overage per million requests ($0.30/M) and CPU-ms ($0.02/M), not per GB; no public per-GB CDN rate was capturable on 2026-12-23.

## Limitations

The donor layer is synthetic: a seeded generator with documented assumptions, carrying real pet features but no real donors. The churn signal is weak at 0.5846 (shifted-holdout) and drives only gentle UI nudges. The appeal gate failed: the 12 flags carry no meaningful popularity signal, so tips ship as fitted rules behind an honest error band. Bot-filter numbers come only from simulated logs; we never observed real traffic. No temporal validation exists because the dataset has no listing-date column anywhere; every headline number is random-holdout and could drift under intake-season shift. Amount predictions are indicative under distribution shift, and M1 misses 39.8% of long-stay pets at the default threshold (random-holdout).

## Attachments

- Cover image: video/cover.png
- Screenshots mapped to video scenes (current single S1-S11 system, per video/script.md): S1 Photo Lab s01_photolab_initial_kuro.png + mid-scrub variant s01b_photolab_midscrub_kuro.png; S2 provenance hover s02_photolab_provenance_hover_kuro.png; S3 triage decline s03_triage_decline_pixel.png; S4 triage routing s04_triage_route_kuro_photohelp.png; S5 Patron Match s05_patronmatch_luna_result.png; S6 pledge + streak s06_checkout_simulated_luna.png + s06b_streak_week1_donorhome.png; S7 resurface s07_resurface_panel_week2.png; S8 urgency board s08_urgency_board.png; S9 cost cards gen://cost_card_1.png + gen://cost_card_2.png (rendered by tools/make_video.py at build) plus captured s09b_botburst_flags.png; S10 honesty close s10_honesty_close.png; S11 end card gen://end_card.png (build-time generated).
- Notebook: kaggle.com/code/kvswim/petfinder-fur-good-entry kvswim/petfinder-fur-good-entry
- Live demo: https://kvswim.github.io/petfinder-ai-fur-good/; video: {VIDEO_URL}
- Evidence pack: models/manifest.json, out/m1_metrics.json, out/m2_metrics.json, out/m3_metrics.json, out/m4_metrics.json, out/parity_results.json, experiments/ledger.md
- Data use: the demo displays a curated 12-photo starter subset and attributed starter listing rows under official-FAQ permission (thread 772118); no PetFinder data is offered for download, the site has no photo/profile export; model artifacts ship per host rulings 772183/772167 with provenance in models/manifest.json.


> assumption values captured 2026-12-23 from vendor pages; see docs/assumptions.json for sources
