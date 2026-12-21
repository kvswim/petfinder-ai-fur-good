#!/usr/bin/env python
"""Gate G4: Python-vs-Node parity test for every gbdt-v1 model in models/.

For each model listed in <models-dir>/manifest.json that carries a ``parity``
section:
  1. Load its raw-row CSV (rows held out from ALL fitting — see the row file's
     provenance, e.g. out/m1_parity_rows.csv carved out with seed 42 before CV).
  2. Sample up to --n rows (seed 42; all rows if fewer).
  3. Python side: encode each raw profile cell-by-cell through
     src/ml/features.encode_value (the reference mirror of the JS encoder),
     then predict RAW scores with LightGBM reloaded from the shipped
     models/<name>.lgb.txt reference.
  4. Node side: a generated .mjs harness imports docs/js/model.js +
     docs/js/features.js, rebuilds the same feature arrays from the raw
     profiles, and prints predictRaw for each row.
  5. Compare RAW scores (sigmoid is never applied here).

Exit 0 only if every model's max abs diff < --tol (default 1e-9). No
tolerance loosening: a failure means an honest bug in exporter, encoder, or
evaluator.
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

import lightgbm as lgb  # noqa: E402
from features import encode_value  # noqa: E402

HARNESS_TMPL = """\
import {{ readFileSync }} from "node:fs";
import {{ predictRaw }} from {model_js!r};
import {{ buildFeatureArray }} from {features_js!r};

const model = JSON.parse(readFileSync(process.argv[2], "utf8"));
const rows = JSON.parse(readFileSync(process.argv[3], "utf8"));
const out = rows.map((p) => predictRaw(model, buildFeatureArray(p, model)));
process.stdout.write(JSON.stringify(out));
"""


def sanitize(obj):
    """Recursively replace non-finite floats with None (strict JSON for Node)."""
    if isinstance(obj, dict):
        return {k: sanitize(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [sanitize(v) for v in obj]
    if isinstance(obj, float) and not math.isfinite(obj):
        return None
    return obj


def py_encode_rows(rows: list[dict], spec: dict) -> np.ndarray:
    """Cell-by-cell encoding through the shared reference encoder."""
    arr = np.full((len(rows), len(spec["feature_names"])), np.nan, dtype=np.float64)
    fmap = {f["name"]: (f["kind"], f.get("map")) for f in spec["features"]}
    for i, profile in enumerate(rows):
        for j, name in enumerate(spec["feature_names"]):
            kind, m = fmap[name]
            arr[i, j] = encode_value(profile.get(name), kind, m)
    return arr


def run_node_harness(model_path: Path, rows_path: Path, workdir: Path) -> list[float]:
    # Node ESM import specifiers accept file:// URLs directly (Windows-safe).
    model_js = (REPO / "docs" / "js" / "model.js").as_uri()
    features_js = (REPO / "docs" / "js" / "features.js").as_uri()
    harness = workdir / f"harness_{model_path.stem}.mjs"
    harness.write_text(
        HARNESS_TMPL.format(model_js=model_js, features_js=features_js),
        encoding="utf-8",
    )
    proc = subprocess.run(
        ["node", str(harness), str(model_path), str(rows_path)],
        capture_output=True, text=True, timeout=300, cwd=str(REPO),
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node harness failed (rc={proc.returncode}):\n{proc.stderr[-2000:]}")
    return json.loads(proc.stdout)


def check_model(entry: dict, models_dir: Path, spec_path: Path, n: int,
                seed: int, tol: float, workdir: Path) -> dict:
    name = entry["model_name"] if "model_name" in entry else Path(entry["file"]).stem
    model_path = REPO / entry["file"]
    ref_path = REPO / entry.get("reference_model_file", f"models/{name}.lgb.txt")
    rows_csv = REPO / entry["parity"]["rows_csv"]
    seed = int(entry["parity"].get("seed", seed))

    df = pd.read_csv(rows_csv)
    if len(df) > n:
        df = df.sample(n=n, random_state=seed).reset_index(drop=True)
    rows = sanitize(json.loads(df.to_json(orient="records")))

    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    x_py = py_encode_rows(rows, spec)

    booster = lgb.Booster(model_file=str(ref_path))
    ref_names = list(booster.feature_name())
    if ref_names != spec["feature_names"]:
        raise RuntimeError(f"{name}: reference booster features != spec order")
    py_raw = booster.predict(x_py, raw_score=True)

    with tempfile.TemporaryDirectory(dir=workdir) as td:
        rows_path = Path(td) / "rows.json"
        rows_path.write_text(json.dumps(sanitize(rows)), encoding="utf-8")
        node_raw = np.asarray(run_node_harness(model_path, rows_path, workdir),
                              dtype=np.float64)

    if node_raw.shape != py_raw.shape:
        raise RuntimeError(f"{name}: shape mismatch {node_raw.shape} vs {py_raw.shape}")
    diff = np.abs(node_raw - py_raw)
    max_diff = float(np.max(diff)) if diff.size else 0.0
    n_nan_mismatch = int(np.sum(np.isnan(py_raw) != np.isnan(node_raw)))
    ok = (max_diff < tol) and n_nan_mismatch == 0 and np.all(np.isfinite(py_raw))
    return {
        "model": name,
        "rows_checked": int(len(rows)),
        "rows_source": entry["parity"]["rows_csv"],
        "seed": seed,
        "max_abs_diff": max_diff,
        "nan_routing_mismatches": n_nan_mismatch,
        "pass": bool(ok),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--models-dir", default=str(REPO / "models"))
    ap.add_argument("--spec", default=str(REPO / "out" / "m1_feature_spec.json"))
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--tol", type=float, default=1e-9)
    args = ap.parse_args()

    models_dir = Path(args.models_dir)
    manifest_path = models_dir / "manifest.json"
    if not manifest_path.exists():
        print(f"no manifest at {manifest_path}")
        return 1
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    entries = list(manifest.get("models", {}).values())
    if not entries:
        print("manifest lists no models")
        return 1

    spec_path = Path(args.spec)
    workdir = REPO / "out" / "tmp_scripts"
    workdir.mkdir(parents=True, exist_ok=True)

    results = []
    for entry in entries:
        name = entry.get("file", "?")
        if "parity" not in entry:
            print(f"[skip] {name}: manifest entry has no parity section")
            continue
        try:
            res = check_model(entry, models_dir, spec_path, args.n, args.seed,
                              args.tol, workdir)
        except Exception as exc:  # report and fail the gate loudly
            results.append({"model": name, "pass": False, "error": str(exc)})
            continue
        results.append(res)

    print(f"\n{'model':<28} {'rows':>6} {'max_abs_diff':>14} {'nan_mismatches':>15}  verdict")
    all_ok = True
    for r in results:
        if not r.get("pass"):
            all_ok = False
            print(f"{r['model']:<28} {'-':>6} {r.get('error', 'FAIL'):>14} "
                  f"{'-':>15}  FAIL: {r.get('error', '')}")
        else:
            print(f"{r['model']:<28} {r['rows_checked']:>6} {r['max_abs_diff']:>14.3e} "
                  f"{r['nan_routing_mismatches']:>15}  {'PASS' if r['pass'] else 'FAIL'}")

    out_json = {"tolerance": args.tol, "results": results,
                "all_pass": all(r.get("pass") for r in results) and bool(results)}
    out_path = REPO / "out" / "parity_results.json"
    out_path.write_text(json.dumps(out_json, indent=2), encoding="utf-8")
    print(f"\nwrote {out_path.relative_to(REPO).as_posix()}; "
          f"Gate G4 {'PASS' if out_json['all_pass'] else 'FAIL'}")
    return 0 if out_json["all_pass"] else 2


if __name__ == "__main__":
    raise SystemExit(main())