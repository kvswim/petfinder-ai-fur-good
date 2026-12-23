#!/usr/bin/env python
"""Build models/demo_donor_sample.json — deterministic demo donor rows for the UI's
resurface/re-engagement panel (scoreChurn / rankResurface consumers).

Provenance (hard requirement, embedded in the artifact): SYNTHETIC seeded sample of
generator regime A; NOT real donor data.

Design:
  * Donor population = regime-A exposure log aggregated through train_donor.churn_frame
    (the EXACT training aggregation: H1-snapshot features <= day 182 + year-end label),
    so demo rows are feature-compatible with the shipped m3_churn_risk model by
    construction. Encoding at inference happens through the model's own feature_names +
    impute_values (docs/js/features.js), identical to Python encode_frame on these raw
    columns — no pre-encoded values are stored here.
  * Sampling: seed 42, n=60 donors drawn without replacement from the eligible H1-active
    population (sorted by donor_id first for full determinism), output sorted by donor_id.
  * History summary fields for UI display/ordering are a YEAR-END view (as of day 365):
    last_active_days_ago, prior_pledges_count, total_prior_rm, persona. The generator's
    own churn_60d label is included, clearly named as ground truth (not a prediction).

Size guard: hard-fails if the artifact exceeds 40 KB raw (brief requirement).

Usage: python src/ml/build_demo_donors.py [--logs PATH] [--n 60] [--seed 42]
       [--out models/demo_donor_sample.json] [--manifest models/manifest.json]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

from train_donor import CHURN_FEATURES, churn_frame  # single source of truth
from synthetic_donors import DAYS

FORMAT = "demo-donor-sample-v1"
MAX_BYTES = 40 * 1024


def build_sample(logs_path: Path, n: int, seed: int) -> dict:
    df = pd.read_csv(logs_path)
    frame = churn_frame(df, df)              # H1 features + year-end churn label (training path)
    hist = df.groupby("donor_id", as_index=False).agg(
        last_active_day_full=("day_of_year", "max"),
        prior_pledges_count=("donated", "sum"),
        total_prior_rm=("donated_rm", "sum"),
        persona=("persona", "first"),
        archetype_label=("archetype_label", "first"),
    )
    merged = frame.merge(hist, on="donor_id", how="inner").sort_values("donor_id")

    n_eligible = len(merged)
    if n_eligible < n:
        raise RuntimeError(f"eligible donor population {n_eligible} < requested sample {n}")
    rng = np.random.default_rng(seed)
    pick = sorted(rng.choice(np.arange(n_eligible), size=n, replace=False).tolist())

    donors = []
    for i in pick:
        row = merged.iloc[int(i)]
        entry = {"donor_id": str(row["donor_id"]), "persona": str(row["persona"])}
        for col in CHURN_FEATURES:           # exact shipped model feature columns (H1 snapshot semantics)
            v = row[col]
            entry[col] = float(v) if isinstance(v, (float, np.floating)) else int(v)
        # year-end history view for UI display + rankResurface ordering
        entry["last_active_days_ago"] = int(DAYS - int(row["last_active_day_full"]))
        entry["prior_pledges_count"] = int(row["prior_pledges_count"])
        entry["total_prior_rm"] = round(float(row["total_prior_rm"]), 2)
        entry["churn_60d_generator_label"] = int(row["churn_60d"])   # ground truth, NOT a prediction
        donors.append(entry)

    return {
        "format": FORMAT,
        "model_name": "demo_donor_sample",
        "pedigree_note": "synthetic seeded sample of generator regime A; not real donor data",
        "derivation": {
            "source_log": str(logs_path.name) + " (src/ml/synthetic_donors.py regime A, seed 42)",
            "seed": seed,
            "n_requested": n,
            "n_eligible_population": int(n_eligible),
            "sampling_rule": ("donor_id-sorted eligible population; numpy default_rng(seed).choice without "
                              "replacement; output re-sorted by donor_id (fully deterministic)"),
            "feature_convention": ("churn feature columns use train_donor.churn_frame's H1-snapshot aggregation "
                                   "(activity <= day 182 + static attributes), the EXACT training code path; "
                                   "history fields are a year-end view (as of day 365) for UI display/ordering"),
            "encoding_note": ("scoreChurn/rankResurface encode these raw columns through the shipped m3_churn_risk "
                              "model's feature_names + impute_values (docs/js/features.js), identical to Python "
                              "encode_frame; no pre-encoded values are stored here"),
            "label_note": "churn_60d_generator_label is the generator's ground-truth label, not a model prediction",
        },
        "churn_feature_columns": list(CHURN_FEATURES),
        "history_fields": ["last_active_days_ago", "prior_pledges_count", "total_prior_rm", "persona"],
        "donors": donors,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--logs", default=str(REPO / "out" / "donor_logs_regimeA.csv"))
    ap.add_argument("--n", type=int, default=60)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", default=str(REPO / "models" / "demo_donor_sample.json"))
    ap.add_argument("--manifest", default=str(REPO / "models" / "manifest.json"))
    args = ap.parse_args()

    sample = build_sample(Path(args.logs), args.n, args.seed)
    text = json.dumps(sample, indent=2)
    if len(text.encode("utf-8")) > MAX_BYTES:
        print(f"FAIL: artifact {len(text.encode('utf-8')):,} B exceeds the {MAX_BYTES:,} B budget; reduce --n",
              file=sys.stderr)
        return 1
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(text, encoding="utf-8")

    from register_artifact import register
    entry = register(Path(args.manifest), out_path, FORMAT, model_name="demo_donor_sample",
                     note=sample["pedigree_note"] + " — powers the resurface panel demo; deterministic seed 42.")

    donors = sample["donors"]
    risks = [d["last_active_days_ago"] for d in donors]
    labels = sum(d["churn_60d_generator_label"] for d in donors)
    print(f"wrote {out_path} ({len(text.encode('utf-8')):,} B / budget {MAX_BYTES:,} B)")
    print(f"donors: {len(donors)} | eligible population: {sample['derivation']['n_eligible_population']}")
    print(f"generator-label churn positives in sample: {labels}/{len(donors)}")
    print(f"last_active_days_ago range: {min(risks)}..{max(risks)} | personas: "
          f"{sorted({d['persona'] for d in donors})}")
    print(f"manifest entry registered: format={entry['format']} sha256={entry['sha256'][:16]}…")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())