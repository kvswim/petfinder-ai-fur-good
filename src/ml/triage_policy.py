#!/usr/bin/env python
"""Build models/triage_policy.json — cohort-derived triage thresholds (Task: blocker fix).

WHY THIS EXISTS (verified integration-probe fact): the frozen TRIAGE_THRESHOLDS
(0.6/65/0.4/55) were set against MOCK score ranges. Against shipped artifacts they are
incoherent: the rule-arm appeal ceiling is intercept 36.9015 + positive weights 7.2804 =
44.18, so "visibilityAppeal 65" (and even "photoHelpAppeal 55") are UNREACHABLE — triage
could only ever emit fundraise or photo-help (dead branch). This script derives every cut
from actual distributions over shipped artifacts + real data, deterministically.

COHORTS (all deterministic; no hand-picked numbers):
  urgency_cohort   m1_urgency (SHIPPED booster) predicting over the M1 parity-excluded
                   training rows (the same seed-42 carve the trainer uses), encoded with
                   the frozen m1 feature spec. n ≈ 12,993 real profiles.
  appeal_cohort_config_space   the EXHAUSTIVE reachable flag space of the rules arm:
                   all 2^12 = 4096 composition-flag configurations scored by the shipped
                   OLS rule (models/m2_appeal_rules.json). Because the score is linear in
                   flags, the analytic bounds are exact:
                     max = intercept + sum(positive weights)   [positive flags ON, negative OFF]
                     min = intercept + sum(negative weights)   [negative flags ON, positive OFF]
                   Flag semantics (what flag=1 means): each flag is a photo-composition
                   detector on the listing photo (e.g. Eyes=1 -> eyes visible; Blur=1 -> the
                   photo is blurry). The OLS signs are weak-signal empirical associations —
                   some counterintuitive (see honesty notes); they are NOT causal claims.
  appeal_cohort_real_rows      the shipped rules scored over the real pawpularity training
                   flag rows (n = 9,912) — "typical real listing photos".

POLICY (quantile rules; every cut cites its cohort quantile in `basis`):
  branch order (preserves the shipped product semantics: severe need overrides all):
    1. urgency >= fundraise_u_min                      -> fundraise
       cut = urgency-cohort p75 ("top quartile of real-profile risk")
    2. appeal >= visibility_a_min AND urgency < calm_u_max -> visibility-only
       visibility_a_min = config-space p75 ("top quartile of the REACHABLE photo space";
       default-state roster scores sit mid-band, so toggling flags matters)
       calm_u_max       = urgency-cohort p25 ("bottom quartile — genuinely calm")
    3. appeal < photo_help_a_below                     -> photo-help
       cut = config-space p25 ("bottom quartile of the reachable space")
    4. else                                            -> fundraise (moderate, adequate listing)

Stability: no RNG anywhere (fixed seeds only live in the M1 carve reproduction); reruns
on the same artifacts produce byte-identical output except key order (sorted where noted).

Usage: python src/ml/triage_policy.py [--data-dir data/raw] [--m1-model models/m1_urgency.lgb.txt]
       [--m1-spec out/m1_feature_spec.json] [--rules models/m2_appeal_rules.json]
       [--out models/triage_policy.json] [--manifest models/manifest.json]
"""
from __future__ import annotations

import argparse
import itertools
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

FORMAT = "triage-policy-v1"
Q_LEVELS = [10, 25, 50, 70, 75, 90]


def quantiles(values: np.ndarray) -> dict:
    q = {f"p{lvl}": round(float(np.percentile(values, lvl)), 6) for lvl in Q_LEVELS}
    q["min"] = round(float(np.min(values)), 6)
    q["max"] = round(float(np.max(values)), 6)
    q["mean"] = round(float(np.mean(values)), 6)
    return q


def cohort_predictions(data_dir: Path, m1_model: Path, m1_spec_path: Path):
    """Parity-excluded training rows + shipped-M1 urgency predictions for them.

    Single source of truth reused by the policy builder AND the roster's archetype
    staging (documented rank-rule selection over the SAME deterministic cohort).
    Reproduces the M1 trainer's parity carve exactly (seed 42, stratified).
    """
    import lightgbm as lgb
    import features as feat

    train_csv = data_dir / "petfinder-adoption-prediction" / "train" / "train.csv"
    df = pd.read_csv(train_csv)
    y_all = (df["AdoptionSpeed"] >= 3).astype(int).to_numpy()

    idx_all = np.arange(len(df))
    n_parity = min(2000, max(200, len(df) // 7))
    tr_idx, _pa = train_test_split(idx_all, test_size=n_parity / len(df),
                                   random_state=42, stratify=y_all)
    spec = feat.load_spec(m1_spec_path)
    X = feat.encode_frame(df.iloc[tr_idx].reset_index(drop=True), spec)
    booster = lgb.Booster(model_file=str(m1_model))
    return df.iloc[tr_idx].reset_index(drop=True), booster.predict(X)


def urgency_cohort(data_dir: Path, m1_model: Path, m1_spec_path: Path) -> dict:
    rows, probs = cohort_predictions(data_dir, m1_model, m1_spec_path)
    train_name = "train.csv"
    return {
        "source": f"{train_name} — M1 parity-excluded training rows (seed-42 carve reproduced)",
        "n": int(len(probs)),
        "model": str(m1_model),
        "quantiles": quantiles(probs),
        "share_above_legacy_0.6_cut": round(float((probs >= 0.6).mean()), 6),
        "share_below_legacy_0.4_cut": round(float((probs < 0.4).mean()), 6),
    }


def appeal_cohorts(rules: dict, data_dir: Path) -> dict:
    w = rules["weights"]
    flags = list(rules["flags"])
    intercept = float(rules["intercept"])

    # Exhaustive reachable configuration space (deterministic iteration order).
    combos = np.array(list(itertools.product([0, 1], repeat=len(flags))), dtype=np.float64)
    wvec = np.array([w[f] for f in flags], dtype=np.float64)
    scores = intercept + combos @ wvec
    config_space = quantiles(scores)

    # Real pawpularity rows scored with the shipped rules.
    pp = pd.read_csv(data_dir / "petfinder-pawpularity-score" / "train.csv")
    real_scores = intercept + pp[flags].to_numpy(dtype=np.float64) @ wvec
    real_rows = quantiles(real_scores)

    default_state = intercept + sum(w[f] * rules["defaults"][f] for f in flags)
    analytic_max = round(intercept + sum(v for v in w.values() if v > 0), 6)
    analytic_min = round(intercept + sum(v for v in w.values() if v < 0), 6)
    assert abs(analytic_max - config_space["max"]) < 1e-9, "enumerated max != analytic bound"
    assert abs(analytic_min - config_space["min"]) < 1e-9, "enumerated min != analytic bound"

    return {
        "config_space": {
            "n_configs": int(len(scores)),
            "flag_meaning": ("each flag is a photo-composition detector on the listing photo "
                             "(flag=1 -> property present: Eyes=1 eyes visible, Blur=1 blurry, ...)"),
            "analytic_bounds": {"max": analytic_max, "min": analytic_min,
                                "derivation": "score is linear in flags: max = intercept + sum(positive weights) with negative flags OFF; min symmetric"},
            "quantiles_uniform_weighted": config_space,
        },
        "real_rows": {
            "source": "petfinder-pawpularity-score/train.csv flag columns scored with the shipped OLS rules",
            "n": int(len(real_scores)),
            "quantiles": real_rows,
        },
        "roster_default_appeal": round(default_state, 4),
        "roster_default_note": ("the rule-arm score depends ONLY on flag states, so every roster pet "
                                  "scores identically at default flag states; differentiation comes from "
                                  "user photo-lab toggles (reachable space) — cited in the policy basis"),
    }


def build_policy(data_dir: Path, m1_model: Path, m1_spec: Path, rules_path: Path) -> dict:
    rules = json.loads(rules_path.read_text(encoding="utf-8"))
    urg = urgency_cohort(data_dir, m1_model, m1_spec)
    app = appeal_cohorts(rules, data_dir)

    qu = urg["quantiles"]
    qapp = app["config_space"]["quantiles_uniform_weighted"]

    policy = {
        "format": FORMAT,
        "model_name": "triage_policy",
        "branch_order": ["fundraise_high_urgency", "visibility_only",
                         "photo_help_low_appeal", "fundraise_moderate"],
        "policy": {
            "fundraise_u_min": qu["p75"],
            "fundraise_u_min_basis": f"urgency-cohort p75 = {qu['p75']} (top quartile of m1_urgency predictions over {urg['n']:,} real parity-excluded training rows)",
            "calm_u_max": qu["p25"],
            "calm_u_max_basis": f"urgency-cohort p25 = {qu['p25']} (bottom quartile — genuinely calm listing)",
            "visibility_a_min": qapp["p75"],
            "visibility_a_min_basis": f"appeal config-space p75 = {qapp['p75']} (top quartile of the {app['config_space']['n_configs']:,} REACHABLE flag configurations; analytic max {app['config_space']['analytic_bounds']['max']})",
            "photo_help_a_below": qapp["p25"],
            "photo_help_a_below_basis": f"appeal config-space p25 = {qapp['p25']} (bottom quartile of the reachable flag space; analytic min {app['config_space']['analytic_bounds']['min']})",
        },
        "derivation": {"urgency_cohort": urg, "appeal_cohorts": app},
        "legacy_threshold_diagnostic": {
            "old_fundraise_cut_0.6_share_of_real_cohort": urg["share_above_legacy_0.6_cut"],
            "note": ("the frozen 0.6/65/0.4/55 mock-era thresholds are inconsistent with shipped "
                     "distributions (appeal ceiling 44.18 < 65 made visibility-only dead code); this "
                     "artifact replaces them with cohort quantiles"),
        },
        "honesty_notes": [
            ("The appeal arm is the Gate-G1 fallback RULES arm: OLS associations on weak flags, some "
             "counterintuitive signs (e.g. Eyes=1 carries a negative coefficient). 'Strong listing' here "
             "means 'top quartile of the reachable flag space under a weak-signal model' — not an absolute "
             "quality claim."),
            ("Urgency cuts describe the real-data M1 distribution (AUC 0.685, near-balanced classes); they "
             "are risk-band references for routing interventions, not calibrated per-pet probabilities of "
             "anything beyond long-stay risk."),
            ("All thresholds are deterministic quantiles over shipped artifacts + the two real cohorts; no "
             "threshold was chosen to make any demo pet pass (archetype staging happens in the reachable "
             "space instead — see pet_roster.json v2)."),
        ],
    }
    return policy


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", default=str(REPO / "data" / "raw"))
    ap.add_argument("--m1-model", default=str(REPO / "models" / "m1_urgency.lgb.txt"))
    ap.add_argument("--m1-spec", default=str(REPO / "out" / "m1_feature_spec.json"))
    ap.add_argument("--rules", default=str(REPO / "models" / "m2_appeal_rules.json"))
    ap.add_argument("--out", default=str(REPO / "models" / "triage_policy.json"))
    ap.add_argument("--manifest", default=str(REPO / "models" / "manifest.json"))
    args = ap.parse_args()

    policy = build_policy(Path(args.data_dir), Path(args.m1_model), Path(args.m1_spec),
                          Path(args.rules))
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(policy, indent=2), encoding="utf-8")

    from register_artifact import register
    entry = register(Path(args.manifest), out_path, FORMAT, model_name="triage_policy",
                     note=("Cohort-derived triage thresholds replacing the mock-era frozen constants. "
                           "Derivation: quantiles over (a) m1_urgency predictions on real parity-excluded "
                           "training rows and (b) the exhaustive reachable appeal flag space (+ real pawpularity "
                           "rows). Deterministic; reruns byte-identical."),
                     pedigree={"dataset": "real adoption train rows + pawpularity flags (shipped artifacts)",
                               "rows": policy["derivation"]["urgency_cohort"]["n"],
                               "cv_scheme": "cohort quantiles (no fitting)",
                               "primary_metric": "threshold coherence",
                               "value": None,
                               "trust_tier": "random-holdout"})

    p = policy["policy"]
    d = policy["derivation"]
    print(f"urgency cohort n={d['urgency_cohort']['n']:,}: p25={d['urgency_cohort']['quantiles']['p25']} "
          f"p75={d['urgency_cohort']['quantiles']['p75']} mean={d['urgency_cohort']['quantiles']['mean']}")
    print(f"appeal config space: min={d['appeal_cohorts']['config_space']['analytic_bounds']['min']} "
          f"max={d['appeal_cohorts']['config_space']['analytic_bounds']['max']} "
          f"p25={d['appeal_cohorts']['config_space']['quantiles_uniform_weighted']['p25']} "
          f"p75={d['appeal_cohorts']['config_space']['quantiles_uniform_weighted']['p75']}")
    print(f"appeal real rows: p50={d['appeal_cohorts']['real_rows']['quantiles']['p50']} "
          f"p75={d['appeal_cohorts']['real_rows']['quantiles']['p75']}")
    print(f"roster default appeal: {d['appeal_cohorts']['roster_default_appeal']}")
    print("resolved policy:")
    for k, v in p.items():
        if k != "branch_order":
            print(f"  {k} = {v}")
    print(f"wrote {out_path}; manifest entry sha256 {entry['sha256'][:16]}…")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())