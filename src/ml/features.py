#!/usr/bin/env python
"""Shared feature construction for M1 urgency model.

One source of truth for encoding, mirrored byte-for-byte in docs/js/features.js:

  numeric column     -> float(value); NaN / None / empty string / unparseable -> NaN
  categorical column -> map[str(value)]; hit -> float(int_code); miss/None -> NaN

LightGBM receives NaN natively and learns the routing direction per split;
the JS evaluator follows the exported ``nan_dir`` per node, so the two sides
agree exactly (enforced by tools/parity_test.py, Gate G4).

A feature spec (out/m1_feature_spec.json) is written at train time and ships
with the model JSON so inference needs no external state.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

SPEC_VERSION = 1


def _to_float(value: Any) -> float:
    """Numeric coercion mirroring the JS side: anything non-finite becomes NaN."""
    if value is None:
        return math.nan
    if isinstance(value, float):
        return value if math.isfinite(value) else math.nan
    try:
        f = float(value)
    except (TypeError, ValueError):
        return math.nan
    return f if math.isfinite(f) else math.nan


def encode_value(value: Any, kind: str, feat_map: dict[str, int] | None,
                 impute: float | None = None) -> float:
    """Encode one raw cell exactly as docs/js/features.js does.

    numeric:   float coercion; missing/non-finite/unparseable -> ``impute``
               when the spec carries a value for this feature, else NaN.
    categorical: map[str(value)]; miss/None/NaN -> NaN (routes via nan_dir).
    """
    if kind == "numeric":
        f = _to_float(value)
        if math.isnan(f):
            return impute if impute is not None else math.nan
        return f
    # categorical: look up the string form of the value in the frozen map.
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return math.nan
    s = str(value)
    code = feat_map.get(s)
    return math.nan if code is None else float(code)


def build_feature_spec(
    df: pd.DataFrame,
    categorical_cols: list[str],
    numeric_cols: list[str],
    drop_cols: dict[str, str] | None = None,
    model_name: str = "m1_urgency",
) -> dict[str, Any]:
    """Build a deterministic spec dict from observed training data."""
    drop_cols = drop_cols or {}
    features: list[dict[str, Any]] = []
    for col in numeric_cols:
        med = df[col].median(skipna=True) if col in df.columns else None
        impute = None if med is None or not np.isfinite(float(med)) else float(med)
        features.append({"name": col, "kind": "numeric", "source_column": col,
                         "map": None, "impute": impute})
    for col in categorical_cols:
        uniq = sorted({str(v) for v in df_unique(df[col])})
        features.append({
            "name": col,
            "kind": "categorical",
            "source_column": col,
            "map": {v: i for i, v in enumerate(uniq)},
            "impute": None,  # categoricals route misses via nan_dir, never imputed
        })
    return {
        "spec_version": SPEC_VERSION,
        "model_name": model_name,
        "feature_names": [f["name"] for f in features],
        "features": features,
        "dropped_columns": drop_cols,
        "group_column": None,  # filled by caller (e.g. RescuerID) if used
        "encoding_rules": {
            "numeric": ("float(value); missing/non-finite/unparseable -> feature's "
                        "'impute' value (training median) when present, else NaN"),
            "categorical": "map[str(value)]; absent/NaN/unmapped -> NaN (routes via nan_dir)",
        },
        "missing_policy": ("numeric features never reach the trees as NaN: a missing or "
                           "unparseable cell is replaced by the frozen training median in "
                           "'impute'. Categorical misses encode to NaN and LightGBM routes "
                           "them via each node's learned default direction (nan_dir)."),
    }


def df_unique(s: pd.Series) -> pd.Series:
    return s.dropna()


def encode_frame(df: pd.DataFrame, spec: dict[str, Any]) -> np.ndarray:
    """Encode a DataFrame into the float64 matrix LightGBM consumes.

    Column order follows ``spec['feature_names']`` exactly. Missing columns
    in df produce all-NaN feature slices (never an error: inference profiles
    may omit fields).
    """
    n = len(df)
    out = np.full((n, len(spec["feature_names"])), np.nan, dtype=np.float64)
    for j, feat in enumerate(spec["features"]):
        src = feat["source_column"]
        impute = feat.get("impute")
        if src not in df.columns:
            if impute is not None:
                out[:, j] = impute  # absent column -> frozen median for every row
            continue  # else stays NaN
        col = df[src]
        if feat["kind"] == "numeric":
            vals = pd.to_numeric(col, errors="coerce").to_numpy(dtype=np.float64).copy()
            vals[~np.isfinite(vals)] = np.nan
            if impute is not None:
                vals = np.where(np.isnan(vals), impute, vals)
            out[:, j] = vals
        else:
            fmap = feat["map"]
            vals = col.map(lambda v: encode_value(v, "categorical", fmap))
            out[:, j] = np.asarray(vals, dtype=np.float64)
    return out


def write_spec(spec: dict[str, Any], path: str | Path) -> None:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(spec, indent=2, sort_keys=False), encoding="utf-8")


def load_spec(path: str | Path) -> dict[str, Any]:
    return json.loads(Path(path).read_text(encoding="utf-8"))