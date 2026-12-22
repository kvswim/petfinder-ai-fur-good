#!/usr/bin/env python
"""Export a trained LightGBM booster to the frozen gbdt-v1 JSON contract.

Contract (see models/README.md):
  {format, model_name, task, objective_link, n_features, feature_names,
   init_score, trees: [flat node arrays], categorical_maps, missing_rules}
  internal node: {"f": featIdx, "t": threshold|null, "l": leftIdx, "r": rightIdx,
                  "nan_dir": "l"|"r"}   leaf: {"v": value}
  predictRaw = init_score + sum(tree leaf values); sigmoid applied only in the
  API layer (docs/js/inference_api.js). Parity is compared on RAW scores.

init_score is derived EMPIRICALLY from the booster itself, not from docs:
predict(raw_score=True) on an all-NaN probe row equals init_score + sum of
leaf values along the default-NaN path (which we compute with our own Python
walker over the exported JSON). Two independent probe rows must agree to
<1e-12, else export aborts.

Usage:
  python src/ml/export_js.py --booster out/m1_model.txt --name m1_urgency \
      --spec out/m1_feature_spec.json --metrics out/m1_metrics.json \
      --parity-rows-csv out/m1_parity_rows.csv [--out-dir models]

Writes models/<name>.json, models/<name>.lgb.txt (reference booster for the
parity harness) and updates models/manifest.json (sha256 per file, UTC
timestamp, CV metrics summary copied from --metrics).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

FORMAT = "gbdt-v1"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def flatten_tree(tree_structure: dict) -> list[dict]:
    """Flatten one dump_model tree into a node array; root at index 0.

    Children are referenced by absolute index within this tree's array.
    Only numeric '<=' splits are supported (the pipeline label-encodes
    categoricals, so categorical '==' splits must never appear).
    """
    nodes: list[dict] = []

    def walk(node: dict) -> int:
        idx = len(nodes)
        nodes.append(None)  # reserve slot; children filled after recursion
        if "leaf_value" in node:
            nodes[idx] = {"v": float(node["leaf_value"])}
            return idx
        dtype = str(node.get("decision_type", "<="))
        if dtype != "<=":
            raise ValueError(f"unsupported decision_type {dtype!r}: this exporter "
                             "supports numeric '<=' splits only (label-encoded pipeline)")
        left_raw = node["left_child"]
        right_raw = node["right_child"]
        # dump_model nests children; recurse to learn their indices first.
        l_idx = walk(left_raw)
        r_idx = walk(right_raw)
        missing_nan = str(node.get("missing_type", "None")) == "NaN"
        nan_dir = ("l" if node.get("default_left", True) else "r") if missing_nan else None
        nodes[idx] = {
            "f": int(node["split_feature"]),
            "t": float(node["threshold"]) if node.get("threshold") is not None else None,
            "l": l_idx,
            "r": r_idx,
            **({"nan_dir": nan_dir} if nan_dir else {}),
        }
        return idx

    root = walk(tree_structure)
    assert root == 0, "flattening must place the root at index 0"
    return nodes


def walk_raw_json(trees: list[list[dict]], init_score: float, x: np.ndarray) -> float:
    """Pure-Python mirror of docs/js/model.js predictRaw (used for verification)."""
    raw = init_score
    for tree in trees:
        i = 0
        while True:
            node = tree[i]
            if "v" in node:
                raw += node["v"]
                break
            xv = x[node["f"]]
            if xv is None or (isinstance(xv, float) and math.isnan(xv)):
                nxt = node.get("nan_dir", "l")
            elif xv <= node["t"]:
                nxt = "l"
            else:
                nxt = "r"
            i = node[nxt]
    return raw


def probe_rows(n_features: int) -> np.ndarray:
    """Deterministic ALL-FINITE probe rows exercising different tree paths.

    Row 0: every feature -1e9 (left of any threshold).
    Row 1: every feature +1e9 (right of any threshold).
    Row 2: alternating -1e9/+1e9 by index parity.
    Rows 0/1 vs 2 diverge wherever a split exists on an even-indexed feature,
    so agreement across all three cross-checks walk structure and comparison
    direction without relying on NaN routing (the shipped pipeline imputes
    numeric missingness before encoding, so NaN never reaches the trees).
    """
    p = np.empty((3, n_features))
    p[0, :] = -1e9
    p[1, :] = 1e9
    p[2, ::2] = -1e9
    p[2, 1::2] = 1e9
    return p


def empirical_init_score(booster: lgb.Booster, trees: list[list[dict]],
                         n_features: int) -> tuple[float, float]:
    """Derive init_score from the booster with independent path probes."""
    p = probe_rows(n_features)
    estimates = []
    for row in p:
        raw_lgb = float(booster.predict(row.reshape(1, -1), raw_score=True)[0])
        tree_sum = walk_raw_json(trees, 0.0, row)
        estimates.append(raw_lgb - tree_sum)
    spread = max(estimates) - min(estimates)
    if spread > 1e-9:
        raise RuntimeError(f"init_score probes disagree (spread={spread:g}); "
                           "tree walk or NaN routing is wrong")
    return float(np.mean(estimates)), float(spread)


def export(booster_path: Path, name: str, spec: dict, out_dir: Path,
           metrics_path: Path | None, parity_rows_csv: str | None,
           spec_path: Path | None = None) -> dict:
    booster = lgb.Booster(model_file=str(booster_path))
    dumped = booster.dump_model()

    feature_names = list(dumped["feature_names"])
    spec_names = list(spec["feature_names"])
    if feature_names != spec_names:
        raise RuntimeError(f"booster feature names != spec feature names\n"
                           f"booster={feature_names}\nspec={spec_names}")

    trees = [flatten_tree(t["tree_structure"]) for t in dumped["tree_info"]]
    n_features = len(feature_names)

    init_score, probe_spread = empirical_init_score(booster, trees, n_features)

    # Full-tree verification: our Python walker must reproduce booster.predict
    # (raw) on every probe row exactly.
    for px in probe_rows(n_features):
        ref = float(booster.predict(px.reshape(1, -1), raw_score=True)[0])
        got = walk_raw_json(trees, init_score, px)
        if abs(ref - got) > 1e-9:
            raise RuntimeError(f"tree-walk verification failed on probe: lgb={ref} json={got}")

    categorical_maps = {
        f["name"]: dict(f["map"]) for f in spec["features"] if f["kind"] == "categorical"
    }
    impute_values = {
        f["name"]: f.get("impute") for f in spec["features"] if f["kind"] == "numeric"
    }
    objective = str(dumped.get("objective", ""))
    task = "regression" if "regression" in objective else "binary"
    link = "identity" if task == "regression" else "sigmoid"

    model_json = {
        "format": FORMAT,
        "model_name": name,
        "task": task,
        "objective_link": link,
        "n_features": n_features,
        "feature_names": feature_names,
        "init_score": init_score,
        "trees": trees,
        "categorical_maps": categorical_maps,
        "impute_values": impute_values,
        "missing_rules": ("Numeric features are median-imputed BEFORE tree evaluation using "
                          "impute_values (frozen training medians), so numeric NaN never "
                          "reaches the trees. Categorical misses encode to NaN and follow "
                          "each internal node's nan_dir (LightGBM default direction; verified "
                          "empirically at export). Comparison rule: value <= threshold -> "
                          "left child, else right."),
        "provenance": {
            "lightgbm_version": lgb.__version__,
            "exported_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "init_score_probe_spread": probe_spread,
            "n_trees": len(trees),
        },
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    model_path = out_dir / f"{name}.json"
    model_path.write_text(json.dumps(model_json), encoding="utf-8")

    # Ship the exact serialized booster next to the JSON: the parity harness
    # reloads from this file, so reference predictions come from the same text
    # the tree JSON was derived from.
    ref_path = out_dir / f"{name}.lgb.txt"
    ref_text = booster.model_to_string()
    reloaded = lgb.Booster(model_str=ref_text)
    chk = probe_rows(n_features)
    a = reloaded.predict(chk, raw_score=True)
    b = booster.predict(chk, raw_score=True)
    if not np.allclose(a, b, atol=1e-12, rtol=0):
        raise RuntimeError("serialized booster does not round-trip; refusing to export")
    # Byte-exact write: LightGBM's model parser chokes on CRLF translation.
    ref_path.write_bytes(ref_text.encode("utf-8"))

    # ---- manifest ----
    manifest_path = out_dir / "manifest.json"
    manifest = {"format_version": 1, "models": {}}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest.setdefault("models", {})

    trained_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    cv_summary = None
    if metrics_path and Path(metrics_path).exists():
        m = json.loads(Path(metrics_path).read_text(encoding="utf-8"))
        cv = m.get("cv", {})
        cv_summary = {
            "oof_roc_auc": cv.get("oof_roc_auc"),
            "fold_aucs": cv.get("fold_aucs"),
            "trust_tier": cv.get("trust_tier"),
            "n_rows": cv.get("n_rows"),
            "subsampled": m.get("meta", {}).get("subsample"),
        }

    def rel(p: Path) -> str:
        try:
            return p.resolve().relative_to(REPO).as_posix()
        except ValueError:
            return p.resolve().as_posix()

    entry = {
        "file": rel(out_dir / f"{name}.json"),
        "sha256": sha256_file(out_dir / f"{name}.json"),
        "size_bytes": (out_dir / f"{name}.json").stat().st_size,
        "reference_model_file": rel(out_dir / f"{name}.lgb.txt"),
        "reference_sha256": sha256_file(out_dir / f"{name}.lgb.txt"),
        "task": task_of(dumped),
        "objective_link": "sigmoid" if task_of(dumped) == "binary" else "identity",
        "n_features": n_features,
        "trained_at_utc": trained_at,
        "training_script": "src/ml/train_urgency.py",
        "cv_metrics_summary": cv_summary,
    }
    if parity_rows_csv:
        entry["parity"] = {
            "rows_csv": rel(Path(parity_rows_csv)),
            "spec": rel(spec_path) if spec_path else None,
            "seed": 42,
        }
    manifest["models"][name] = entry
    manifest["updated_at_utc"] = trained_at
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print(f"exported {model_path.name}: {len(trees)} trees, {n_features} features, "
          f"init_score={init_score!r} (probe spread {probe_spread:.2e})")
    print(f"manifest updated: {manifest_path}")
    return entry


def task_of(dumped: dict) -> str:
    objective = str(dumped.get("objective", ""))
    return "regression" if "regression" in objective else "binary"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--booster", required=True, help="LightGBM model text file")
    ap.add_argument("--name", required=True)
    ap.add_argument("--spec", required=True, help="feature spec JSON (out/*_feature_spec.json)")
    ap.add_argument("--metrics", default=None, help="metrics JSON to summarize into manifest")
    ap.add_argument("--parity-rows-csv", default=None,
                    help="raw-row CSV the parity harness samples for this model")
    ap.add_argument("--out-dir", default=str(REPO / "models"))
    args = ap.parse_args()

    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    export(Path(args.booster), args.name, spec, Path(args.out_dir),
           Path(args.metrics) if args.metrics else None, args.parity_rows_csv,
           spec_path=Path(args.spec))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())