#!/usr/bin/env python
"""M2 appeal model from petfinder-pawpularity-score (Gate G1).

Target: Pawpularity (int 0-99). Features: the 12 canonical composition flags
(Subject Focus, Eyes, Face, Near, Action, Accessory, Group, Collage, Human,
Occlusion, Info, Blur) — verified column names from out/schema_probe.md.
Images are never loaded.

Pre-registered Gate G1 (decided BEFORE any tuning):
  ensemble arm ships only if the shipped protocol's OOF Spearman >= 0.30.
  The gate number is the ENSEMBLE-mean OOF Spearman (mean of 5 members'
  out-of-fold predictions), because that aggregation is what ships; a single
  deterministic reference model is also reported for context.

If G1 passes: 5 members (seeds 42..46, bagging/feature subsampling for
diversity, <=150 rounds, num_leaves<=15 to keep each JSON < ~200 KB) are
saved as model text for src/ml/export_js.py; per-member parity follows the
M1 protocol (rows carved out with seed 42 BEFORE any fitting).

If G1 fails: a rule-based tips arm is fit instead — OLS coefficients of
Pawpularity on the 12 flags (honest multivariate weights), photo defaults =
per-flag training mode, band half-width = the linear model's own OOF RMSE.
Written to models/m2_appeal_rules.json for docs/js/inference_api.js.

Usage:
  python src/ml/train_appeal.py [--parity-rows 2000]

Outputs: out/m2_metrics.json, out/m2_feature_spec.json,
out/m2_parity_rows.csv, out/m2_member_s{42..46}.txt (ensemble arm) or
models/m2_appeal_rules.json (rules arm).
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
from scipy.stats import spearmanr
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error
from sklearn.model_selection import KFold

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

import features as feat  # noqa: E402


def _rel(p) -> str:
    """Repo-relative when possible; absolute otherwise (entry-notebook dry runs
    root data outside the materialized workdir)."""
    try:
        return Path(p).resolve().relative_to(REPO).as_posix()
    except ValueError:
        return Path(p).as_posix()


SEED = 42
N_FOLDS = 5
G1_THRESHOLD = 0.30          # pre-registered: ensemble-arm Spearman floor
N_ROUNDS = 150               # member capacity cap (JSON < ~200 KB each)
NUM_LEAVES = 15
MIN_CHILD_SAMPLES = 20
LEARNING_RATE = 0.05
MEMBER_SEEDS = [42, 43, 44, 45, 46]

FLAGS = ["Subject Focus", "Eyes", "Face", "Near", "Action", "Accessory",
         "Group", "Collage", "Human", "Occlusion", "Info", "Blur"]
TARGET = "Pawpularity"
DROP_REASONS = {"Id": "row identifier, not predictive"}

BASE_PARAMS = {
    "objective": "regression",
    "learning_rate": LEARNING_RATE,
    "num_leaves": NUM_LEAVES,
    "min_child_samples": MIN_CHILD_SAMPLES,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 1,   # bitwise-reproducible on this host
    "verbosity": -1,
}


def member_params(seed: int) -> dict:
    """Ensemble diversity via seeded bagging + feature subsampling."""
    return {**BASE_PARAMS, "seed": seed,
            "bagging_fraction": 0.8, "bagging_freq": 1,
            "feature_fraction": 0.8}


def fit_predict(ds_fields: dict, X_tr, y_tr, X_va, params: dict, rounds: int) -> np.ndarray:
    ds = lgb.Dataset(X_tr, label=y_tr, **ds_fields)
    model = lgb.train(params, ds, num_boost_round=rounds)
    return model.predict(X_va), model


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", default=str(REPO / "data" / "raw"))
    ap.add_argument("--out-dir", default=str(REPO / "out"))
    ap.add_argument("--parity-rows", type=int, default=2000)
    args = ap.parse_args()

    out_dir = Path(args.out_dir)
    csv_path = Path(args.data_dir) / "petfinder-pawpularity-score" / "train.csv"
    df = pd.read_csv(csv_path)
    missing = [c for c in FLAGS + [TARGET] if c not in df.columns]
    if missing:
        raise RuntimeError(f"expected columns missing from {csv_path}: {missing}")

    y_all = df[TARGET].to_numpy(dtype=np.float64)
    n_total = len(df)

    # --- carve parity rows BEFORE any fitting (Gate G4 protocol, same as M1) ---
    parity_n = min(args.parity_rows, max(200, n_total // 7))
    from sklearn.model_selection import train_test_split
    idx_all = np.arange(n_total)
    tr_idx, pa_idx = train_test_split(idx_all, test_size=parity_n / n_total,
                                      random_state=SEED)  # no stratify: near-continuous target
    parity_df = df.iloc[pa_idx].reset_index(drop=True)
    parity_path = out_dir / "m2_parity_rows.csv"
    parity_df.to_csv(parity_path, index=False)

    df = df.iloc[tr_idx].reset_index(drop=True)
    y = y_all[tr_idx]
    X = df[FLAGS].to_numpy(dtype=np.float64)  # flags are already 0/1 ints

    spec = feat.build_feature_spec(df, categorical_cols=[], numeric_cols=FLAGS,
                                   drop_cols=dict(DROP_REASONS), model_name="m2_appeal")
    spec["target"] = {
        "column": TARGET,
        "rule": "regression target, int 0-99 (higher = more popular)",
        "semantics_source": "out/schema_probe.md",
        "mean_overall": float(y.mean()),
    }
    spec_path = out_dir / "m2_feature_spec.json"
    feat.write_spec(spec, spec_path)

    # --- CV: KFold(5, shuffle, seed 42) — single reference + 5-member ensemble ---
    kf = list(KFold(n_splits=N_FOLDS, shuffle=True, random_state=SEED).split(X, y))
    ds_fields = {"feature_name": FLAGS, "free_raw_data": False}

    ref_oof = np.zeros(len(y))
    member_oofs: dict[int, np.ndarray] = {}
    member_models: dict[int, lgb.Booster] = {}
    for seed in MEMBER_SEEDS:
        member_oofs[seed] = np.zeros(len(y))

    for tr_i, va_i in kf:
        m, model = fit_predict(ds_fields, X[tr_i], y[tr_i], X[va_i],
                               {**BASE_PARAMS, "seed": SEED}, N_ROUNDS)
        ref_oof[va_i] = m
        for seed in MEMBER_SEEDS:
            mm, _ = fit_predict(ds_fields, X[tr_i], y[tr_i], X[va_i],
                                member_params(seed), N_ROUNDS)
            member_oofs[seed][va_i] = mm

    ens_oof = np.mean([member_oofs[s] for s in MEMBER_SEEDS], axis=0)

    def rmse(pred, truth):
        return float(np.sqrt(mean_squared_error(truth, pred)))

    baseline_const_oof = np.full(len(y), float(y.mean()))  # mean predictor (global train mean)
    gate_spearman = float(spearmanr(ens_oof, y).statistic)
    ref_spearman = float(spearmanr(ref_oof, y).statistic)
    per_member_spearman = {str(s): float(spearmanr(member_oofs[s], y).statistic)
                           for s in MEMBER_SEEDS}

    metrics = {
        "meta": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "script": "src/ml/train_appeal.py",
            "lightgbm_version": lgb.__version__,
            "seed": SEED,
            "n_rows_total_dataset": int(n_total),
            "n_parity_rows_carved_out": int(len(parity_df)),
            "parity_rows_file": _rel(parity_path),
            "n_training_rows_used": int(len(y)),
            "data": {"train_file": _rel(csv_path),
                     "note": "no date column exists in any dataset; temporal holdout infeasible"},
            "features": FLAGS,
        },
        "gate": {
            "id": "G1",
            "threshold_spearman": G1_THRESHOLD,
            "primary_metric": "ensemble-mean OOF Spearman (the shipped aggregation)",
            "observed_ensemble_oof_spearman": round(gate_spearman, 6),
            "single_model_reference_oof_spearman": round(ref_spearman, 6),
            "per_member_oof_spearman": {k: round(v, 6) for k, v in per_member_spearman.items()},
            "decision": None,  # filled below
            "trust_tier": "random-holdout",
            "note": "decided BEFORE any tuning, per pre-registration; no tuning performed either way",
        },
        "cv": {
            "splitter": f"KFold(n_splits={N_FOLDS}, shuffle=True, random_state={SEED})",
            "trust_tier": "random-holdout",
            "n_rows": int(len(y)),
            "n_folds": N_FOLDS,
        },
        "rmse": {
            "ensemble_oof_rmse": rmse(ens_oof, y),
            "single_model_oof_rmse": rmse(ref_oof, y),
            "mean_predictor_baseline_rmse": rmse(baseline_const_oof, y),
            "trust_tier": "random-holdout",
        },
        "member_params": {str(s): member_params(s) for s in MEMBER_SEEDS},
        "n_rounds": N_ROUNDS,
    }

    gate_pass = gate_spearman >= G1_THRESHOLD
    metrics["gate"]["decision"] = "ship_ensemble" if gate_pass else "rules_arm"

    if gate_pass:
        # Final member refits on all training rows (parity rows untouched), for export.
        for seed in MEMBER_SEEDS:
            _, model = fit_predict(ds_fields, X, y, X[:1], member_params(seed), N_ROUNDS)
            p = out_dir / f"m2_member_s{seed}.txt"
            p.write_bytes(model.model_to_string().encode("utf-8"))
        metrics["artifacts"] = {
            "members": [f"out/m2_member_s{s}.txt" for s in MEMBER_SEEDS],
            "feature_spec": _rel(spec_path),
            "parity_rows": _rel(parity_path),
        }
    else:
        # Rule-based tips arm: OLS on the 12 flags, honest CV RMSE as band width.
        ols = LinearRegression().fit(X, y)
        pred_oof = np.zeros(len(y))
        for tr_i, va_i in kf:
            m_ols = LinearRegression().fit(X[tr_i], y[tr_i])
            pred_oof[va_i] = m_ols.predict(X[va_i])
        ols_rmse = rmse(pred_oof, y)
        modes = {f: int(df[f].mode(dropna=True)[0]) for f in FLAGS}
        rules = {
            "format": "appeal-rules-v1",
            "arm": "rules",
            "model_name": "m2_appeal_rules",
            "basis": ("rule-based: OLS coefficients of Pawpularity on the 12 composition "
                      "flags fit on training rows (parity rows excluded); NOT a gradient-boosted "
                      "model. Band half-width = this linear model's own OOF RMSE."),
            "gate": {"id": "G1", "threshold_spearman": G1_THRESHOLD,
                     "observed_ensemble_oof_spearman": round(gate_spearman, 6),
                     "decision": "rules_arm"},
            "flags": FLAGS,
            "intercept": float(ols.intercept_),
            "weights": {f: float(c) for f, c in zip(FLAGS, ols.coef_)},
            "defaults": modes,               # photo defaults = training mode per flag
            "score_range": [0.0, 100.0],
            "band_half_width": float(ols_rmse),  # honest fixed uncertainty width
            "oof_rmse": float(ols_rmse),
            "baseline_mean_predictor_rmse": rmse(baseline_const_oof, y),
            "trust_tier": "random-holdout",
        }
        rules_path = REPO / "models" / "m2_appeal_rules.json"
        rules_path.parent.mkdir(exist_ok=True)
        rules_path.write_text(json.dumps(rules, indent=2), encoding="utf-8")
        metrics["rules_arm"] = {"file": _rel(rules_path),
                                "oof_rmse": float(ols_rmse),
                                "weights": rules["weights"],
                                "trust_tier": "random-holdout"}
        metrics["artifacts"] = {
            "rules_file": _rel(rules_path),
            "feature_spec": _rel(spec_path),
            "parity_rows": _rel(parity_path),
        }

    metrics_path = out_dir / "m2_metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    print(f"G1 gate: ensemble-OOF Spearman = {gate_spearman:.4f} "
          f"(threshold {G1_THRESHOLD}) -> {metrics['gate']['decision']}")
    print(f"  single-model reference Spearman = {ref_spearman:.4f}")
    print(f"  per-member Spearman: { {k: round(v, 4) for k, v in per_member_spearman.items()} }")
    print(f"  RMSE ensemble={metrics['rmse']['ensemble_oof_rmse']:.3f} "
          f"single={metrics['rmse']['single_model_oof_rmse']:.3f} "
          f"mean-baseline={metrics['rmse']['mean_predictor_baseline_rmse']:.3f}")
    print(f"wrote {_rel(metrics_path)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())