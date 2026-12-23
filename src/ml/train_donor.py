#!/usr/bin/env python
"""M3 donor-response models on synthetic logs (see src/ml/synthetic_donors.py).

Models:
  m3_donation_amount  regression: expected donated RM per exposure (tier included)
  m3_donate_prob      binary classifier: P(donate | exposure context)
  m3_churn_risk       binary classifier, donor-level: inactive >= 60d after engagement
  m3_patron_fit       binary classifier: P(weekly patron conversion | persona weights,
                      pet feature columns encoded with the M1-spec-compatible mapping)

Validation (pre-registered in this file BEFORE running):
  PRIMARY   shifted holdout A->B: fit on ALL regime-A rows (parity carve-out
            excluded), evaluate on regime B. Classifiers: ROC AUC; regressor:
            Spearman rank correlation + RMSE. trust_tier "shifted-holdout".
  SECONDARY random holdout within A: KFold(5, shuffle=True, random_state=42) OOF.
            trust_tier "random-holdout".

Gate G2 (pre-registered): ship M3 into the web bundle ONLY IF the shifted
holdout AUC of m3_patron_fit >= 0.65. The gate decision row goes into
experiments/ledger.md BEFORE any post-gate work on the affected arm. If it
fails: pivot to transparent flat tiers (already shipped in inference_api
recommendTiers) + sensitivity table, and patronMatch keeps throwing "M3 pending".

No tuning is performed either way (honesty rule).

Outputs: out/m3_metrics.json, out/m3_*_feature_spec.json, out/m3_<model>.txt,
out/m3_parity_rows.csv (carved with seed 42 BEFORE any fitting — Gate G4 rows).
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.metrics import mean_squared_error, roc_auc_score
from sklearn.model_selection import KFold, train_test_split

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

import features as feat                     # noqa: E402
import synthetic_donors as sd               # noqa: E402  (generator constants echo)

SEED = 42
N_FOLDS = 5
N_ROUND = 120          # keep each exported JSON < ~150 KB
NUM_LEAVES = 15
MIN_CHILD_SAMPLES = 20
LEARNING_RATE = 0.05
G2_THRESHOLD = 0.65    # pre-registered: patron-fit shifted-holdout AUC floor

PERSONA_COLS = ["w_social", "w_causal", "w_recurring", "w_oneoff"]
EXTRA_CTX_COLS = ["recency_days", "freq_prior_12m", "monetary_avg_rm", "tenure_months",
                  "mobile_prob_donor", "is_burst_donor", "tier_amount", "device_mobile",
                  "appeal_indep"]
PET_COLS = sd.PET_M1_COLS                      # the 19 real M1-spec columns
EXP_FEATURES = PERSONA_COLS + EXTRA_CTX_COLS + PET_COLS          # 32
CHURN_FEATURES = PERSONA_COLS + ["last_activity_day", "monetary_avg_rm", "tenure_months",
                                 "mobile_prob_donor", "is_burst_donor",
                                 "n_exposures", "n_donations"]   # 12 donor-level
PATRON_PET_SOURCE = "m1"                       # pet columns reuse the M1 spec verbatim

LGB_BASE = {
    "learning_rate": LEARNING_RATE,
    "num_leaves": NUM_LEAVES,
    "min_child_samples": MIN_CHILD_SAMPLES,
    "seed": SEED,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 1,
    "verbosity": -1,
}


def train_model(objective: str, X: np.ndarray, y: np.ndarray, names: list[str],
                rounds: int = N_ROUND) -> lgb.Booster:
    params = {**LGB_BASE, "objective": objective}
    ds = lgb.Dataset(X, label=y, feature_name=names, free_raw_data=False)
    return lgb.train(params, ds, num_boost_round=rounds)


def spec_from_cols(df: pd.DataFrame, cols: list[str], model_name: str,
                   base_spec: dict | None = None) -> dict:
    """Numeric spec; if base_spec given (patron model), reuse its entries verbatim
    for the columns it already defines (M1-compatible encoding), else build fresh."""
    feats = []
    for c in cols:
        entry = None
        if base_spec:
            entry = next((f for f in base_spec["features"] if f["name"] == c), None)
        if entry is None:
            med = df[c].median(skipna=True)
            impute = None if (med is None or not np.isfinite(float(med))) else float(med)
            entry = {"name": c, "kind": "numeric", "source_column": c, "map": None,
                     "impute": impute}
        feats.append(dict(entry))
    spec = {
        "spec_version": feat.SPEC_VERSION,
        "model_name": model_name,
        "feature_names": [f["name"] for f in feats],
        "features": feats,
        "dropped_columns": {},
        "group_column": None,
        "encoding_rules": {"numeric": "float(value); missing/non-finite -> 'impute' (training median), else NaN",
                           "categorical": "map[str(value)]; miss -> NaN"},
        "missing_policy": "same frozen policy as M1: numeric median imputation before trees",
    }
    return spec


def encode(df: pd.DataFrame, spec: dict) -> np.ndarray:
    return feat.encode_frame(df, spec)


def classify_metrics(y_true, p) -> dict:
    try:
        auc = float(roc_auc_score(y_true, p))
    except ValueError:
        auc = None
    return {"auc": auc}


def calibration_report(oof_p: np.ndarray, y: np.ndarray, bins: int = 10) -> dict:
    """Decile reliability of raw LightGBM probabilities on the OOF vector."""
    edges = np.linspace(0.0, 1.0, bins + 1)
    idx = np.clip(np.digitize(oof_p, edges[1:-1], right=True), 0, bins - 1)
    table = []
    max_gap = 0.0
    for b in range(bins):
        m = idx == b
        if not m.any():
            continue
        mean_pred = float(oof_p[m].mean())
        obs = float(y[m].mean())
        max_gap = max(max_gap, abs(mean_pred - obs))
        table.append({"bin": b, "n": int(m.sum()),
                      "mean_pred": round(mean_pred, 4), "observed_rate": round(obs, 4)})
    return {"method": f"{bins}-decile reliability of raw OOF probabilities (no post-hoc calibration)",
            "max_abs_gap": round(max_gap, 4),
            "brier_oof": round(float(np.mean((oof_p - y) ** 2)), 4),
            "table": table, "trust_tier": "random-holdout"}


def churn_frame(df_exposure: pd.DataFrame, df_labels: pd.DataFrame) -> pd.DataFrame:
    """Donor-level churn frame: H1-snapshot FEATURES + year-end LABEL.

    HONEST PROTOCOL (avoids a tautology): the churn LABEL is the year-end state
    (inactive >= 60d by day 365), but FEATURES are a first-half snapshot only:
    activity up to day 182 plus static donor attributes. The model therefore
    predicts future inactivity instead of reading the label's own definition.
    Donors with zero exposures in H1 are excluded (no signal; documented).

    Module-level so src/ml/build_demo_donors.py can build demo rows through the
    EXACT same aggregation (single source of truth).
    """
    h1 = df_exposure[df_exposure["day_of_year"] <= 182]
    snap = h1.assign(_one=1).groupby("donor_id", as_index=False).agg(
        w_social=("w_social", "first"),
        w_causal=("w_causal", "first"),
        w_recurring=("w_recurring", "first"),
        w_oneoff=("w_oneoff", "first"),
        last_activity_day=("day_of_year", "max"),   # H1 snapshot recency
        monetary_avg_rm=("monetary_avg_rm", "first"),
        tenure_months=("tenure_months", "first"),
        mobile_prob_donor=("mobile_prob_donor", "first"),
        is_burst_donor=("is_burst_donor", "first"),
        n_exposures=("_one", "sum"),
        n_donations=("donated", "sum"),
    )
    labels = df_labels.groupby("donor_id", as_index=False).agg(churn_60d=("churn_60d", "max"))
    return snap.merge(labels, on="donor_id", how="inner")


def main() -> int:
    out_dir = REPO / "out"
    df_a = pd.read_csv(out_dir / "donor_logs_regimeA.csv")
    df_b = pd.read_csv(out_dir / "donor_logs_regimeB.csv")

    # --- parity rows carved BEFORE any fitting (Gate G4 protocol, seed 42) ---
    n_parity = min(2000, max(200, len(df_a) // 7))
    idx_all = np.arange(len(df_a))
    fit_idx, pa_idx = train_test_split(idx_all, test_size=n_parity / len(df_a),
                                       random_state=SEED)
    parity_path = out_dir / "m3_parity_rows.csv"
    df_a.iloc[pa_idx].to_csv(parity_path, index=False)

    A = df_a.iloc[fit_idx].reset_index(drop=True)   # fitting frame (parity excluded)
    B = df_b                                         # full shifted holdout
    print(f"regime A fit rows: {len(A):,} (parity carved: {len(pa_idx):,}); regime B: {len(B):,}")

    m1_spec = feat.load_spec(out_dir / "m1_feature_spec.json")

    # ---------------- exposure-level models (amount + donate) ----------------
    exp_spec = spec_from_cols(A, EXP_FEATURES, "m3_donation")
    Xa_exp = encode(A, exp_spec)
    ya_amt = A["donated_rm"].to_numpy(dtype=np.float64)
    ya_bin = A["donated"].to_numpy()
    Xb_exp = encode(B, exp_spec)
    yb_amt = B["donated_rm"].to_numpy(dtype=np.float64)
    yb_bin = B["donated"].to_numpy()

    # ---------------- donor-level churn model ----------------
    # (churn_frame lives at module level — shared with build_demo_donors.py so the
    #  demo sample and the training frame aggregate identically. HONEST PROTOCOL note
    #  travels with that function's docstring.)

    # Regime A rows exclude the exposure-parity carve-out for FITTING; the label
    # frame may reference all of regime A (labels were computed at generation).
    da_all = churn_frame(A, df_a)
    db_ = churn_frame(B, df_b)

    # Churn-task parity rows (donor level), carved BEFORE the churn fit (seed 42).
    n_churn_parity = min(500, max(100, len(da_all) // 10))
    d_idx = np.arange(len(da_all))
    c_fit_i, c_pa_i = train_test_split(d_idx, test_size=n_churn_parity / len(da_all),
                                       random_state=SEED)
    churn_parity_path = out_dir / "m3_parity_rows_churn.csv"
    da_all.iloc[c_pa_i].to_csv(churn_parity_path, index=False)
    da = da_all.iloc[c_fit_i].reset_index(drop=True)

    churn_spec = spec_from_cols(da, CHURN_FEATURES, "m3_churn")
    Xa_ch = encode(da, churn_spec)
    Xb_ch = encode(db_, churn_spec)
    ya_ch = da["churn_60d"].to_numpy()
    yb_ch = db_["churn_60d"].to_numpy()

    # ---------------- patron-fit model (persona weights + M1-encoded pet cols) ----
    m1_feats_by_name = {f["name"]: f for f in m1_spec["features"]}
    merged_feats = [dict(m1_feats_by_name[c]) for c in PET_COLS]  # verbatim M1 entries
    for c in PERSONA_COLS:
        med = float(A[c].median())
        merged_feats.append({"name": c, "kind": "numeric", "source_column": c,
                             "map": None, "impute": med})
    patron_spec = {
        "spec_version": feat.SPEC_VERSION,
        "model_name": "m3_patron_fit",
        "feature_names": [f["name"] for f in merged_feats],
        "features": merged_feats,
        "dropped_columns": {},
        "group_column": None,
        "encoding_rules": m1_spec["encoding_rules"],
        "missing_policy": ("pet columns reuse the M1 feature spec entries VERBATIM "
                           "(names + frozen medians) so docs/js/features.js encodes them "
                           "identically for the real bundle; persona weights append as plain "
                           "numerics with their own medians."),
        "pet_encoding_source": "out/m1_feature_spec.json",
    }
    Xa_pa = encode(A, patron_spec)
    Xb_pa = encode(B, patron_spec)
    ya_pa = A["weekly_converted"].to_numpy()
    yb_pa = B["weekly_converted"].to_numpy()

    # ---------------- fit + evaluate ----------------
    def eval_binary(name: str, Xa, ya, Xb, yb, cols, store: dict | None = None) -> dict:
        kf = KFold(n_splits=N_FOLDS, shuffle=True, random_state=SEED)
        oof = np.zeros(len(ya))
        for tr, va in kf.split(Xa, ya):
            m = train_model("binary", Xa[tr], ya[tr], cols)
            oof[va] = m.predict(Xa[va])
        oof_auc = float(roc_auc_score(ya, oof))
        final = train_model("binary", Xa, ya, cols)
        shift_auc = float(roc_auc_score(yb, final.predict(Xb)))
        if store is not None:
            store["oof"] = (oof, ya)
        return {
            "secondary_random_holdout": {"oof_auc": round(oof_auc, 6),
                                         "cv_scheme": f"KFold({N_FOLDS}, shuffle=True, random_state={SEED})",
                                         "trust_tier": "random-holdout"},
            "primary_shifted_holdout": {"auc_a_to_b": round(shift_auc, 6),
                                        "cv_scheme": "train regime A (parity rows excluded) -> test regime B",
                                        "trust_tier": "shifted-holdout"},
            "positives_rate": {"regimeA": round(float(ya.mean()), 4),
                               "regimeB": round(float(yb.mean()), 4)},
        }

    res = {}
    donate_store: dict = {}
    res["donate_prob"] = eval_binary("donate", Xa_exp, ya_bin, Xb_exp, yb_bin,
                                     exp_spec["feature_names"], store=donate_store)
    oof_d, y_d = donate_store["oof"]
    res["donate_prob"]["calibration"] = calibration_report(oof_d, y_d)

    # amount regressor
    kf = KFold(n_splits=N_FOLDS, shuffle=True, random_state=SEED)
    oof_amt = np.zeros(len(ya_amt))
    for tr, va in kf.split(Xa_exp, ya_amt):
        m = train_model("regression", Xa_exp[tr], ya_amt[tr], exp_spec["feature_names"])
        oof_amt[va] = m.predict(Xa_exp[va])
    amt_final = train_model("regression", Xa_exp, ya_amt, exp_spec["feature_names"])
    pred_b = amt_final.predict(Xb_exp)
    res["donation_amount"] = {
        "secondary_random_holdout": {
            "spearman_oof": round(float(spearmanr(oof_amt, ya_amt).statistic), 6),
            "rmse_oof": round(float(np.sqrt(mean_squared_error(ya_amt, oof_amt))), 4),
            # honest interval half-width for JS-side ranges (std of OOF residuals)
            "oof_residual_std": round(float(np.std(oof_amt - ya_amt)), 4),
            "baseline_rmse_mean_predictor": round(float(np.sqrt(mean_squared_error(
                ya_amt, np.full(len(ya_amt), ya_amt.mean())))), 4),
            "cv_scheme": f"KFold({N_FOLDS}, shuffle=True, random_state={SEED})",
            "trust_tier": "random-holdout"},
        "primary_shifted_holdout": {
            "spearman_a_to_b": round(float(spearmanr(pred_b, yb_amt).statistic), 6),
            "rmse_a_to_b": round(float(np.sqrt(mean_squared_error(yb_amt, pred_b))), 4),
            "baseline_rmse_mean_predictor_B": round(float(np.sqrt(mean_squared_error(
                yb_amt, np.full(len(yb_amt), yb_amt.mean())))), 4),
            "cv_scheme": "train regime A (parity rows excluded) -> test regime B",
            "trust_tier": "shifted-holdout"},
    }

    res["churn_risk"] = eval_binary("churn", Xa_ch, ya_ch, Xb_ch, yb_ch,
                                    churn_spec["feature_names"])
    res["patron_fit"] = eval_binary("patron", Xa_pa, ya_pa, Xb_pa, yb_pa,
                                    patron_spec["feature_names"])

    gate_observed = res["patron_fit"]["primary_shifted_holdout"]["auc_a_to_b"]
    gate_pass = gate_observed >= G2_THRESHOLD
    gate = {
        "id": "G2",
        "threshold_shifted_auc": G2_THRESHOLD,
        "model": "m3_patron_fit",
        "metric": "shifted-holdout ROC AUC (train regime A -> test regime B)",
        "observed": gate_observed,
        "decision": "ship_m3_bundle" if gate_pass else "flat_tiers_fallback",
        "trust_tier": "shifted-holdout",
        "note": ("pre-registered before fitting; decided BEFORE any post-gate work; no "
                 "tuning performed either way"),
    }

    # ---------------- save models (only if gate passes) + specs ----------------
    artifacts = {}
    if gate_pass:
        final_donate = train_model("binary", Xa_exp, ya_bin, exp_spec["feature_names"])
        final_churn = train_model("binary", Xa_ch, ya_ch, churn_spec["feature_names"])
        final_patron = train_model("binary", Xa_pa, ya_pa, patron_spec["feature_names"])
        for name, model in [("m3_donation_amount", amt_final), ("m3_donate_prob", final_donate),
                            ("m3_churn_risk", final_churn), ("m3_patron_fit", final_patron)]:
            p = out_dir / f"{name}.txt"
            p.write_bytes(model.model_to_string().encode("utf-8"))
            artifacts[name] = p.relative_to(REPO).as_posix()

    spec_writes = {
        "m3_donation_feature_spec.json": exp_spec,
        "m3_churn_feature_spec.json": churn_spec,
        "m3_patron_feature_spec.json": patron_spec,
    }
    for fname, sp in spec_writes.items():
        feat.write_spec(sp, out_dir / fname)

    metrics = {
        "meta": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "script": "src/ml/train_donor.py",
            "lightgbm_version": lgb.__version__,
            "seed": SEED,
            "n_rows_regimeA_total": int(len(df_a)),
            "n_rows_regimeA_fit": int(len(A)),
            "n_rows_regimeB_test": int(len(B)),
            "n_parity_rows_carved_out": int(len(pa_idx)),
            "parity_rows_file": parity_path.relative_to(REPO).as_posix(),
            "churn_parity_rows_file": churn_parity_path.relative_to(REPO).as_posix(),
            "n_churn_donors_fit": int(len(da)),
            "n_churn_donors_shift_test": int(len(db_)),
            "model_params": {**LGB_BASE, "n_estimators": N_ROUND, "early_stopping": False},
            "assumptions_echo": {
                "source_of_truth": "src/ml/synthetic_donors.py header (quoted in writeup)",
                "personas": {k: {"base_weights": {d: float(v) for d, v in zip(
                    sd.DIMS, val["base"])}, "share": val["share"]}
                    for k, val in sd.PERSONAS.items()},
                "tier_base_logits_regimeA": sd.B0_A,
                "regimeB_perturbations": {
                    "donor_base": [5000, 6500],
                    "mobile_mean": [0.55, 0.75],
                    "burst_share": [0.03, 0.08],
                    "tier_logit_multipliers": sd.B0_B_SHIFT,
                    "regimeB_seed": SEED + 1,
                },
                "patron_conversion": "p_convert = sigmoid(-3.8 + 5.0*w_recurring*pet_quality)",
                "note": ("synthetic data — no real donor records exist or were used; pet "
                         "columns use the real M1 feature-spec names/encoding"),
            },
        },
        "models": res,
        "churn_task_note": ("label = year-end inactive>=60d state; features = first-half "
                            "(<= day 182) snapshot + static attributes, so the task is genuine "
                            "forward prediction, not reading the label definition. Donors with "
                            "no H1 exposures are excluded (cold start handled by product rules)."),
        "gate": gate,
        "artifacts": artifacts,
    }
    metrics_path = out_dir / "m3_metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    print(f"G2 gate: patron-fit shifted AUC = {gate_observed:.4f} (threshold {G2_THRESHOLD}) "
          f"-> {gate['decision']}")
    for k, v in res.items():
        sec = v["secondary_random_holdout"]; pri = v["primary_shifted_holdout"]
        if "auc" in str(sec) or "oof_auc" in sec:
            print(f"  {k}: AUC oof={sec.get('oof_auc')} shifted={pri.get('auc_a_to_b')}")
        else:
            print(f"  {k}: spearman oof={sec.get('spearman_oof')} shifted={pri.get('spearman_a_to_b')} "
                  f"| rmse oof={sec.get('rmse_oof')} shifted={pri.get('rmse_a_to_b')}")
    print(f"wrote {metrics_path.relative_to(REPO).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())