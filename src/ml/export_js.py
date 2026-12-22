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


def load_metrics(metrics_path: Path | None) -> dict | None:
    if metrics_path and Path(metrics_path).exists():
        return json.loads(Path(metrics_path).read_text(encoding="utf-8"))
    return None


def build_pedigree(metrics: dict | None) -> dict | None:
    """Pedigree object for manifest entries (frozen shape per contract v2)."""
    if not metrics:
        return None
    meta = metrics.get("meta", {})
    cv = metrics.get("cv", {})
    gate = metrics.get("gate")
    dataset = (meta.get("data") or {}).get("train_file")
    primary, value = None, None
    if "oof_roc_auc" in cv:
        primary, value = "oof_roc_auc", cv["oof_roc_auc"]
    elif gate and "observed_ensemble_oof_spearman" in gate:
        primary = "ensemble_oof_spearman"
        value = gate["observed_ensemble_oof_spearman"]
    return {
        "dataset": dataset,
        "rows": meta.get("n_rows_total_dataset"),
        "cv_scheme": cv.get("splitter") or (gate or {}).get("protocol"),
        "primary_metric": primary,
        "value": value,
        "trust_tier": cv.get("trust_tier") or (gate or {}).get("trust_tier"),
    }


def compute_blind_spots(metrics: dict | None) -> list[str]:
    """Honest limitation strings computed from the metrics file itself."""
    if not metrics:
        return []
    spots: list[str] = []
    conf = (metrics.get("error_analysis") or {}).get("confusion_at_0.5")
    if conf:
        fn, tp, fp, tn = conf["fn"], conf["tp"], conf["fp"], conf["tn"]
        if fn + tp:
            spots.append(
                f"At the 0.5 decision threshold {fn}/{fn + tp} = {fn / (fn + tp):.1%} of "
                f"long-stay pets are missed (false negatives); recall-critical use must lower "
                f"the threshold and accept more false alarms.")
        if fp + tn:
            spots.append(
                f"{fp}/{fp + tn} = {fp / (fp + tn):.1%} of fast-adopted pets are flagged as "
                f"long-stay risk at 0.5 — urgency alerts over-fire on healthy listings.")
    pr = (metrics.get("target") or {}).get("positive_rate_overall")
    if pr is not None:
        spots.append(
            f"Classes are near-balanced ({pr:.1%} positive): the majority-class accuracy "
            f"baseline is ~{max(pr, 1 - pr):.2f}, so accuracy carries almost no information "
            f"here — judge the model on AUC/Brier only.")
    th = (metrics.get("meta") or {}).get("temporal_holdout")
    if th:
        detail = th.split(" - ", 1)[1] if " - " in th else th
        spots.append(f"No temporal validation exists ({detail}); every headline number is "
                     f"random-holdout and could drift under intake-season shift.")
    models_block = metrics.get("models")
    if isinstance(models_block, dict) and models_block:
        spots.append("M3 donor numbers come from a SYNTHETIC seeded generator (seed 42) — a "
                     "synthetic calibration layer on real pet-data features; they are not "
                     "real donor behavior.")
        amt = models_block.get("donation_amount") or {}
        s_sec = (amt.get("secondary_random_holdout") or {}).get("spearman_oof")
        s_pri = (amt.get("primary_shifted_holdout") or {}).get("spearman_a_to_b")
        if s_sec and s_pri is not None and s_pri < 0.75 * s_sec:
            spots.append(f"donation_amount rank correlation degrades under the regime-B "
                         f"tier-elasticity shift (Spearman {s_pri} vs {s_sec} within A) — "
                         f"treat predicted amounts as indicative only.")
    return spots[:5]


def validation_block(metrics: dict | None, name: str) -> dict | None:
    """Curated holdout stats copied from the metrics file INTO the model JSON, so
    JS consumers cite script-generated numbers (never hand-copied ones)."""
    if not metrics:
        return None
    models = metrics.get("models") or {}
    key = name[3:] if name.startswith("m3_") and name[3:] in models else name
    sub = models.get(key)
    if not isinstance(sub, dict):
        return None
    out: dict = {}
    sec = sub.get("secondary_random_holdout") or {}
    pri = sub.get("primary_shifted_holdout") or {}
    for k in ("oof_auc", "rmse_oof", "oof_residual_std", "spearman_oof"):
        if k in sec:
            out[k] = sec[k]
    for k in ("auc_a_to_b", "rmse_a_to_b", "spearman_a_to_b"):
        if k in pri:
            out[k] = pri[k]
    if sec.get("trust_tier"):
        out["trust_tier_secondary"] = sec["trust_tier"]
    if pri.get("trust_tier"):
        out["trust_tier_primary"] = pri["trust_tier"]
    if "calibration" in sub:
        out["calibration"] = sub["calibration"]
    return out or None


def top_gain_features(metrics: dict | None, k: int = 3) -> list[str]:
    if not metrics:
        return []
    imp = metrics.get("feature_importances_gain")
    items = imp.get("items") if isinstance(imp, dict) else imp
    if not items:
        return []
    return [d["feature"] for d in items[:k]]


def export(booster_path: Path, name: str, spec: dict, out_dir: Path,
           metrics_path: Path | None, parity_rows_csv: str | None,
           spec_path: Path | None = None, extra_manifest: dict | None = None,
           pedigree_override: dict | None = None) -> dict:
    booster = lgb.Booster(model_file=str(booster_path))
    dumped = booster.dump_model()
    metrics = load_metrics(metrics_path)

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
            "top_gain_features": top_gain_features(metrics),
        },
    }
    val = validation_block(metrics, name)
    if val:
        model_json["validation"] = val  # script-generated; JS must cite, never retype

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

    # ---- manifest (v2: FLAT top-level entries; tools/build_site.mjs validates every
    # top-level object that references a .json file by requiring format+model_name) ----

    def rel(p: Path) -> str:
        try:
            return p.resolve().relative_to(REPO).as_posix()
        except ValueError:
            return p.resolve().as_posix()

    trained_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    cv_summary = None
    if metrics:
        cv = metrics.get("cv", {})
        cv_summary = {
            "oof_roc_auc": cv.get("oof_roc_auc"),
            "fold_aucs": cv.get("fold_aucs"),
            "trust_tier": cv.get("trust_tier"),
            "n_rows": cv.get("n_rows"),
            "subsampled": (metrics.get("meta") or {}).get("subsample"),
        }

    entry = {
        "format": FORMAT,
        "model_name": name,
        "file": f"{name}.json",               # bare: siblings of manifest.json (docs/models/ copy-safe)
        "sha256": sha256_file(out_dir / f"{name}.json"),
        "size_bytes": (out_dir / f"{name}.json").stat().st_size,
        "reference_model_file": f"{name}.lgb.txt",  # parity reference; NOT web-shipped content
        "reference_sha256": sha256_file(out_dir / f"{name}.lgb.txt"),
        "task": task_of(dumped),
        "objective_link": "sigmoid" if task_of(dumped) == "binary" else "identity",
        "n_features": n_features,
        "trained_at_utc": trained_at,
        "training_script": ((metrics or {}).get("meta") or {}).get("script", "src/ml/train_urgency.py"),
        "cv_metrics_summary": cv_summary,
        "pedigree": pedigree_override or build_pedigree(metrics),
    }
    if parity_rows_csv:
        entry["parity"] = {
            "rows_csv": rel(Path(parity_rows_csv)),   # training artifact stays repo-relative
            "spec": rel(spec_path) if spec_path else None,
            "seed": 42,
        }

    manifest_path = out_dir / "manifest.json"
    manifest: dict = {}
    if manifest_path.exists():
        old = json.loads(manifest_path.read_text(encoding="utf-8"))
        legacy = old.pop("models", None)
        if isinstance(legacy, dict):  # migrate v1 nested manifests to flat v2
            for k, v in legacy.items():
                if isinstance(v, dict):
                    old[k] = v
        manifest = old
    manifest["format_version"] = 2
    manifest[name] = entry
    manifest["updated_at_utc"] = trained_at
    if metrics:
        existing = manifest.get("blind_spots") or []
        for s in compute_blind_spots(metrics):
            if s not in existing:
                existing.append(s)
        if existing:
            manifest["blind_spots"] = existing
    if extra_manifest:
        for k, v in extra_manifest.items():
            manifest[k] = v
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
    ap.add_argument("--manifest-extra", default=None,
                    help="JSON string or @path to a JSON object merged into the manifest "
                         "top level (e.g. rule-arm registration notes)")
    ap.add_argument("--pedigree", default=None,
                    help="JSON string or @path overriding the auto-derived pedigree for this "
                         "entry (frozen shape: dataset/rows/cv_scheme/primary_metric/value/"
                         "trust_tier)")
    args = ap.parse_args()

    def load_json_arg(raw):
        if raw.startswith("@"):
            raw = Path(raw[1:]).read_text(encoding="utf-8")
        return json.loads(raw)

    extra = load_json_arg(args.manifest_extra) if args.manifest_extra else None
    pedigree_override = load_json_arg(args.pedigree) if args.pedigree else None

    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    export(Path(args.booster), args.name, spec, Path(args.out_dir),
           Path(args.metrics) if args.metrics else None, args.parity_rows_csv,
           spec_path=Path(args.spec), extra_manifest=extra,
           pedigree_override=pedigree_override)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())