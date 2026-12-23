# Model artifacts — `gbdt-v1` JSON contract

Trained LightGBM models are exported to dependency-free JSON so the static web
bundle (`docs/`) can run inference in the visitor's browser with no WASM, no
ONNX, and byte-exact parity with the Python trainer (Gate G4).

## Files

| file | purpose |
|---|---|
| `models/<name>.json` | the shipped gbdt-v1 model (loaded by `docs/js/model.js`) |
| `models/<name>.lgb.txt` | exact serialized LightGBM booster the JSON was derived from; **parity reference only**, never loaded by the web bundle |
| `models/manifest.json` | sha256 + size of every file, training timestamp UTC, CV metrics summary (copied from `out/*_metrics.json`), parity row source |

## Format `gbdt-v1` (frozen 2026-12-21)

```json
{
  "format": "gbdt-v1",
  "model_name": "m1_urgency",
  "task": "binary",                 // or "regression"
  "objective_link": "sigmoid",      // "sigmoid" for binary, "identity" for regression
  "n_features": 20,
  "feature_names": ["Type", "..."], // order defines the feature array layout
  "init_score": -0.35667494393873245,
  "trees": [ [node, node, ...], ... ],
  "categorical_maps": { "<feature>": { "<raw string value>": <int code> } },
  "impute_values": { "<numeric feature>": <training median or null> },
  "missing_rules": "human-readable note on the missingness policy",
  "provenance": { "lightgbm_version": "...", "exported_at_utc": "...", ... }
}
```

### Node encoding (flat array per tree, root at index 0)

- internal node: `{"f": <featureIdx>, "t": <threshold|null>, "l": <leftChildIdx>, "r": <rightChildIdx>, "nan_dir": "l"|"r"}`
- leaf node: `{"v": <value>}`
- child indices are absolute positions **within the same tree's array**.

### Prediction rule (exact float64 semantics)

At an internal node read `x = featureArray[node.f]`:

1. `x` is `null`, `undefined`, or `NaN` → follow `node.nan_dir` (default `"l"`).
2. otherwise if `x <= node.t` → go to `node.l`, else → `node.r`.

`predictRaw = init_score + sum(leaf value of every tree)`.
For `task: "binary"` the probability is `sigmoid(raw)` and is applied **only**
in the API layer (`docs/js/inference_api.js`). Parity testing compares RAW
scores; tolerance is `< 1e-9` max abs diff vs LightGBM's own `raw_score`
prediction (Gate G4, `tools/parity_test.py`) — no loosening allowed.

### Field notes

- `init_score`: LightGBM's raw-score offset (from `boost_from_average`).
  Derived **empirically** at export time from the booster itself via
  probe-row cross-checks (see `src/ml/export_js.py`), never guessed from docs.
- `categorical_maps`: raw string value → integer code, used by
  `docs/js/features.js` **before** tree evaluation (trees only ever see the
  encoded integers). Unmapped or missing values encode to `NaN` and route via
  `nan_dir`, mirroring `src/ml/features.py`.
- `impute_values`: frozen training medians for numeric features. Missingness
  policy: a numeric cell that is absent/null/unparseable is replaced by its
  median **before** encoding, so numeric `NaN` never reaches the trees (this
  removes any dependence on LightGBM's inference-time NaN behavior for nodes
  that never saw missing values during training). Categorical misses are not
  imputed; they encode to `NaN` and follow `nan_dir`.
- `missing_rules`: human-readable summary of the policy above.
- `validation` (optional): holdout statistics copied by script from
  `out/*_metrics.json` at export time (`oof_*`, shifted-holdout values, trust
  tiers, and for classifiers a decile `calibration` report). JS consumers must
  CITE these shipped numbers (e.g. interval half-widths) and never retype
  hand-copied ones — the RSNA lesson applies to model artifacts too.
- Only numeric `<=` splits exist in shipped models (the pipeline label-encodes
  categoricals); the exporter refuses trees containing categorical `==` splits.

## Manifest v2 (flat) + pedigree + blind_spots

`manifest.json` is FLAT: every model/artifact entry is a top-level key whose
value carries `"format"` and `"model_name"` (required by
`tools/build_site.mjs`, which validates any top-level object referencing a
`.json` file). Metadata keys (`format_version`, `updated_at_utc`) are scalars
and `blind_spots` is an array of honest limitation strings computed from the
training metrics at export time.

- `"file"` / `"reference_model_file"` are BARE filenames (siblings of
  manifest.json) so `build_site.mjs` can copy everything into `docs/models/`
  with no path rewriting. Only `*.json` files are copied — the `.lgb.txt`
  parity reference never ships to the web bundle.
- Every model entry carries a `pedigree` object: `{dataset, rows, cv_scheme,
  primary_metric, value, trust_tier}` (auto-derived from `out/*_metrics.json`).
- Training-artifact paths that stay in `out/` (parity rows, feature specs) are
  repo-relative.

## Appeal arm status — rule-based (Gate G1 failed)

There is deliberately NO appeal gbdt-v1 ensemble: Gate G1's pre-registered bar
was ensemble-mean OOF Spearman >= 0.30 on the pawpularity composition flags;
observed 0.0299 (ensemble RMSE 20.63 >= mean-baseline 20.59). Per protocol the
rule-based arm ships instead: `m2_appeal_rules.json` (`format:
"appeal-rules-v1"`) holds OLS coefficients fit on the 12 flags, photo defaults
(training modes), and a fixed honest band half-width = the linear model's own
OOF RMSE. `docs/js/inference_api.js` reports this arm as "rule-based" and will
pick up a `gbdt-v1-ensemble` entry automatically if one is ever exported
(mean = score, std = band half-width).

## Regenerating

```bash
.venv/Scripts/python.exe tools/measure_rss.py --label m1-full-train -- \
  .venv/Scripts/python.exe src/ml/train_urgency.py
.venv/Scripts/python.exe src/ml/export_js.py --booster out/m1_model.txt \
  --name m1_urgency --spec out/m1_feature_spec.json \
  --metrics out/m1_metrics.json --parity-rows-csv out/m1_parity_rows.csv
.venv/Scripts/python.exe tools/parity_test.py --n 2000   # Gate G4, must exit 0
```

Nothing in `models/` is hand-edited; `manifest.json` sha256s detect drift.

## Cohort-derived triage policy + label maps + roster v2

Three non-tree artifacts join the bundle (all registered flat in `manifest.json`):

- **`triage_policy.json`** (`format: triage-policy-v1`) — replaces the mock-era frozen
  triage constants, which were unreachable against shipped score ranges (rule-arm appeal
  ceiling ≈ 44.2 < the old 65/55 cuts made visibility-only dead code). Every cut is a
  deterministic quantile over real cohorts: urgency p75/p25 from the SHIPPED m1 model over
  the parity-excluded training rows (n=12,993); appeal p75/p25 from the exhaustive
  4,096-configuration reachable flag space (analytic bounds cross-checked). `docs/js/inference_api.js`
  reads it from the bundle at runtime and THROWS when absent; its exported
  `TRIAGE_THRESHOLDS` is a frozen mirror of the resolved numbers for checker parity — if
  the artifact changes, re-sync the mirror. Reason codes cite the artifact's basis strings.
- **`label_maps.json`** (`format: label-maps-v1`) — the app-layer mapper's conversion table
  (friendly form input → dataset-format raw profiles): type/breed/color/gender/state maps,
  code-meaning dictionaries exactly as the dataset codes them, declared unknown-breed and
  other-species fallbacks WITH their limitations, and the authoritative
  `field_to_source_column` note block. Omitted fields median-impute at encode time; color
  slots must be explicit 0 ("none").
- **`pet_roster.json`** (`format: pet-roster-v2`) — roster v2: the four site fixture pets
  (pet_id = luna/mochi/pepper/nibbles so Patron Match deep-links work; feature columns built
  through the real encoder from their fixture attributes via label_maps), two staged triage
  archetypes (`demo-showcase-calm`, `demo-neglected-lowlight` — coded feature vectors selected
  by documented rank rules over the real cohort, flag states at the rules' exact argmax/argmin
  reachable configurations; `staging_check.guarantee_met` records verification), and the ten
  deterministic pool pets. Every entry carries a `display{}` block (UI metadata; `photo` is a
  placeholder the web layer maps/replaces). Feature columns remain pure model input.

## Deploy path

`tools/build_site.mjs` (owned by the web workstream) validates this manifest
and copies `*.json` + manifest into `docs/models/`; the site's
`docs/js/inference_api.js` loads them same-origin (`../models/`), with a
settable base path for Node tests. `patronMatch` now ships for real (m3_patron_fit +
roster v2); it still throws "M3 pending" only when the model or roster is absent from
the bundle — never fakes.