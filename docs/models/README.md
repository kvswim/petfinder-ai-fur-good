# docs/models/ — mock model artifacts

These JSON files are **mocks** in the `gbdt-v1` format (the export format of
`src/ml/export_js.py`) so that the real `docs/js/inference_api.js` can load from
`docs/models/` with stable paths once it exists. Nothing here is a trained model.

- `mock_manifest.json` — lists mock models (`urgency`, `appeal`), their files, targets, and feature names.
- `mock_urgency.gbdt-v1.json`, `mock_appeal.gbdt-v1.json` — trivial single-split trees.

**Real artifacts are copied into this directory at deploy time by a build step to be added later.**
Until then the site runs on `docs/js/mock_inference.js` (see the `USE_MOCK` flag in `docs/js/app.js`).