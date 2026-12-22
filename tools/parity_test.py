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
    fmap = {f["name"]: (f["kind"], f.get("map"), f.get("impute")) for f in spec["features"]}
    for i, profile in enumerate(rows):
        for j, name in enumerate(spec["feature_names"]):
            kind, m, impute = fmap[name]
            arr[i, j] = encode_value(profile.get(name), kind, m, impute)
    return arr


def inject_missing(rows: list[dict], spec: dict, fraction: float, seed: int) -> list[dict]:
    """Blank random cells (set to None) to exercise the frozen missingness policy."""
    rng = np.random.default_rng(seed)
    out = []
    for profile in rows:
        p2 = dict(profile)
        for f in spec["features"]:
            if rng.random() < fraction:
                p2[f["source_column"]] = None
        out.append(p2)
    return out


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


def resolve_artifact(path_str: str, models_dir: Path) -> Path:
    """Manifest v2 stores bare filenames (siblings of manifest.json); v1 stored
    repo-relative paths. Absolute paths pass through. Bare names resolve next
    to the manifest so docs/models/ copies work unchanged."""
    p = Path(path_str)
    if p.is_absolute():
        return p
    if "/" in path_str or "\\" in path_str:
        return REPO / path_str
    return models_dir / p.name


def iter_manifest_entries(manifest: dict):
    """Flat v2 entries (top-level objects with format/model_name) or legacy nested."""
    legacy = manifest.get("models")
    if isinstance(legacy, dict) and legacy:
        yield from legacy.values()
        return
    for key, value in manifest.items():
        if isinstance(value, dict) and ("format" in value or "parity" in value):
            yield value


def check_model(entry: dict, models_dir: Path, spec_path: Path, n: int,
                seed: int, tol: float, workdir: Path,
                inject_fraction: float = 0.0) -> dict:
    name = entry.get("model_name") or Path(entry["file"]).stem
    model_path = resolve_artifact(entry["file"], models_dir)
    ref_path = resolve_artifact(entry.get("reference_model_file", f"{name}.lgb.txt"),
                                models_dir)
    rows_csv = REPO / entry["parity"]["rows_csv"]
    seed = int(entry["parity"].get("seed", seed))

    df = pd.read_csv(rows_csv)
    if len(df) > n:
        df = df.sample(n=n, random_state=seed).reset_index(drop=True)
    rows = sanitize(json.loads(df.to_json(orient="records")))

    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    booster = lgb.Booster(model_file=str(ref_path))
    ref_names = list(booster.feature_name())
    if ref_names != spec["feature_names"]:
        raise RuntimeError(f"{name}: reference booster features != spec order")

    passes = {"clean": rows}
    if inject_fraction > 0:
        passes["injected"] = sanitize(inject_missing(rows, spec, inject_fraction, seed + 1))

    result = {
        "model": name,
        "rows_checked": int(len(rows)),
        "rows_source": entry["parity"]["rows_csv"],
        "seed": seed,
        "passes": {},
        "pass": True,
    }
    with tempfile.TemporaryDirectory(dir=workdir) as td:
        for pass_name, pass_rows in passes.items():
            x_py = py_encode_rows(pass_rows, spec)
            py_raw = booster.predict(x_py, raw_score=True)
            rows_path = Path(td) / f"rows_{pass_name}.json"
            rows_path.write_text(json.dumps(sanitize(pass_rows)), encoding="utf-8")
            node_raw = np.asarray(run_node_harness(model_path, rows_path, workdir),
                                  dtype=np.float64)
            if node_raw.shape != py_raw.shape:
                raise RuntimeError(f"{name}: shape mismatch {node_raw.shape} vs {py_raw.shape}")
            diff = np.abs(node_raw - py_raw)
            max_diff = float(np.max(diff)) if diff.size else 0.0
            n_nan_mismatch = int(np.sum(np.isnan(py_raw) != np.isnan(node_raw)))
            ok = (max_diff < tol) and n_nan_mismatch == 0 and np.all(np.isfinite(py_raw))
            result["passes"][pass_name] = {
                "max_abs_diff": max_diff,
                "nan_routing_mismatches": n_nan_mismatch,
                "pass": bool(ok),
            }
            result["pass"] &= bool(ok)
    # headline numbers = clean pass (or injected when that is the only one)
    headline = result["passes"].get("clean") or next(iter(result["passes"].values()))
    result["max_abs_diff"] = headline["max_abs_diff"]
    result["nan_routing_mismatches"] = headline["nan_routing_mismatches"]
    return result


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--models-dir", default=str(REPO / "models"))
    ap.add_argument("--spec", default=str(REPO / "out" / "m1_feature_spec.json"))
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--tol", type=float, default=1e-9)
    ap.add_argument("--inject-missing", type=float, default=0.2,
                    help="fraction of cells blanked (set to None) in a second parity "
                         "pass exercising the median-impute policy; 0 disables")
    args = ap.parse_args()

    models_dir = Path(args.models_dir)
    manifest_path = models_dir / "manifest.json"
    if not manifest_path.exists():
        print(f"no manifest at {manifest_path}")
        return 1
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    entries = list(iter_manifest_entries(manifest))
    if not entries:
        print("manifest lists no models")
        return 1

    spec_path = Path(args.spec)
    workdir = REPO / "out" / "tmp_scripts"
    workdir.mkdir(parents=True, exist_ok=True)

    results = []
    for entry in entries:
        name = entry.get("model_name") or entry.get("file", "?")
        if "parity" not in entry:
            print(f"[skip] {name}: manifest entry has no parity section")
            continue
        entry_spec = entry["parity"].get("spec")
        entry_spec_path = REPO / entry_spec if entry_spec else spec_path
        try:
            res = check_model(entry, models_dir, entry_spec_path, args.n, args.seed,
                              args.tol, workdir, inject_fraction=args.inject_missing)
        except Exception as exc:  # report and fail the gate loudly
            results.append({"model": name, "pass": False, "error": str(exc)})
            continue
        results.append(res)

    print(f"\n{'model':<24} {'rows':>6} {'clean_diff':>12} {'injected_diff':>15}  verdict")
    for r in results:
        if not r.get("pass"):
            detail = r.get("error") or {
                k: v for k, v in r.get("passes", {}).items() if not v["pass"]}
            print(f"{r['model']:<24} {'-':>6} {'-':>12} {'-':>15}  FAIL: {detail}")
        else:
            passes = r.get("passes", {})
            clean = passes.get("clean", {}).get("max_abs_diff")
            inj = passes.get("injected", {}).get("max_abs_diff")
            print(f"{r['model']:<24} {r['rows_checked']:>6} "
                  f"{clean:>12.3e} {(f'{inj:.3e}' if inj is not None else 'n/a'):>15}  PASS")

    out_json = {"tolerance": args.tol, "results": results,
                "all_pass": all(r.get("pass") for r in results) and bool(results)}
    out_path = REPO / "out" / "parity_results.json"
    out_path.write_text(json.dumps(out_json, indent=2), encoding="utf-8")
    print(f"\nwrote {out_path.relative_to(REPO).as_posix()}; "
          f"Gate G4 {'PASS' if out_json['all_pass'] else 'FAIL'}")
    return 0 if out_json["all_pass"] else 2


if __name__ == "__main__":
    raise SystemExit(main())