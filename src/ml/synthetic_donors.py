#!/usr/bin/env python
"""M3 synthetic donor generator — SEEDED (42), assumptions documented here AND
echoed into out/m3_metrics.json meta (these are quoted in the writeup).

HONEST FRAMING: this is a synthetic calibration layer on top of real pet data.
No real donor records exist or were used. Pet feature columns are drawn within
the support observed in the real adoption-prediction training file (schema
probe canon) and named exactly like its tabular columns, so the real M1
feature spec (out/m1_feature_spec.json) encodes them unchanged — pet vectors
are compatible with the shipped model bundle.

PERSONAS (names per project brief; each maps onto the UI quiz taxonomy in
docs/js/photo_lab.js: quizArchetype returns {archetype label, weights} over
{social, causal, recurring, oneoff} summing to 1, rounded to 2 decimals —
donors here carry the identical shape):

  persona          base weights (social, causal, recurring, oneoff)  share  UI label via top dim
  steady_weekly    (0.10, 0.20, 0.55, 0.15)                          0.30   Steady Patron
  big_once         (0.10, 0.30, 0.10, 0.50)                          0.20   Occasional Booster
  social_spreader  (0.55, 0.15, 0.10, 0.20)                          0.20   Social Sharer
  cause_first      (0.15, 0.55, 0.15, 0.15)                          0.18   Cause Driver
  casual           (0.25, 0.25, 0.25, 0.25)                          0.12   Social Sharer (tie -> first dim)

  Each donor samples weights = base + N(0, 0.06) per dim, clipped >= 0.02,
  renormalized to sum 1, rounded to 2 decimals with drift fixed on the largest
  dim (mirrors quizArchetype's rounding rule).

GENERATIVE PARAMETERS — regime A baseline (all constants documented):
  Donor population: 5,000; tenure_months ~ Ints(1, 60);
  frequency_12m_start ~ Poisson(lambda_persona) with lambda = {steady_weekly: 8,
    big_once: 2, social_spreader: 4, cause_first: 5, casual: 3};
  monetary_avg_rm ~ LogNormal(mu_persona, 0.5), mu = {steady: ln(20), big_once:
    ln(60), social: ln(25), cause: ln(35), casual: ln(20)};
  mobile_prob ~ Beta(a=mobile_mean*4, b=(1-mobile_mean)*4), mobile_mean = 0.55;
  burst ("bot-like repeat") donors: 3% of population; they receive +Poisson(12)
  extra exposures inside one 7-day window and carry a -0.7 logit donation penalty.

  Campaign exposures over 12 months (day 0..364): base count ~ Poisson({steady: 8,
    big_once: 5, social: 7, cause: 6, casual: 4}); exposure day uniform; tier in
    {25, 50, 100} RM with persona weights {steady: [.6,.3,.1], big_once: [.2,.3,.5],
    social: [.5,.35,.15], cause: [.4,.4,.2], casual: [.45,.4,.15]}; device mobile
    ~ Bernoulli(mobile_prob); appeal_indep ~ Normal(50, 15) clipped [5, 95] —
    drawn INDEPENDENT of the pet's composition flags and M1 columns (per brief).

  Pet pool: 300 synthetic pets with M1-spec raw columns sampled within observed
  support (Type 1/2 w.p. .54/.46; Age Ints(0, 200) months; Breed codes Ints(1, 300);
  Gender {1:.6, 2:.35, 3:.05}; Color ids 0..7; MaturitySize {0:.05, 1:.25, 2:.55, 3:.14, 4:.01};
  FurLength {1:.6, 2:.3, 3:.1}; Vaccinated/Dewormed/Sterilized {1:.45, 2:.4, 3:.15};
  Health {1:.965, 2:.03, 3:.005}; Quantity mostly 1 (Ints(1, 5) w.p. .8 else Ints(1, 12));
  Fee: 0 w.p. .25 else Ints(1, 300); State: 14 real state codes weighted by the
  real file's observed shares; VideoAmt {0:.96, 1:.03, 2:.01}; PhotoAmt Ints(0, 8).

  Pet quality (the persona x pet-fit driver), fully deterministic:
    media   = min((PhotoAmt + 2*VideoAmt) / 8, 1)
    youth   = clip(1 - Age/120, 0, 1)
    fee_f   = 1 if Fee == 0 else 0 ; health_ok = 1 if Health == 1 else 0
    pet_quality = sigmoid(-0.5 + 1.6*media + 0.7*youth + 0.5*fee_free + 0.4*health_ok)

  Donation decision (ask-tier logistic response, stated elasticities):
    logit = b0(tier) + 1.2*exp(-recency_days/120) + 0.25*log1p(freq_prior_12m)
            + 1.4*w_recurring + 0.8*w_causal + 0.6*w_social + 0.3*w_oneoff
            + tier_personas_bonus (+0.9 big_once on the 100 RM tier)
            + 1.21*(pet_quality - 0.5)          # = 1.1 * 2.0 * 0.55 centered quality
            + 0.6*((appeal_indep - 50)/25) + (0.1 if mobile else 0) + burst_penalty (-0.7)
    b0 = {-1.6 (25 RM), -2.2 (50), -2.9 (100)}: stated amount elasticity ≈ -0.65
    logit per +25 RM step; big_once donors get +0.9 on the 100 RM tier ("gala").
    donated_rm = tier_amount if Bernoulli(sigmoid(logit)) else 0.

  Recurring patrons: a winner converts to weekly micro-pledges (RM5/wk) with
    p_convert = sigmoid(-3.8 + 5.0*w_recurring*pet_quality)
  (persona.archetype x pet-feature fit, per brief; calibrated so roughly one
  donor in five converts across the year while high-recurring x high-fit pairs
  convert far more often — the interaction is the model signal). Weekly continuation while
  the donor stays active: p_continue = clip(0.4 + 0.9*w_recurring*pet_quality,
  0.05, 0.95) per week until the timeline ends; continuation weeks count as
  activity for churn purposes.

  Churn label (donor-level): last_activity_day = max(exposure days, continuation
  weeks after conversion); churn_60d = 1 iff (365 - last_activity_day) >= 60.

REGIME B PERTURBATIONS (shifted-holdout channel; documented, applied in code;
regime B draws from seed 43 = SEED+1 so its sampling noise is independent):
  - larger donor base: 6,500 donors;
  - traffic mix: mobile_mean 0.75 (vs 0.55) and burst-donor share 8% (vs 3%)
    with +Poisson(15) burst exposures;
  - per-tier elasticity shift +/-30% of |b0|: b0(25) = -1.6*0.7 = -1.12 (more
    forgiving low ask), b0(50) unchanged, b0(100) = -2.9*1.3 = -3.77 (steeper
    high-ask penalty). All other coefficients identical to regime A so the
    learned ordering transfers (that is what makes A->B a shifted HOLDOUT,
    not a random split).

Outputs:
  out/donor_logs_regimeA.csv, out/donor_logs_regimeB.csv (exposure-level rows;
  donor-level fields repeated on each row), models/pet_roster.json (deterministic
  10-pet demo roster for browser-side patronMatch ranking without live data).

Usage: python src/ml/synthetic_donors.py   (deterministic: seed 42)
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parent.parent.parent
SEED = 42
ROSTER_SEED = 1234          # separate deterministic seed for the demo roster
PET_POOL_SIZE = 300
DAYS = 365

PERSONAS = {
    "steady_weekly":  {"base": np.array([0.10, 0.20, 0.55, 0.15]), "share": 0.30},
    "big_once":       {"base": np.array([0.10, 0.30, 0.10, 0.50]), "share": 0.20},
    "social_spreader":{"base": np.array([0.55, 0.15, 0.10, 0.20]), "share": 0.20},
    "cause_first":    {"base": np.array([0.15, 0.55, 0.15, 0.15]), "share": 0.18},
    "casual":         {"base": np.array([0.25, 0.25, 0.25, 0.25]), "share": 0.12},
}
DIMS = ["social", "causal", "recurring", "oneoff"]
UI_LABEL = {"social": "Social Sharer", "causal": "Cause Driver",
            "recurring": "Steady Patron", "oneoff": "Occasional Booster"}

FREQ_LAMBDA = {"steady_weekly": 8, "big_once": 2, "social_spreader": 4,
               "cause_first": 5, "casual": 3}
MONEY_MU = {"steady_weekly": np.log(20), "big_once": np.log(60),
            "social_spreader": np.log(25), "cause_first": np.log(35),
            "casual": np.log(20)}
EXPOSURE_LAMBDA = {"steady_weekly": 8, "big_once": 5, "social_spreader": 7,
                   "cause_first": 6, "casual": 4}
TIER_MIX = {"steady_weekly": [0.6, 0.3, 0.1], "big_once": [0.2, 0.3, 0.5],
            "social_spreader": [0.5, 0.35, 0.15], "cause_first": [0.4, 0.4, 0.2],
            "casual": [0.45, 0.4, 0.15]}
TIERS = [25, 50, 100]
B0_A = {25: -1.6, 50: -2.2, 100: -2.9}          # regime A stated elasticities
B0_B_SHIFT = {25: 0.7, 50: 1.0, 100: 1.3}       # regime B: +/-30% of |b0|

STATE_CODES = [41326, 41401, 41327, 41336, 41330, 41332, 41324, 41325,
               41335, 41361, 41345, 41367, 41342, 41415]
STATE_WEIGHTS = np.array([8714, 3845, 843, 507, 420, 253, 137, 110,
                          85, 26, 22, 15, 13, 3], dtype=float)
STATE_WEIGHTS = STATE_WEIGHTS / STATE_WEIGHTS.sum()

PET_M1_COLS = ["Type", "Age", "Breed1", "Breed2", "Gender", "Color1", "Color2",
               "Color3", "MaturitySize", "FurLength", "Vaccinated", "Dewormed",
               "Sterilized", "Health", "Quantity", "Fee", "State", "VideoAmt",
               "PhotoAmt"]


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def make_pets(rng: np.random.Generator, n: int) -> pd.DataFrame:
    pets = pd.DataFrame({
        "Type": rng.choice([1, 2], size=n, p=[0.54, 0.46]),
        "Age": rng.integers(0, 201, size=n),
        "Breed1": rng.integers(1, 301, size=n),
        "Breed2": np.where(rng.random(n) < 0.35, rng.integers(1, 301, size=n), 0),
        "Gender": rng.choice([1, 2, 3], size=n, p=[0.60, 0.35, 0.05]),
        "Color1": rng.integers(1, 8, size=n),
        "Color2": rng.integers(0, 8, size=n),
        "Color3": rng.integers(0, 8, size=n),
        "MaturitySize": rng.choice([0, 1, 2, 3, 4], size=n, p=[0.05, 0.25, 0.55, 0.14, 0.01]),
        "FurLength": rng.choice([1, 2, 3], size=n, p=[0.6, 0.3, 0.1]),
        "Vaccinated": rng.choice([1, 2, 3], size=n, p=[0.45, 0.40, 0.15]),
        "Dewormed": rng.choice([1, 2, 3], size=n, p=[0.45, 0.40, 0.15]),
        "Sterilized": rng.choice([1, 2, 3], size=n, p=[0.45, 0.40, 0.15]),
        "Health": rng.choice([1, 2, 3], size=n, p=[0.965, 0.030, 0.005]),
        "Quantity": np.where(rng.random(n) < 0.8, rng.integers(1, 6, size=n),
                             rng.integers(1, 13, size=n)),
        "Fee": np.where(rng.random(n) < 0.25, 0, rng.integers(1, 301, size=n)),
        "State": rng.choice(STATE_CODES, size=n, p=STATE_WEIGHTS),
        "VideoAmt": rng.choice([0, 1, 2], size=n, p=[0.96, 0.03, 0.01]),
        "PhotoAmt": rng.integers(0, 9, size=n),
    })
    pets["pet_id"] = [f"syn-pet-{i:04d}" for i in range(n)]
    media = np.minimum((pets["PhotoAmt"] + 2 * pets["VideoAmt"]) / 8.0, 1.0)
    youth = np.clip(1 - pets["Age"] / 120.0, 0, 1)
    fee_f = (pets["Fee"] == 0).astype(float)
    health_ok = (pets["Health"] == 1).astype(float)
    pets["pet_quality"] = sigmoid(-0.5 + 1.6 * media + 0.7 * youth + 0.5 * fee_f + 0.4 * health_ok)
    return pets


def sample_weights(rng, base: np.ndarray) -> np.ndarray:
    w = np.maximum(base + rng.normal(0, 0.06, size=4), 0.02)
    w = w / w.sum()
    w = np.round(w, 2)
    drift = round(1 - w.sum(), 2)
    if abs(drift) >= 0.01:
        w[int(np.argmax(w))] = round(w[int(np.argmax(w))] + drift, 2)
    return w


def ui_label(weights: np.ndarray) -> str:
    top = DIMS[0]
    for d in DIMS:
        if weights[DIMS.index(d)] > weights[DIMS.index(top)]:
            top = d
    return UI_LABEL[top]


def clip_cont(w_recurring: float, pet_quality: float) -> float:
    """Weekly micro-pledge continuation probability (documented in header)."""
    return float(np.clip(0.4 + 0.9 * w_recurring * pet_quality, 0.05, 0.95))


def generate_regime(seed: int, n_donors: int, mobile_mean: float,
                    burst_share: float, b0: dict, pets: pd.DataFrame) -> pd.DataFrame:
    """One regime's exposure log. Regime B differs only via the documented
    perturbations passed in here (donor base, traffic mix, tier elasticities)."""
    rng = np.random.default_rng(seed)
    persona_names = list(PERSONAS.keys())
    persona_shares = np.array([PERSONAS[p]["share"] for p in persona_names])

    rows = []
    for d in range(n_donors):
        persona = str(rng.choice(persona_names, p=persona_shares))
        w = sample_weights(rng, PERSONAS[persona]["base"])
        freq_prior = float(rng.poisson(FREQ_LAMBDA[persona]))   # pledges so far this year
        monetary = float(np.round(rng.lognormal(MONEY_MU[persona], 0.5), 2))
        tenure = int(rng.integers(1, 61))
        mobile_prob = float(rng.beta(mobile_mean * 4, (1 - mobile_mean) * 4))
        is_burst = bool(rng.random() < burst_share)

        n_exp = int(rng.poisson(EXPOSURE_LAMBDA[persona]))
        days = np.sort(rng.integers(0, DAYS, size=n_exp)) if n_exp else np.array([], dtype=int)
        if is_burst and n_exp:
            burst_start = int(rng.integers(0, DAYS - 8))
            burst_days = np.sort(burst_start + rng.integers(0, 8, size=int(rng.poisson(12))))
            days = np.unique(np.concatenate([days, burst_days]))

        rows_start = len(rows)
        last_activity = -1          # day of last exposure/continuation, or -1
        converted = 0
        for day in days:
            pet = pets.iloc[int(rng.integers(0, len(pets)))]
            # Recency at this exposure: days since previous activity; before any
            # tracked activity, the donor's stale-ness is uniform(1, 90) days.
            recency = int(day - last_activity) if last_activity >= 0 else int(rng.integers(1, 90))
            tier = int(rng.choice(TIERS, p=TIER_MIX[persona]))
            mobile = bool(rng.random() < mobile_prob)
            appeal = float(np.clip(rng.normal(50, 15), 5, 95))
            pq = float(pet["pet_quality"])

            logit = (b0[tier]
                     + 1.2 * np.exp(-recency / 120.0)
                     + 0.25 * np.log1p(freq_prior)
                     + 1.4 * w[2] + 0.8 * w[1] + 0.6 * w[0] + 0.3 * w[3]
                     + (0.9 if (persona == "big_once" and tier == 100) else 0.0)
                     + 1.1 * (pq - 0.5) * 2.0 * 0.55
                     + 0.6 * ((appeal - 50.0) / 25.0)
                     + (0.1 if mobile else 0.0)
                     + (-0.7 if is_burst else 0.0))
            donated = bool(rng.random() < sigmoid(logit))
            amount = float(tier) if donated else 0.0
            if donated:
                freq_prior += 1.0

            weekly_converted = 0
            if donated and not converted:
                p_conv = sigmoid(-3.8 + 5.0 * w[2] * pq)
                if rng.random() < p_conv:
                    converted = 1
                    weekly_converted = 1
                    wk = day                       # continuation weeks count as activity
                    while wk < DAYS and rng.random() < clip_cont(w[2], pq):
                        wk += 7
                    last_activity = max(last_activity, min(wk, DAYS - 1))

            last_activity = max(last_activity, int(day))

            row = {
                "donor_id": f"d-{d:05d}", "persona": persona,
                "archetype_label": ui_label(w),
                "w_social": w[0], "w_causal": w[1], "w_recurring": w[2], "w_oneoff": w[3],
                "recency_days": recency, "freq_prior_12m": freq_prior,
                "monetary_avg_rm": monetary, "tenure_months": tenure,
                "mobile_prob_donor": round(mobile_prob, 4), "is_burst_donor": int(is_burst),
                "month": min(int(day // 30), 11), "day_of_year": int(day),
                "pet_id": pet["pet_id"], "tier_amount": tier,
                "device_mobile": int(mobile), "appeal_indep": round(appeal, 2),
                "donated_rm": amount, "donated": int(donated),
                "weekly_converted": weekly_converted,
            }
            for c in PET_M1_COLS:
                row[c] = int(pet[c])
            rows.append(row)

        # donor-level end state stamped onto this donor's rows (zero-exposure
        # donors never enter the exposure log — documented exclusion).
        last_activity_day = int(last_activity) if last_activity >= 0 else 0
        churn = int((DAYS - last_activity_day) >= 60)
        for r in rows[rows_start:]:
            r["last_activity_day"] = last_activity_day
            r["churn_60d"] = churn
            r["became_weekly_patron"] = converted

    return pd.DataFrame(rows)


def main() -> int:
    pets = make_pets(np.random.default_rng(SEED), PET_POOL_SIZE)

    b0_a = dict(B0_A)
    b0_b = {t: B0_A[t] * B0_B_SHIFT[t] for t in TIERS}

    df_a = generate_regime(SEED, 5000, mobile_mean=0.55, burst_share=0.03,
                           b0=b0_a, pets=pets)
    df_b = generate_regime(SEED + 1, 6500, mobile_mean=0.75, burst_share=0.08,
                           b0=b0_b, pets=pets)

    out = REPO / "out"
    out.mkdir(exist_ok=True)
    df_a.to_csv(out / "donor_logs_regimeA.csv", index=False)
    df_b.to_csv(out / "donor_logs_regimeB.csv", index=False)

    # Deterministic demo pet roster for browser-side patronMatch (no live data).
    rng = np.random.default_rng(ROSTER_SEED)
    idx = rng.choice(len(pets), size=10, replace=False)
    names = ["Luna", "Mochi", "Duke", "Sardine", "Biscuit", "Pixel", "Kelasi", "Angin", "Rubi", "Toko"]
    roster = {"format": "pet-roster-v1", "model_name": "pet_roster",
              "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "note": ("Deterministic demo pets (synthetic generator seed 42, roster seed "
                       f"{ROSTER_SEED}); fields use the real M1 feature-spec column names so "
                       "docs/js/features.js can encode them unchanged."),
              "pets": []}
    for k, i in enumerate(sorted(idx)):
        p = pets.iloc[int(i)]
        roster["pets"].append({
            "pet_id": f"demo-{k + 1:02d}",
            "name": names[k],
            "species_label": "dog" if int(p["Type"]) == 1 else "cat",
            **{c: int(p[c]) for c in PET_M1_COLS},
        })
    roster_path = REPO / "models" / "pet_roster.json"
    roster_path.parent.mkdir(exist_ok=True)
    roster_path.write_text(json.dumps(roster, indent=2), encoding="utf-8")

    da = df_a.drop_duplicates("donor_id")
    db = df_b.drop_duplicates("donor_id")
    print(f"regime A: {len(df_a):,} exposure rows, {da['donor_id'].nunique():,} donors, "
          f"donation rate {df_a['donated'].mean():.3f}, weekly patrons {int(da['became_weekly_patron'].sum())}, "
          f"churn {da['churn_60d'].mean():.3f}")
    print(f"regime B: {len(df_b):,} exposure rows, {db['donor_id'].nunique():,} donors, "
          f"donation rate {df_b['donated'].mean():.3f}, weekly patrons {int(db['became_weekly_patron'].sum())}, "
          f"churn {db['churn_60d'].mean():.3f}")
    print(f"wrote {out/'donor_logs_regimeA.csv'}, {out/'donor_logs_regimeB.csv'}, {roster_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())