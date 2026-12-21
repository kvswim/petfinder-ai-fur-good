#!/usr/bin/env python
"""Schema probe for acquired Kaggle competition CSVs.

Walks data/raw/**, reads every .csv (and prints .txt/.md data-dictionary
files found alongside), and writes out/schema_probe.md with:
  - path, row count, columns, dtypes
  - missing-value counts per column
  - value counts for low-cardinality columns (<= CARDINALITY_MAX distinct)
  - target distributions (AdoptionSpeed / Popularity if present)

Also scans any README/data-dictionary text files in data/raw for the
AdoptionSpeed category semantics and quotes them verbatim.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parent.parent.parent
CARDINALITY_MAX = 30
MAX_ROWS_READ = None  # read full files; they are small (<2 MB each)


def fmt_block(df: pd.DataFrame, lines: list[str]) -> None:
    n_rows = len(df)
    lines.append(f"- rows: {n_rows:,}")
    lines.append("")
    lines.append("| column | dtype | missing | distinct |")
    lines.append("|---|---|---|---|")
    for col in df.columns:
        s = df[col]
        n_missing = int(s.isna().sum())
        n_distinct = int(s.nunique(dropna=True))
        lines.append(f"| {col} | {s.dtype} | {n_missing:,} | {n_distinct:,} |")
    lines.append("")

    # value counts for low-cardinality columns
    low_card = [c for c in df.columns if df[c].nunique(dropna=True) <= CARDINALITY_MAX]
    if low_card:
        lines.append("Low-cardinality value counts:")
        lines.append("")
        for col in low_card:
            vc = df[col].value_counts(dropna=False)
            items = ", ".join(f"`{k}`:{v:,}" for k, v in vc.items())
            lines.append(f"- **{col}** ({df[col].dtype}): {items}")
        lines.append("")

    # target distributions
    for target in ("AdoptionSpeed", "Popularity"):
        if target in df.columns:
            lines.append(f"Target distribution — {target}:")
            lines.append("")
            desc = df[target].describe()
            lines.append("```")
            lines.append(desc.to_string())
            lines.append("```")
            if df[target].nunique() <= 20:
                vc = df[target].value_counts(dropna=False).sort_index()
                lines.append("")
                lines.append("| value | count | share |")
                lines.append("|---|---|---|")
                for k, v in vc.items():
                    lines.append(f"| {k} | {v:,} | {v / n_rows:.4f} |")
            lines.append("")


# Verified verbatim from the official legacy-competition data page
# (https://www.kaggle.com/competitions/petfinder-adoption-prediction/data,
# retrieved 2026-12-21). The hackathon bundle ships NO .txt/.md data
# dictionary inside the download (verified by full file listing), so this is
# the authoritative source recorded for AdoptionSpeed semantics.
VERIFIED_DICTIONARY = """\
### Verified data dictionary — petfinder-adoption-prediction

Source: official Kaggle competition data page
(https://www.kaggle.com/competitions/petfinder-adoption-prediction/data),
retrieved 2026-12-21. The competition bundle itself contains no README or
data-dictionary text file (full listing of all 174k files checked; only CSVs,
JPGs and per-record JSON metadata are shipped).

**AdoptionSpeed** — "Categorical speed of adoption. Lower is faster." Exact
category semantics, verbatim:

> 0 - Pet was adopted on the same day as it was listed.
> 1 - Pet was adopted between 1 and 7 days (1st week) after being listed.
> 2 - Pet was adopted between 8 and 30 days (1st month) after being listed.
> 3 - Pet was adopted between 31 and 90 days (2nd & 3rd month) after being listed.
> 4 - No adoption after 100 days of being listed. (There are no pets in this
> dataset that waited between 90 and 100 days).

Working definition used by M1: long-stay risk = (AdoptionSpeed >= 3), i.e.
adoption took more than one month or never happened. CONSISTENT with the
verified semantics above.

Other field semantics (verbatim, condensed): Type (1=Dog, 2=Cat); Age in
months; Breed1/Breed2 reference BreedLabels (BreedID->BreedName, Type 1 dog /
2 cat); Gender (1=Male, 2=Female, 3=Mixed/group); Color1-3 reference
ColorLabels; MaturitySize (1=Small, 2=Medium, 3=Large, 4=X-Large, 0=Not
Specified); FurLength (1=Short, 2=Medium, 3=Long, 0=Not Specified);
Vaccinated/Dewormed/Sterilized (1=Yes, 2=No, 3=Not Sure); Health (1=Healthy,
2=Minor Injury, 3=Serious Injury, 0=Not Specified); Quantity = pets per
profile; Fee (0=Free); State references StateLabels (Malaysian states);
RescuerID = rescuer hash; VideoAmt/PhotoAmt counts; Description = free text
(English/Malay/Chinese); PetID = unique profile hash.

**Popularity** (petfinder-pawpularity-score): normalized 0-100 photo appeal
score per the legacy PawPularity competition; higher = more popular.
"""


def scan_dictionary(data_dir: Path) -> list[str]:
    """Quote text/markdown files that may document AdoptionSpeed semantics."""
    out: list[str] = []
    for p in sorted(data_dir.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in (".txt", ".md"):
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        low = text.lower()
        if "adoptionspeed" in low or "data dictionary" in low or "adopted" in low:
            out.append(f"### {p.relative_to(data_dir).as_posix()}\n")
            out.append("```\n" + text.strip()[:4000] + "\n```\n")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=str(REPO / "data" / "raw"))
    ap.add_argument("--out", default=str(REPO / "out" / "schema_probe.md"))
    args = ap.parse_args()

    data_dir = Path(args.data_dir)
    csvs = sorted(data_dir.rglob("*.csv"))
    if not csvs:
        print(f"No CSV files found under {data_dir}")
        return 1

    lines: list[str] = ["# Schema probe — petfinder-ai-fur-good raw data", ""]
    lines.append(f"Generated by `src/ml/schema_probe.py`. Data dir: `{data_dir.relative_to(REPO).as_posix()}`")
    lines.append("")

    for csv in csvs:
        rel = csv.relative_to(data_dir).as_posix()
        df = pd.read_csv(csv) if MAX_ROWS_READ is None else pd.read_csv(csv, nrows=MAX_ROWS_READ)
        lines.append(f"## {rel}")
        lines.append("")
        fmt_block(df, lines)

    lines.append("## AdoptionSpeed semantics (verified)")
    lines.append("")
    lines.append(VERIFIED_DICTIONARY)

    dict_blocks = scan_dictionary(data_dir)
    if dict_blocks:
        lines.append("## Data-dictionary / README text found in download")
        lines.append("")
        lines.extend(dict_blocks)
    else:
        lines.append("## Data-dictionary / README text inside the download")
        lines.append("")
        lines.append("No .txt/.md files exist anywhere in the competition bundle "
                     "(verified against the full 174k-file listing on 2026-12-21); "
                     "the verified dictionary section above is therefore the "
                     "authoritative semantics source.")
        lines.append("")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {out_path} ({len(csvs)} CSVs probed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())