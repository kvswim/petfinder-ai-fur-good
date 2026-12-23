# docs/models/ — shipped model artifacts (deployed site payload)

This directory is the **deployed copy** of the trained model artifacts the live
site loads at runtime (`docs/js/inference_api.js` fetches these files
same-origin). They are copied here from the repo-root `models/` by
`node tools/build_site.mjs` — edit the sources there, never here. Every entry is
sha256-pinned in `manifest.json` with its dataset pedigree and validation block;
the site's provenance badges cite exactly these values.

Contents:

- `manifest.json` — flat-v2 manifest: file, sha256, pedigree, blind_spots per model.
- `m1_urgency.json`, `m2_appeal_rules.json`, `m3_donate_prob.json`,
  `m3_donation_amount.json`, `m3_patron_fit.json`, `m3_churn_risk.json` — the
  shipped models in `gbdt-v1` export format (real JSON decision trees).
- `triage_policy.json` — cohort-derived triage cuts (the runtime refuses to guess
  thresholds when this is absent).
- `label_maps.json` — friendly-value → dataset-code maps for the app-layer form mapper.
- `pet_roster.json` — demo roster (site fixtures + staged triage archetypes + pool pets).
- `demo_donor_sample.json` — seeded synthetic donor sample powering the donor-home
  resurface panel (documented generator, seed 42; not real donor data).

The site's earlier mock-era placeholders (`mock_manifest.json`,
`mock_urgency.gbdt-v1.json`, `mock_appeal.gbdt-v1.json`) have been **removed**
from this directory: the live path is real-bundle inference (`USE_MOCK=false` in
`docs/js/app.js`). The mock reference implementation survives only as
`docs/js/mock_inference.js`, kept for tests — it runs entirely in memory and
loads no files from here.