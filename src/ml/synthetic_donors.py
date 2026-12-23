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
  donor-level fields repeated on each row), models/pet_roster.json — ROSTER v2:
    * the 10 deterministic pool pets (unchanged seed/features as v1) with display blocks;
    * the four SITE FIXTURE pets (luna/mochi/pepper/nibbles) so Patron Match results
      deep-link: feature columns built through the real encoder from their fixture
      attributes via src/ml/label_maps.friendly_to_dataset_columns (omitted fields
      median-impute at encode time, exactly like the JS path);
    * two documented DEMO-ARCHETYPE pets staged for triage branch reachability
      (showcase-calm / neglected-lowlight): flag states taken from the appeal rules'
      exact argmax/argmin reachable configurations and M1 feature fields chosen by a
      deterministic first-fit candidate scan against models/triage_policy.json cuts.
      This is staging inside the reachable space — thresholds are never special-cased.
  Each entry: pet_id + display{name, species, age_years, colors[], gender, description,
  photo:"img/pet_placeholder.svg"} + untouched M1 feature columns (+ staged flag fields
  on archetype pets only).

Usage: python src/ml/synthetic_donors.py   (deterministic: seed 42)
Requires models/triage_policy.json (run src/ml/triage_policy.py first) for the
archetype staging guarantees; without it, archetypes are emitted unguaranteed with a warning.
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


# --- Roster v2 --------------------------------------------------------------
# Site fixture pets copied VERBATIM from docs/js/data.js FIXTURE_PETS (build-time
# copy 2026-12-22; check_site.mjs asserts these exact vectors, so they are frozen).
# If the web workstream changes a fixture, update this copy and rebuild.
FIXTURE_PROFILES = [
    {"id": "luna", "name": "Luna", "species": "cat", "age_years": 6,
     "breed": "Domestic Shorthair", "colors": ["brown", "white"], "gender": "female",
     "description": "Luna is a calm 6-year-old Domestic Shorthair..."},
    {"id": "mochi", "name": "Mochi", "species": "dog", "age_years": 1,
     "breed": "Beagle Mix", "colors": ["brown", "white", "black"], "gender": "male",
     "description": ("Mochi is a playful 1-year-old Beagle mix who lights up every room. He loves "
                     "squeaky toys, short naps, and meeting new people at the adoption fence. His "
                     "foster family says he walks beautifully on leash and gets along with other dogs.")},
    {"id": "pepper", "name": "Pepper", "species": "cat", "age_years": 11,
     "breed": "Tabby", "colors": ["gray"], "gender": "female",
     "description": ("Pepper is a gentle 11-year-old Tabby looking for a quiet home. She enjoys "
                     "window perches, brushed coats, and purring on laps. Senior-friendly adopters "
                     "preferred; her adoption fee helps cover her yearly bloodwork.")},
    {"id": "nibbles", "name": "Nibbles", "species": "other", "age_years": 2,
     "breed": "Holland Lop Rabbit", "colors": ["white", "gray"], "gender": "male",
     "description": "Nibbles is a curious 2-year-old Holland Lop rabbit."},
]

SPECIES_NAME = {1: "dog", 2: "cat"}
GENDER_NAME = {1: "male", 2: "female", 3: "mixed"}


def _load_maps() -> dict:
    return json.loads((REPO / "models" / "label_maps.json").read_text(encoding="utf-8"))


def _display_from_features(feats: dict, name: str, description: str, maps: dict) -> dict:
    colors_rev = {int(v): k for k, v in maps["color_name_to_code"].items()}
    colors = [colors_rev.get(int(feats.get(f"Color{i}", 0))) for i in (1, 2, 3)]
    return {
        "name": name,
        "species": SPECIES_NAME.get(int(feats.get("Type", 0)), "other"),
        "age_years": round(float(feats.get("Age", 0)) / 12.0, 1),
        "colors": [c for c in colors if c],
        "gender": GENDER_NAME.get(int(feats.get("Gender", 0)), "unknown"),
        "description": description,
        "photo": "img/pet_placeholder.svg",
    }


def build_roster_v2(pool: pd.DataFrame) -> dict:
    """Deterministic roster v2: fixtures + staged archetypes + pool pets."""
    from label_maps import friendly_to_dataset_columns
    maps = _load_maps()

    policy_path = REPO / "models" / "triage_policy.json"
    rules_path = REPO / "models" / "m2_appeal_rules.json"
    policy = json.loads(policy_path.read_text()) if policy_path.exists() else None
    rules = json.loads(rules_path.read_text()) if rules_path.exists() else None

    def appeal_score(flags: dict) -> float:
        s = rules["intercept"] + sum(rules["weights"][f] * v for f, v in flags.items())
        return max(0.0, min(100.0, s))

    # Exhaustive reachable flag space (4096 configs), deterministic iteration order.
    argmax_flags = argmin_flags = None
    if rules:
        import itertools
        flag_names = list(rules["flags"])
        best, worst = None, None
        for combo in itertools.product([0, 1], repeat=len(flag_names)):
            st = dict(zip(flag_names, combo))
            s = appeal_score(st)
            if best is None or s > best[0]:
                best = (s, st)
            if worst is None or s < worst[0]:
                worst = (s, st)
        argmax_flags, argmin_flags = best[1], worst[1]

    entries: list[dict] = []

    # --- site fixture pets (deep-link targets for Patron Match) ---
    for fx in FIXTURE_PROFILES:
        feats = friendly_to_dataset_columns(fx, maps)
        desc = fx["description"]
        t_key = str(feats.get("Type", 1))
        breed_norm = " ".join(str(fx.get("breed", "")).lower().split())
        exact_hit = breed_norm in maps["breed_name_to_code"]["by_type"].get(t_key, {})
        if not exact_hit:
            desc += (" NOTE: breed not present in the dataset's BreedLabels; the declared "
                     "unknown-breed fallback code was used (see label_maps.json).")
        if fx.get("species") == "other":
            desc += (" NOTE: species 'other' is out-of-distribution for the shipped models; the "
                     "declared Type fallback fired — see other_species_policy in label_maps.json.")
        entries.append({
            "pet_id": fx["id"],
            "display": {"name": fx["name"], "species": fx["species"],
                        "age_years": fx["age_years"], "colors": list(fx["colors"]),
                        "gender": fx["gender"], "description": desc,
                        "photo": "img/pet_placeholder.svg"},
            **feats,
        })

    # --- staged demo archetypes (triage branch reachability) ---
    # Staging strategy (documented): instead of inventing field combinations and hoping the
    # model likes them, archetype M1 feature vectors are deterministically SELECTED from the
    # real parity-excluded cohort rows by documented rank rules (only coded values copied —
    # text/identifier fields never are), while appeal flag states take the rules arm's exact
    # argmax/argmin reachable configurations. Thresholds are never bent: selection happens
    # inside real data support and guarantee_met is verified against the policy cuts below.
    if policy and rules and argmax_flags is not None and argmin_flags is not None:
        import os as _os
        from triage_policy import cohort_predictions

        pol = policy["policy"]
        calm_cut, vis_cut = pol["calm_u_max"], pol["visibility_a_min"]
        photo_cut, fund_cut = pol["photo_help_a_below"], pol["fundraise_u_min"]

        data_dir = Path(_os.environ.get("NB_DATA_ROOT", str(REPO / "data" / "raw")))
        m1_model = REPO / "models" / "m1_urgency.lgb.txt"
        if not m1_model.exists():
            # pre-export kernel context: the M1 stage's byte-identical booster text
            m1_model = REPO / "out" / "m1_model.txt"
        cohort, u_cohort = cohort_predictions(
            data_dir, m1_model, REPO / "out" / "m1_feature_spec.json")

        def add_archetype(pet_id, display_name, feats, flags, desc, u_val, a_val,
                          need_u_below, appeal_floor, provenance):
            entry = {"pet_id": pet_id,
                     "display": _display_from_features(feats, display_name, desc, maps),
                    **feats}
            entry.update(flags)  # staged photo-flag fields under the 12 canonical names (model path)
            # App-facing mirror of the EXACT staged configuration (additive; same source dict,
            # so the two locations can never drift at build time). docs/js reads flags from the
            # TOP-LEVEL fields via scoreAppealWithBand/triage; display.flags is a UI convenience.
            entry["display"]["flags"] = dict(flags)
            ok = (u_val < need_u_below) and (a_val >= appeal_floor if appeal_floor is not None else True)
            entry["staging_check"] = {"urgency": round(float(u_val), 4), "appeal": round(a_val, 3),
                                      "guarantee_met": bool(ok), **provenance}
            entries.append(entry)

        def pick_real_row(mask: np.ndarray, take_highest: bool, rule: str):
            idxs = np.where(mask)[0]
            if len(idxs) == 0:
                return None
            order = idxs[np.argsort(u_cohort[idxs], kind="stable")]
            chosen = int(order[-1] if take_highest else order[0])
            row = cohort.iloc[chosen]
            feats = {c: int(row[c]) for c in PET_M1_COLS}
            provenance = {"selection_rule": rule, "n_eligible": int(len(idxs)),
                          "cohort_percentile_of_pick": round(float((u_cohort < u_cohort[chosen]).mean()), 4)}
            return feats, float(u_cohort[chosen]), provenance

        if appeal_score(argmax_flags) >= vis_cut:
            showcase = (pick_real_row(
                (cohort["Health"] == 1) & (cohort["Age"] <= 24) & (cohort["Quantity"] == 1)
                & (cohort["PhotoAmt"] >= 2), False,
                "lowest shipped-M1 urgency among real cohort rows Health==1 & Age<=24mo & Quantity==1 & PhotoAmt>=2 (deterministic stable sort)")
                or pick_real_row(
                    (cohort["Health"] == 1) & (cohort["Age"] <= 24), False,
                    "ladder step 2: relax PhotoAmt/Quantity — lowest urgency among Health==1 & Age<=24mo")
                or pick_real_row(
                    (cohort["Health"] == 1) & (cohort["Age"] <= 60), False,
                    "ladder step 3: relax age to <=60mo — lowest urgency among Health==1"))
            if showcase:
                feats_s, u_s, prov_s = showcase
                add_archetype("demo-showcase-calm", "Pixel (showcase archetype)", feats_s, argmax_flags,
                              "Synthetic demo archetype staged for the visibility-only triage branch: a young, "
                              "healthy listing whose CODED feature vector was selected by a documented rank rule "
                              "over real cohort rows (lowest shipped-M1 urgency among eligible profiles), with the "
                              "best reachable photo flag profile. Not a record of a real individual animal.",
                              u_s, appeal_score(argmax_flags), calm_cut, vis_cut, prov_s)
        else:
            print("WARNING: argmax appeal misses visibility cut; showcase archetype skipped")

        if appeal_score(argmin_flags) < photo_cut:
            neglected = pick_real_row(
                (cohort["Health"] == 1) & (cohort["Age"] >= 24) & (u_cohort < fund_cut), True,
                "highest urgency below the fundraise cut among real cohort rows Health==1 & Age>=24mo "
                "(borderline adult listing; deterministic stable sort)")
            if neglected:
                feats_n, u_n, prov_n = neglected
                add_archetype("demo-neglected-lowlight", "Kuro (neglected archetype)", feats_n, argmin_flags,
                              "Synthetic demo archetype staged for the photo-help triage branch: an adult, otherwise "
                              "healthy listing with borderline urgency below the fundraise cut and the worst reachable "
                              "photo flag profile. Coded feature vector selected by documented rank rule over real "
                              "cohort rows; not a record of a real individual animal.",
                              u_n, appeal_score(argmin_flags), fund_cut, None, prov_n)
            else:
                print("WARNING: no healthy adult row below the fundraise cut; neglected archetype skipped")
    else:
        print("WARNING: triage_policy.json or m2_appeal_rules.json missing — archetypes NOT emitted")

    # --- deterministic pool pets (same seed/features as v1) + display blocks ---
    rng = np.random.default_rng(ROSTER_SEED)
    idx = rng.choice(len(pool), size=10, replace=False)
    names = ["Duke", "Sardine", "Biscuit", "Caramel", "Kelasi", "Angin", "Rubi", "Toko", "Bombom", "Mochi II"]
    for k, i in enumerate(sorted(idx)):
        p = pool.iloc[int(i)]
        feats = {c: int(p[c]) for c in PET_M1_COLS}
        species = SPECIES_NAME.get(int(p["Type"]), "other")
        desc = (f"Synthetic demo pet from the seeded generator (pet pool seed 42, roster pick seed "
                f"{ROSTER_SEED}): a {int(p['Age'])}-month-old {species} listing; not a real animal record.")
        entries.append({"pet_id": f"demo-{k + 1:02d}",
                        "display": _display_from_features(feats, names[k], desc, maps),
                        **feats})

    return {
        "format": "pet-roster-v2",
        "model_name": "pet_roster",
        "note": ("Roster v2: site fixture pets (deep-link targets for Patron Match; feature columns "
                 "built through src/ml/label_maps.friendly_to_dataset_columns from FIXTURE_PROFILES, "
                 "a verbatim build-time copy of docs/js/data.js FIXTURE_PETS) + two staged triage-"
                 "branch archetypes (flag states = the rules' exact argmax/argmin reachable configs; "
                 "M1 fields chosen by deterministic first-fit scan against models/triage_policy.json "
                 "cuts — staging lives inside the reachable space, thresholds are never bent) + the 10 "
                 "deterministic pool pets (same seed/picks as v1). display{} blocks are UI metadata; "
                 "feature columns are model input and must not be repurposed. photo is a placeholder "
                 "the web layer maps/replaces. ARCHETYPE FLAG STAGING LIVES IN TWO SYNCED LOCATIONS: "
                 "top-level 12-flag fields (what docs/js inference_api reads for triage/appeal scoring) "
                 "and display.flags (additive UI mirror, same build-time source dict)."),
        "pets": entries,
    }

def main() -> int:
    pets = make_pets(np.random.default_rng(SEED), PET_POOL_SIZE)

    df_a = generate_regime(SEED, 5000, mobile_mean=0.55, burst_share=0.03,
                           b0=dict(B0_A), pets=pets)
    df_b = generate_regime(SEED + 1, 6500, mobile_mean=0.75, burst_share=0.08,
                           b0={t: B0_A[t] * B0_B_SHIFT[t] for t in TIERS}, pets=pets)

    out = REPO / "out"
    out.mkdir(parents=True, exist_ok=True)
    df_a.to_csv(out / "donor_logs_regimeA.csv", index=False)
    df_b.to_csv(out / "donor_logs_regimeB.csv", index=False)

    roster = build_roster_v2(pets)
    roster_path = REPO / "models" / "pet_roster.json"
    roster_path.parent.mkdir(parents=True, exist_ok=True)
    roster_path.write_text(json.dumps(roster, indent=2), encoding="utf-8")
    if (REPO / "models" / "manifest.json").exists():
        from register_artifact import register
        ent = register(REPO / "models" / "manifest.json", roster_path, roster["format"],
                       model_name="pet_roster", note=roster["note"])
        print(f"manifest: pet_roster entry refreshed ({ent['sha256'][:16]}…)")

    da = df_a.drop_duplicates("donor_id")
    db = df_b.drop_duplicates("donor_id")
    print(f"regime A: {len(df_a):,} exposure rows, {da['donor_id'].nunique():,} donors, "
          f"donation rate {df_a['donated'].mean():.3f}, weekly patrons {int(da['became_weekly_patron'].sum())}, "
          f"churn {da['churn_60d'].mean():.3f}")
    print(f"regime B: {len(df_b):,} exposure rows, {db['donor_id'].nunique():,} donors, "
          f"donation rate {df_b['donated'].mean():.3f}, weekly patrons {int(db['became_weekly_patron'].sum())}, "
          f"churn {db['churn_60d'].mean():.3f}")
    print(f"roster v2: {len(roster['pets'])} pets "
          f"({sum(1 for e in roster['pets'] if 'staging_check' in e)} staged archetypes)")
    for e in roster["pets"]:
        if "staging_check" in e:
            sc = e["staging_check"]
            print(f"  archetype {e['pet_id']}: urgency={sc['urgency']} appeal={sc['appeal']} "
                  f"guarantee_met={sc['guarantee_met']}")
    print(f"wrote {out/'donor_logs_regimeA.csv'}, {out/'donor_logs_regimeB.csv'}, {roster_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
