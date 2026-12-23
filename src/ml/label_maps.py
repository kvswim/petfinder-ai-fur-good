#!/usr/bin/env python
"""Build models/label_maps.json — the conversion table for the app-layer mapper
(docs/js) that turns friendly form input into dataset-format raw profiles.

Everything here is derived from the shipped bundle's own label CSVs and the
verified data dictionary (out/schema_probe.md, quoting the official legacy
competition data page); no invented semantics. Deterministic: no timestamps in
the content, so reruns produce byte-identical files.

Also exposes friendly_to_dataset_columns() — the PYTHON mirror of the web
mapper contract — used by the roster builder (synthetic_donors.py) for the
site fixture pets.

Honest limitations carried into the artifact itself:
  * The dataset has ONLY dog/cat (Type 1/2). "other" species map to a declared
    fallback code with an out-of-distribution caveat requirement (see
    other_species_policy) — predictions for exotics are not meaningful.
  * Breed matching is exact-after-normalization only; unknown names (e.g. the
    fixture "Beagle Mix", "Domestic Shorthair") take the declared per-type
    fallback = modal Breed1 observed in train.csv. A curated alias table can be
    added later; guessing near-matches now would fabricate semantics.
  * Color slots absent from a profile must be explicitly 0 (dataset "none"
    code, not present in color_name_to_code); omitting them would median-
    impute a wrong nonzero value instead.

Usage: python src/ml/label_maps.py [--data-dir data/raw] [--out models/label_maps.json]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO / "src" / "ml"))

FORMAT = "label-maps-v1"

# Code meanings EXACTLY as the dataset codes them — verified data dictionary
# (official legacy-competition data page; recorded in out/schema_probe.md).
CODE_MEANINGS = {
    "Type": {"1": "Dog", "2": "Cat"},
    "Gender": {"1": "Male", "2": "Female", "3": "Mixed (profile represents a group)"},
    "MaturitySize": {"0": "Not Specified", "1": "Small", "2": "Medium", "3": "Large", "4": "Extra Large"},
    "FurLength": {"0": "Not Specified", "1": "Short", "2": "Medium", "3": "Long"},
    "Vaccinated": {"1": "Yes", "2": "No", "3": "Not Sure"},
    "Dewormed": {"1": "Yes", "2": "No", "3": "Not Sure"},
    "Sterilized": {"1": "Yes", "2": "No", "3": "Not Sure"},
    "Health": {"0": "Not Specified", "1": "Healthy", "2": "Minor Injury", "3": "Serious Injury"},
}


def build_maps(data_dir: Path) -> dict:
    root = data_dir / "petfinder-adoption-prediction"
    # Byte-identical variants verified (PetFinder-/plain/lowercase); use the
    # canonical PetFinder-* names and note the identity.
    bl = pd.read_csv(root / "PetFinder-BreedLabels.csv")
    cl = pd.read_csv(root / "PetFinder-ColorLabels.csv")
    sl = pd.read_csv(root / "PetFinder-StateLabels.csv")
    tr = pd.read_csv(root / "train" / "train.csv", usecols=["Type", "Breed1"])

    by_type: dict[str, dict[str, int]] = {}
    for t, grp in bl.groupby("Type"):
        # exact-match keys are lowercased, whitespace-collapsed breed names;
        # assert no intra-type duplicate names (would make the map ambiguous)
        names = grp.BreedName.str.lower().str.split().str.join(" ")
        assert names.duplicated().sum() == 0, f"duplicate BreedName within Type {t}"
        by_type[str(int(t))] = dict(zip(names, grp.BreedID.astype(int)))

    tr_full = pd.read_csv(root / "train" / "train.csv", usecols=["State"])
    modal_state = int(tr_full["State"].mode().iloc[0])

    modal_breed1 = {str(int(t)): int(m) for t, m in tr.groupby("Type")["Breed1"].agg(lambda s: s.mode().iloc[0]).items()}

    maps = {
        "format": FORMAT,
        "model_name": "label_maps",
        "sources": {
            "breed_labels": "petfinder-adoption-prediction/PetFinder-BreedLabels.csv (byte-identical to BreedLabels.csv and breed_labels.csv — verified)",
            "color_labels": "petfinder-adoption-prediction/PetFinder-ColorLabels.csv",
            "state_labels": "petfinder-adoption-prediction/PetFinder-StateLabels.csv",
            "fallback_stats": "petfinder-adoption-prediction/train/train.csv (modal Breed1 per Type)",
            "code_meanings_source": "verified data dictionary — out/schema_probe.md (official legacy-competition data page)",
        },
        "field_to_source_column": {
            # The authoritative note block: keeps docs/js/features.js mirroring honest.
            # Feature values reaching the models are these dataset columns; encoding
            # (numeric passthrough + frozen median imputation) is defined by each
            # model's feature spec / JSON, NOT here.
            "species":        {"source_column": "Type", "map_ref": "type_map + other_species_policy"},
            "age_years":      {"source_column": "Age", "transform": "Age = round(age_years * 12) — dataset Age is MONTHS at listing, integer. If a profile already carries 'Age', pass it through."},
            "breed":          {"source_column": "Breed1", "map_ref": "breed_name_to_code (exact match after normalization; unknown -> declared per-type fallback)"},
            "breed_secondary":{"source_column": "Breed2", "map_ref": "breed_name_to_code; dataset 0 means 'no second breed' — OMIT the field when unknown (median-imputes to 0 for Breed2 in every shipped spec)"},
            "gender":         {"source_column": "Gender", "map_ref": "gender_name_to_code"},
            "colors":         {"source_column": "Color1, Color2, Color3 (list order)", "map_ref": "color_name_to_code", "note": "absent slots MUST be explicitly 0 ('none'); do not omit — omission would median-impute a wrong nonzero code"},
            "state":          {"source_column": "State", "map_ref": "state_name_to_code (or pass the numeric StateID through)"},
            "fee":            {"source_column": "Fee", "transform": "numeric passthrough; 0 = free"},
            "quantity":       {"source_column": "Quantity", "transform": "numeric passthrough; pets represented in the profile, default 1 when unknown (omit -> median-imputes to 1)"},
            "photo_amt":      {"source_column": "PhotoAmt", "transform": "numeric passthrough"},
            "video_amt":      {"source_column": "VideoAmt", "transform": "numeric passthrough"},
            "maturity_size":  {"source_column": "MaturitySize", "map_ref": "code_meanings.MaturitySize (pass dataset code)"},
            "fur_length":     {"source_column": "FurLength", "map_ref": "code_meanings.FurLength"},
            "vaccinated":     {"source_column": "Vaccinated", "map_ref": "code_meanings.Vaccinated"},
            "dewormed":       {"source_column": "Dewormed", "map_ref": "code_meanings.Dewormed"},
            "sterilized":     {"source_column": "Sterilized", "map_ref": "code_meanings.Sterilized"},
            "health":         {"source_column": "Health", "map_ref": "code_meanings.Health"},
        },
        "type_map": {"Dog": 1, "Cat": 2},
        "other_species_policy": {
            "fallback_type_code": 1,
            "limitation": ("The dataset contains ONLY dogs (Type 1) and cats (Type 2). "
                           "'Other' species are OUT OF DISTRIBUTION for every shipped model; the "
                           "declared fallback keeps the pipeline mechanical rather than silently "
                           "dropping the pet. UI MUST show an out-of-distribution caveat whenever "
                           "the fallback fires, and no score for such a profile may be presented "
                           "as a breed-informed prediction."),
        },
        "breed_name_to_code": {
            "normalization": "lowercase, whitespace-collapsed exact match against BreedName; NO fuzzy/partial matching (deliberate: near-matches would fabricate semantics)",
            "by_type": by_type,
            "unknown_fallback_by_type": modal_breed1,
            "unknown_fallback_derivation": "modal Breed1 observed per Type in train/train.csv (declared policy, stable across reruns)",
        },
        "color_name_to_code": {str(r.ColorName).lower(): int(r.ColorID) for r in cl.itertuples()},
        "state_name_to_code": {str(r.StateName).lower(): int(r.StateID) for r in sl.itertuples()},
        "state_fallback": {"code": modal_state,
                           "derivation": "modal State observed in train/train.csv (declared policy for unmappable state names)"},
        "gender_name_to_code": {"male": 1, "female": 2, "mixed": 3},
        "code_meanings": CODE_MEANINGS,
        "missing_field_policy": ("Any friendly field the mapper cannot resolve is OMITTED from the "
                                 "raw profile; the encoding layer then applies each model's frozen "
                                 "median imputation (impute_values in the model JSON) identically in "
                                 "Python and JS. Sole exception: color slots use explicit 0 ('none')."),
        "notes": [
            "Feature columns reaching models are integer dataset codes; M1/M3 treat them as numeric features (no categorical maps in shipped models).",
            "Fee is numeric with 0 = free; Age is months-at-listing (integer).",
            "This file is consumed verbatim by the docs/js app-layer mapper; changing it changes how every form submission becomes a model input.",
        ],
    }
    return maps


def friendly_to_dataset_columns(profile: dict, maps: dict | None = None) -> dict:
    """Python mirror of the web app-layer mapper contract.

    Takes a friendly profile ({species, age_years, breed, colors[], gender, ...})
    and returns {dataset_column: value} for ONLY the fields the profile actually
    provides — everything else is omitted and median-imputed at encode time (see
    missing_field_policy). Color slots are explicit-0 filled per the notes.
    """
    if maps is None:
        maps = json.loads((REPO / "models" / "label_maps.json").read_text(encoding="utf-8"))

    def norm(s) -> str:
        return " ".join(str(s).lower().split())

    out: dict[str, int] = {}
    if profile.get("species") is not None or profile.get("Type") is not None:
        if "Type" in profile:
            out["Type"] = int(profile["Type"])
        else:
            sp = str(profile.get("species", "")).title()
            out["Type"] = int(maps["type_map"].get(sp, maps["other_species_policy"]["fallback_type_code"]))
    if "Age" in profile:
        out["Age"] = int(profile["Age"])
    elif profile.get("age_years") is not None:
        out["Age"] = int(round(float(profile["age_years"]) * 12))

    type_code = out.get("Type", maps["other_species_policy"]["fallback_type_code"])
    for src_key, dst_col in (("breed", "Breed1"), ("breed_secondary", "Breed2")):
        if profile.get(src_key):
            table = maps["breed_name_to_code"]["by_type"].get(str(type_code), {})
            code = table.get(norm(profile[src_key]))
            out[dst_col] = int(code) if code is not None else \
                int(maps["breed_name_to_code"]["unknown_fallback_by_type"][str(type_code)])

    if profile.get("gender") is not None:
        g = maps["gender_name_to_code"].get(norm(profile["gender"]))
        if g is not None:
            out["Gender"] = int(g)

    colors = profile.get("colors")
    if colors is not None:
        cmap = maps["color_name_to_code"]
        for i in range(3):
            name = norm(colors[i]) if i < len(colors) else None
            out[f"Color{i + 1}"] = int(cmap[name]) if (name and name in cmap) else 0

    if profile.get("state") is not None:
        st = profile["state"]
        if str(st).isdigit():
            out["State"] = int(st)
        else:
            out["State"] = int(maps["state_name_to_code"].get(
                norm(st), maps["state_fallback"]["code"]))

    for src_key, dst_col in (("fee", "Fee"), ("quantity", "Quantity"), ("photo_amt", "PhotoAmt"),
                             ("video_amt", "VideoAmt"), ("maturity_size", "MaturitySize"),
                             ("fur_length", "FurLength"), ("vaccinated", "Vaccinated"),
                             ("dewormed", "Dewormed"), ("sterilized", "Sterilized"),
                             ("health", "Health")):
        if profile.get(src_key) is not None:
            out[dst_col] = float(profile[src_key]) if dst_col == "PhotoAmt" else int(profile[src_key])
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", default=str(REPO / "data" / "raw"))
    ap.add_argument("--out", default=str(REPO / "models" / "label_maps.json"))
    ap.add_argument("--manifest", default=str(REPO / "models" / "manifest.json"))
    args = ap.parse_args()

    maps = build_maps(Path(args.data_dir))
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(maps, indent=2, sort_keys=False), encoding="utf-8")

    from register_artifact import register
    entry = register(Path(args.manifest), out_path, FORMAT, model_name="label_maps",
                     note=("App-layer mapper conversion table (friendly form input -> dataset-format "
                           "raw profiles). Derived from the bundle's own label CSVs + verified data "
                           "dictionary; deterministic content (no timestamps). See field_to_source_column "
                           "and notes for the authoritative mirroring contract."))
    print(f"wrote {out_path} ({out_path.stat().st_size:,} bytes)")
    print(f"breeds: dogs {len(maps['breed_name_to_code']['by_type']['1'])}, cats {len(maps['breed_name_to_code']['by_type']['2'])}; "
          f"colors {len(maps['color_name_to_code'])}; states {len(maps['state_name_to_code'])}")
    print(f"manifest entry: format={entry['format']} sha256={entry['sha256'][:16]}…")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())