#!/usr/bin/env python3
"""Build docs/js/real_listings.js from the curated starter-photo manifest + train.csv.

Extraction rules (also embedded as a comment in the generated module):
  1. Source of truth for ORDER and PHOTO FILES: docs/img/photos/manifest.json
     (12 curated entries, manifest order preserved verbatim).
  2. Every entry's source_pet_id MUST resolve to exactly one row of
     data/raw/petfinder-adoption-prediction/train/train.csv (PetID column).
     A missing PetID is a hard STOP (exit 2) — the curation notes claim 100%
     resolution and anything else means the inputs drifted apart.
  3. DISPLAY labels come from models/label_maps.json dictionaries ONLY
     (code->name inversions of type_map/code_meanings, breed_name_to_code.by_type,
     state_name_to_code, gender_name_to_code). Unknown codes degrade to null +
     a printed report; the declared artifact fallbacks are cited in the module
     header. Nothing is re-encoded: `raw` carries the exact integer-coded
     train.csv feature columns so the browser scorers consume them natively
     (roster-v2-style passthrough — no friendlyToRaw mapping at runtime).
  4. Honest fallbacks stay honest: missing Name/Description/Age become null in
     the module; the UI substitutes localized "Unnamed listing" /
     "No description provided" / "Age unknown" strings via i18n t() keys.
  5. Determinism: same inputs -> byte-identical module (manifest order, fixed
     key order, ensure_ascii JSON, no timestamps).

Run: .venv/Scripts/python.exe tools/build_real_listings.py   (from repo root)
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "docs" / "img" / "photos" / "manifest.json"
TRAIN_PATH = ROOT / "data" / "raw" / "petfinder-adoption-prediction" / "train" / "train.csv"
LABEL_MAPS_PATH = ROOT / "models" / "label_maps.json"
OUT_PATH = ROOT / "docs" / "js" / "real_listings.js"

# Exact integer-coded model input columns carried through for passthrough scoring.
# This is the m1/m3 feature surface present in train.csv (see models/manifest.json
# entry "n_features"); extra dataset columns (RescuerID, AdoptionSpeed, PetID) are
# NOT model inputs and are deliberately excluded.
RAW_COLUMNS = [
    "Type", "Age", "Breed1", "Breed2", "Gender",
    "Color1", "Color2", "Color3",
    "MaturitySize", "FurLength", "Vaccinated", "Dewormed", "Sterilized",
    "Health", "Quantity", "Fee", "State", "VideoAmt", "PhotoAmt",
]


def die(msg: str) -> "NoReturn":  # noqa: F821
    print(f"STOP: {msg}", file=sys.stderr)
    sys.exit(2)


def to_number(s: str):
    """train.csv numeric cell -> int when integral (dataset columns are integer-coded),
    else float. Deterministic: no float formatting surprises in JSON output."""
    s = (s or "").strip()
    if s == "":
        return None
    try:
        return int(s)
    except ValueError:
        pass
    try:
        f = float(s)
    except ValueError:
        return s  # keep verbatim; scorer layer treats non-numeric as missing-ish
    return int(f) if f.is_integer() else f


def main() -> int:
    for p in (MANIFEST_PATH, TRAIN_PATH, LABEL_MAPS_PATH):
        if not p.exists():
            die(f"required input missing: {p.relative_to(ROOT)}")

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    photos = manifest.get("photos") or []
    if len(photos) != 12:
        die(f"expected 12 curated photo entries, found {len(photos)}")
    credit_line = manifest.get("credit_line", "")

    label_maps = json.loads(LABEL_MAPS_PATH.read_text(encoding="utf-8"))

    # --- display dictionaries (inversions of label_maps; labels only, never re-encoding) ---
    type_meanings = label_maps["code_meanings"]["Type"]            # {"1": "Dog", "2": "Cat"}
    species_by_type = {str(k): str(v).lower() for k, v in type_meanings.items()}
    gender_by_code = {}
    for name, code in label_maps["gender_name_to_code"].items():
        gender_by_code[str(code)] = str(name)
    breed_rev: dict[str, dict[int, str]] = {"1": {}, "2": {}}
    for tkey, mapping in label_maps["breed_name_to_code"]["by_type"].items():
        for name, code in mapping.items():
            if int(code) in breed_rev[tkey]:
                die(f"breed label collision in type {tkey}: code {code} mapped twice")
            breed_rev[tkey][int(code)] = str(name)
    state_rev = {int(c): str(n) for n, c in label_maps["state_name_to_code"].items()}
    unknown_fallbacks = label_maps["breed_name_to_code"]["unknown_fallback_by_type"]

    # --- train.csv rows keyed by PetID ---
    rows_by_petid: dict[str, dict] = {}
    with TRAIN_PATH.open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            pid = (row.get("PetID") or "").strip()
            if pid:
                if pid in rows_by_petid:
                    die(f"duplicate PetID {pid} in train.csv — manifest resolution would be ambiguous")
                rows_by_petid[pid] = row

    listings = []
    reports = []  # honest OOD/fallback disclosures (printed, never silently swallowed)
    for entry in photos:
        pet_id = str(entry["source_pet_id"])
        photo_file = str(entry["file"])
        row = rows_by_petid.get(pet_id)
        if row is None:
            die(f"manifest source_pet_id {pet_id} ({photo_file}) does not resolve in train.csv")

        # species from Type (dataset has ONLY dog/cat; anything else is a STOP per brief)
        tcode = str(to_number(row["Type"]))
        species = species_by_type.get(tcode)
        if species not in ("dog", "cat"):
            die(f"listing {pet_id}: Type={tcode} maps to odd species {species!r} — report, do not guess")

        # age: dataset Age is MONTHS at listing; display years rounded to 1dp; null stays null
        age_months = to_number(row["Age"])
        age_years = round(age_months / 12.0, 1) if isinstance(age_months, (int, float)) else None

        # breed via label_maps inversion; declared artifact fallback cited when unlisted
        bcode = to_number(row["Breed1"])
        breed_name = breed_rev.get(tcode, {}).get(int(bcode)) if isinstance(bcode, (int, float)) else None
        if breed_name is None:
            fb = unknown_fallbacks.get(tcode)
            reports.append(
                f"{pet_id}: Breed1={bcode} not in label_maps by_type[{tcode}] — "
                f"display falls back to null (declared encode-fallback code for this type: {fb})"
            )

        scode = to_number(row["State"])
        state_name = state_rev.get(int(scode)) if isinstance(scode, (int, float)) else None
        if state_name is None:
            reports.append(f"{pet_id}: State={scode} not in label_maps state dictionaries — display null")

        gender_code = to_number(row["Gender"])
        gender = gender_by_code.get(str(gender_code)) if gender_code is not None else None

        name = (row.get("Name") or "").strip() or None
        description = (row.get("Description") or "").strip() or None

        raw = {}
        for col in RAW_COLUMNS:
            v = to_number(row.get(col, ""))
            if v is None:
                reports.append(f"{pet_id}: column {col} empty in train.csv — omitted from raw (median-imputed at encode time)")
                continue
            raw[col] = v

        listings.append({
            "pet_id": pet_id,
            "photo": f"img/photos/{photo_file}",
            "display": {
                "name": name,
                "age_years": age_years,
                "species": species,
                "breed_name": breed_name,
                "state_name": state_name,
                "gender": gender,
                "description": description,
            },
            "raw": raw,
        })

    # --- deterministic module output (no timestamps; manifest order; fixed key order) ---
    listings_json = json.dumps(listings, indent=2, ensure_ascii=True)
    header = f"""// Generated by tools/build_real_listings.py — DO NOT EDIT BY HAND.
// Rebuild: .venv/Scripts/python.exe tools/build_real_listings.py
//
// ATTRIBUTION (required, verbatim from docs/img/photos/manifest.json):
//   {credit_line}
// Demo listings and photos: PetFinder.my legacy adoption dataset via Kaggle;
// used under a limited attributed subset per competition rules (host rulings:
// discussion threads 769579 + 770040). Nothing beyond this small subset is
// downloadable from the demo.
//
// EXTRACTION RULES:
//   - Order and photo files: docs/img/photos/manifest.json (12 curated entries).
//   - Rows resolved by source_pet_id -> train.csv PetID (100% required; build stops otherwise).
//   - display.* labels inverted from models/label_maps.json (display use ONLY);
//     null = code not in the dictionaries (UI shows localized 'unknown' chips).
//     Declared unknown-breed encode fallbacks per type: {json.dumps(unknown_fallbacks)}.
//   - raw.* = exact integer-coded train.csv feature columns (passthrough scoring,
//     roster-v2 style; missing cells omitted and median-imputed at encode time).
//   - Age is MONTHS at listing; age_years = round(months/12, 1) for display only.
//   - Deterministic: same inputs -> byte-identical file.

export const LISTING_CREDIT = {json.dumps(credit_line)};

export const REAL_LISTINGS = {listings_json};
"""
    OUT_PATH.write_text(header, encoding="utf-8", newline="\n")

    print(f"wrote {OUT_PATH.relative_to(ROOT)} ({len(listings)} listings, "
          f"{OUT_PATH.stat().st_size} bytes)")
    if reports:
        print("HONEST FALLBACK REPORT:")
        for r in reports:
            print(f"  - {r}")
    else:
        print("no fallback/OOD disclosures — every display code resolved via label_maps")
    return 0


if __name__ == "__main__":
    sys.exit(main())
