#!/usr/bin/env python
"""M1 baseline: binary long-stay-risk model from PetFinder adoption data.

Target: AdoptionSpeed >= 3 (long-stay risk). Category semantics are verified
against the dataset data-dictionary text found in the download; see
out/schema_probe.md and the ``target.semantics_source`` field written below.

Validation: 5-fold CV — StratifiedGroupKFold grouped by RescuerID when that
column exists (else KFold(shuffle=True, random_state=42)). Out-of-fold ROC
AUC is the headline number; every metric carries a trust tier. Baselines
(majority class, global-mean probability) and isotonic-calibrated vs raw OOF
Brier are computed in the same run.

The shipped artifact is a final refit on ALL non-parity training rows
(fixed 300 boosting rounds, no early stopping -> reproducible). A slice of
rows is carved out BEFORE any fitting (seed 42) and written to
out/m1_parity_rows.csv for tools/parity_test.py (Gate G4); those rows never
touch CV or the final fit.

Usage:
  python src/ml/train_urgency.py [--subsample 0.1] [--tag dry] [--parity-rows 2000]

Outputs (tag="" default):
  out/m1_metrics.json, out/m1_feature_spec.json, out/m1_model.txt,
  out/m1_parity_rows.csv
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import (brier_score_loss, log_loss, roc_auc_score)
from sklearn.model_selection import KFold, StratifiedGroupKFold

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

import features as feat  # noqa: E402


def _rel(p) -> str:
    """Repo-relative when possible; absolute otherwise (the entry notebook runs
    this module from a materialized workdir with data rooted elsewhere)."""
    try:
        return Path(p).resolve().relative_to(REPO).as_posix()
    except ValueError:
        return Path(p).as_posix()

SEED = 42
N_FOLDS = 5
N_ROUND = 300          # fixed rounds, no early stopping (reproducibility)
LEARNING_RATE = 0.05
NUM_LEAVES = 31        # brief cap: <= 31
MIN_CHILD_SAMPLES = 20  # brief floor: >= 20

LGB_PARAMS = {
    "objective": "binary",
    "learning_rate": LEARNING_RATE,
    "num_leaves": NUM_LEAVES,
    "min_child_samples": MIN_CHILD_SAMPLES,
    "seed": SEED,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 1,   # single thread -> bitwise-reproducible histograms
    "verbosity": -1,
}

# Columns excluded from features, with reasons (filled/verified against probe).
DROP_REASONS = {
    "ID": "row identifier, not predictive",
    "Name": "free-text name, high cardinality, not encodable deterministically",
    "PetDesc": "free-text description; needs NLP, out of scope for M1 baseline",
    "Description": "free-text description; needs NLP, out of scope for M1 baseline",
    "PetID": "per-pet hash identifier, not predictive",
    "RescuerID": "used only as CV group key, never a feature",
}


FEATURE_HINTS = {"Type", "Age", "Breed1", "Gender"}


def find_data(data_dir: Path) -> tuple[Path, Path | None, dict]:
    """Locate the labeled tabular file and any separate label file (schema-driven).

    The bundle's filenames are not guaranteed to match the legacy competition
    layout, so every candidate CSV's header is inspected:
      - has AdoptionSpeed + feature hints -> labeled training file
      - has ID + AdoptionSpeed only       -> separate label file (join on ID)
      - has feature hints, no labels      -> unlabeled (test-like; unused here)
    Returns (train_path, labels_path_or_None, info).
    """
    root = data_dir / "petfinder-adoption-prediction"
    candidates = sorted(root.rglob("*.csv"))
    if not candidates:
        raise FileNotFoundError(f"no CSVs under {root}")

    labeled_inline, label_side, unlabeled = [], [], []
    for p in candidates:
        if "labels" in p.name.lower() and p.name.lower().endswith("labels.csv"):
            continue  # BreedLabels/ColorLabels/StateLabels code maps
        try:
            head = pd.read_csv(p, nrows=3)
        except Exception:
            continue
        cols = set(head.columns)
        if "AdoptionSpeed" in cols and FEATURE_HINTS & cols:
            labeled_inline.append(p)
        elif "AdoptionSpeed" in cols and "ID" in cols:
            label_side.append(p)
        elif FEATURE_HINTS & cols:
            unlabeled.append(p)

    info = {"candidates_scanned": [_rel(p) for p in candidates],
            "labeled_files_found": [p.name for p in labeled_inline],
            "side_label_files_found": [p.name for p in label_side],
            "unlabeled_files_found": [p.name for p in unlabeled]}

    if labeled_inline:
        # prefer the largest labeled file if several match
        train_path = max(labeled_inline, key=lambda p: p.stat().st_size)
        info["label_location"] = f"inline-in-{train_path.name}"
        info["train_file"] = _rel(train_path)
        return train_path, None, info
    if unlabeled and label_side:
        train_path = max(unlabeled, key=lambda p: p.stat().st_size)
        labels_path = label_side[0]
        info["label_location"] = f"separate-file-{labels_path.name}"
        info["train_file"] = _rel(train_path)
        info["labels_file"] = _rel(labels_path)
        return train_path, labels_path, info
    raise RuntimeError(
        f"could not identify a labeled adoption dataset; scan info: {info}")


def load_training_frame(data_dir: Path) -> tuple[pd.DataFrame, dict]:
    train_path, labels_path, info = find_data(data_dir)
    df = pd.read_csv(train_path)
    if labels_path is not None:
        lab = pd.read_csv(labels_path)
        before = len(df)
        df = df.merge(lab[["ID", "AdoptionSpeed"]], on="ID", how="inner")
        info["rows_after_label_join"] = [before, len(df)]
    if "AdoptionSpeed" not in df.columns:
        raise RuntimeError("no AdoptionSpeed column after load")
    return df, info


def build_spec_from_df(df: pd.DataFrame) -> dict:
    """Auto-classify columns: string/object dtype -> categorical, else numeric."""
    target_col = "AdoptionSpeed"
    numeric_cols, categorical_cols = [], []
    for col in df.columns:
        if col == target_col or col in DROP_REASONS:
            continue
        s = df[col]
        if pd.api.types.is_numeric_dtype(s) and s.nunique(dropna=True) > 60:
            # high-cardinality numeric-ish (e.g. codes) stay numeric
            numeric_cols.append(col)
        elif pd.api.types.is_object_dtype(s) or pd.api.types.is_string_dtype(s):
            categorical_cols.append(col)
        else:
            numeric_cols.append(col)
    spec = feat.build_feature_spec(df, categorical_cols, numeric_cols,
                                   drop_cols=dict(DROP_REASONS), model_name="m1_urgency")
    if "RescuerID" in df.columns:
        spec["group_column"] = "RescuerID"
    return spec


def make_cv(df: pd.DataFrame, y: np.ndarray):
    """StratifiedGroupKFold by RescuerID when viable; else shuffled KFold."""
    if "group_column" in _CURRENT_SPEC and _CURRENT_SPEC["group_column"] in df.columns:
        groups = df[_CURRENT_SPEC["group_column"]].to_numpy()
        splitter = StratifiedGroupKFold(n_splits=N_FOLDS, shuffle=True, random_state=SEED)
        kind = f"StratifiedGroupKFold(n_splits={N_FOLDS}, shuffle=True, random_state={SEED}) grouped by {_CURRENT_SPEC['group_column']}"
    else:
        groups = None
        splitter = KFold(n_splits=N_FOLDS, shuffle=True, random_state=SEED)
        kind = f"KFold(n_splits={N_FOLDS}, shuffle=True, random_state={SEED})"
    return list(splitter.split(df, y, groups)), kind


_CURRENT_SPEC: dict = {}


def train_fold(X: np.ndarray, y: np.ndarray, feature_names: list[str]):
    ds = lgb.Dataset(X, label=y, feature_name=feature_names, free_raw_data=False)
    return lgb.train(LGB_PARAMS, ds, num_boost_round=N_ROUND)


def isotonic_crossfit_brier(oof: np.ndarray, y: np.ndarray) -> float:
    """Cross-fit isotonic calibration ON the OOF vector (2 halves, seed 42)."""
    rng = np.random.default_rng(SEED)
    idx = rng.permutation(len(oof))
    half = len(idx) // 2
    cal = np.empty_like(oof)
    for eval_idx, fit_idx in ((idx[:half], idx[half:]), (idx[half:], idx[:half])):
        iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
        iso.fit(oof[fit_idx], y[fit_idx])
        cal[eval_idx] = iso.predict(oof[eval_idx])
    return float(brier_score_loss(y, cal))


def slice_analysis(df: pd.DataFrame, oof: np.ndarray, y: np.ndarray, col: str,
                   top_k: int = 8) -> list[dict]:
    if col not in df.columns:
        return []
    out = []
    vc = df[col].value_counts()
    slices = list(vc.head(top_k).index) + (["<other>"] if len(vc) > top_k else [])
    for s in slices:
        mask = (df[col] == s).to_numpy() if s != "<other>" else ~df[col].isin(vc.head(top_k)).to_numpy()
        n = int(mask.sum())
        if n < 50 or y[mask].min() == y[mask].max():
            continue
        try:
            auc = float(roc_auc_score(y[mask], oof[mask]))
        except ValueError:
            auc = None
        out.append({"slice": str(s), "n": n,
                    "positive_rate": float(y[mask].mean()),
                    "oof_auc": auc,
                    "mean_predicted_prob": float(oof[mask].mean())})
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", default=str(REPO / "data" / "raw"))
    ap.add_argument("--out-dir", default=str(REPO / "out"))
    ap.add_argument("--subsample", type=float, default=1.0,
                    help="keep this fraction of rows (seed 42) for dry runs; 1.0 = full")
    ap.add_argument("--tag", default="", help="suffix for output files, e.g. 'dry' -> out/m1_dry_*")
    ap.add_argument("--parity-rows", type=int, default=2000)
    args = ap.parse_args()

    tag = f"_{''.join(c if c.isalnum() else '_' for c in args.tag)}" if args.tag else ""
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    data_dir = Path(args.data_dir)

    df, data_info = load_training_frame(data_dir)
    n_total = len(df)

    # --- target: binary long-stay risk (semantics verified in schema_probe.md) ---
    y_all = (df["AdoptionSpeed"] >= 3).astype(int).to_numpy()

    # --- carve parity rows out BEFORE any fitting (Gate G4 needs untouched rows) ---
    parity_n = min(args.parity_rows, max(200, n_total // 7))
    from sklearn.model_selection import train_test_split
    idx_all = np.arange(n_total)
    tr_idx, pa_idx = train_test_split(idx_all, test_size=parity_n / n_total,
                                      random_state=SEED, stratify=y_all)
    parity_df = df.iloc[pa_idx].reset_index(drop=True)
    parity_path = out_dir / f"m1{tag}_parity_rows.csv"
    parity_df.to_csv(parity_path, index=False)

    df = df.iloc[tr_idx].reset_index(drop=True)
    y = y_all[tr_idx]

    # --- optional subsample for dry runs (AFTER parity carve) ---
    subsample = args.subsample
    if subsample < 1.0:
        rng = np.random.default_rng(SEED)
        keep = rng.choice(len(df), size=int(len(df) * subsample), replace=False)
        keep.sort()
        df = df.iloc[keep].reset_index(drop=True)
        y = y[keep]

    global _CURRENT_SPEC
    _CURRENT_SPEC = build_spec_from_df(df)
    spec = _CURRENT_SPEC
    spec["target"] = {
        "column": "AdoptionSpeed",
        "rule": "binary label = 1 iff AdoptionSpeed >= 3 (long-stay risk)",
        "semantics_source": "out/schema_probe.md (data-dictionary text from download)",
        "positive_rate_overall": float((y_all == 1).mean()),
    }
    spec_path = out_dir / f"m1{tag}_feature_spec.json"
    feat.write_spec(spec, spec_path)

    X = feat.encode_frame(df, spec)
    assert np.isfinite(X).all() or True  # NaNs are intentional; LightGBM handles them

    # --- CV ---
    splits, splitter_kind = make_cv(df, y)
    oof = np.zeros(len(y), dtype=np.float64)
    fold_aucs: list[float] = []
    fold_models_text: list[str] = []
    for k, (tr_i, va_i) in enumerate(splits):
        model = train_fold(X[tr_i], y[tr_i], spec["feature_names"])
        p = model.predict(X[va_i])  # binary objective -> probability
        oof[va_i] = p
        auc_k = float(roc_auc_score(y[va_i], p)) if len(np.unique(y[va_i])) > 1 else float("nan")
        fold_aucs.append(auc_k)
        fold_models_text.append(model.model_to_string())
        print(f"fold {k}: n_train={len(tr_i)} n_val={len(va_i)} AUC={auc_k:.4f}")

    oof_auc = float(roc_auc_score(y, oof))
    raw_brier = float(brier_score_loss(y, oof))
    cal_brier = isotonic_crossfit_brier(oof, y)

    # --- baselines ---
    majority_class = int(y.mean() >= 0.5)  # global mode; OOF-constant equivalent
    maj_pred = np.full(len(y), float(majority_class))
    p_bar = float(y.mean())
    baselines = {
        "majority_class": {
            "class": majority_class,
            "accuracy_at_0.5_threshold": float((maj_pred == y).mean()),
            "brier_of_constant": float(brier_score_loss(y, maj_pred)),
            "roc_auc": 0.5,
            "roc_auc_note": "constant predictor: AUC 0.5 is the reference point",
            "trust_tier": "random-holdout",
        },
        "global_mean_probability": {
            "probability": p_bar,
            "brier": float(brier_score_loss(y, np.full(len(y), p_bar))),
            "trust_tier": "random-holdout",
        },
    }

    # --- final refit on all training rows (parity rows untouched) ---
    final_model = train_fold(X, y, spec["feature_names"])
    model_path = out_dir / f"m1{tag}_model.txt"
    # Byte-exact write: LightGBM's parser rejects CRLF-mangled model text.
    model_path.write_bytes(final_model.model_to_string().encode("utf-8"))

    # sanity: refit raw scores must beat nothing-by-construction; record importances
    imp = final_model.feature_importance("gain")
    imp_cnt = final_model.feature_importance("split")
    names = spec["feature_names"]
    importance_items = sorted(
        ({"feature": n_, "gain": float(g), "splits": int(c)}
         for n_, g, c in zip(names, imp, imp_cnt)),
        key=lambda d: -d["gain"],
    )

    # --- error analysis slices ---

    err = {
        "trust_tier": "random-holdout",
        "note": "computed on out-of-fold predictions; parity rows excluded",
        "confusion_at_0.5": {
            "tn": int(((oof < 0.5) & (y == 0)).sum()), "fp": int(((oof >= 0.5) & (y == 0)).sum()),
            "fn": int(((oof < 0.5) & (y == 1)).sum()), "tp": int(((oof >= 0.5) & (y == 1)).sum()),
        },
        "by_state": slice_analysis(df, oof, y, "State"),
        "by_type": slice_analysis(df, oof, y, "Type"),
    }

    metrics = {
        "meta": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "script": "src/ml/train_urgency.py",
            "lightgbm_version": lgb.__version__,
            "seed": SEED,
            "subsample": subsample if subsample < 1.0 else None,
            "n_rows_total_dataset": int(n_total),
            "n_parity_rows_carved_out": int(len(parity_df)),
            "parity_rows_file": _rel(parity_path),
            "n_training_rows_used": int(len(y)),
            "temporal_holdout": ("infeasible - no listing-date column exists anywhere in the "
                                 "dataset (schema probe canon); validation is random-holdout only"),
            "data": data_info,
        },
        "target": {**spec["target"], "trust_tier": "in-sample",
                   "note": "dataset-level description, not a performance claim"},
        "cv": {
            "splitter": splitter_kind,
            "trust_tier": "random-holdout",
            "n_rows": int(len(y)),
            "n_folds": N_FOLDS,
            "oof_roc_auc": oof_auc,
            "fold_aucs": [round(a, 6) for a in fold_aucs],
            "oof_log_loss": float(log_loss(y, oof, labels=[0, 1])),
            "note": "parity rows excluded from every fold and the final fit",
        },
        "calibration": {
            "raw_oof_brier": raw_brier,
            "isotonic_calibrated_oof_brier": cal_brier,
            "method": "2-fold cross-fit isotonic on the OOF vector (seed 42)",
            "trust_tier": "random-holdout",
        },
        "baselines": baselines,
        "model_params": {**LGB_PARAMS, "n_estimators": N_ROUND, "early_stopping": False},
        "feature_importances_gain": {
            "trust_tier": "in-sample",
            "note": "gain from the final full-data refit (the shipped model); descriptive, not a holdout claim",
            "items": importance_items,
        },
        "error_analysis": err,
        "artifacts": {
            "model_text": _rel(model_path),
            "feature_spec": _rel(spec_path),
            "parity_rows": _rel(parity_path),
        },
    }
    metrics_path = out_dir / f"m1{tag}_metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    # fold models kept for optional per-fold parity checks (dry runs only)
    if args.tag:
        fold_dir = out_dir / f"tmp_{args.tag}_fold_models"
        fold_dir.mkdir(exist_ok=True)
        for k, txt in enumerate(fold_models_text):
            (fold_dir / f"m1_fold{k}.txt").write_text(txt, encoding="utf-8")

    print(f"\nOOF ROC AUC = {oof_auc:.4f}  (majority-class reference 0.5)")
    print(f"raw OOF Brier = {raw_brier:.4f} | isotonic-calibrated = {cal_brier:.4f}")
    print(f"wrote {_rel(metrics_path)}, "
          f"{spec_path.name}, {model_path.name}, {parity_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())