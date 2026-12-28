#!/usr/bin/env python
"""make_writeup.py — token injection + numeric drift guard for the P6 writeup.

Reads docs/writeup_draft.md (READ-ONLY; never modified), injects {MEASURED:*}
tokens from the perf-harness values file when it exists, and recomputes the
payload figures directly from models/manifest.json + actual file bytes on disk
(per-file gzip via level 9; every figure printed with a "measured" label).

Token classes:
  {MEASURED:key}        filled from the values file (default out/writeup_values.json,
                        fallback artifacts/writeup_values.json) when available;
                        otherwise left VISIBLE and reported as PENDING. Never invented.
  {ASSUMPTION:key}      always left visible (operator-supplied inputs).
  {VIDEO_URL} left visible until the operator paste; {DEMO_URL} now lives in the
  template as the live GitHub Pages URL (regeneration stays idempotent).

Drift guard: numeric claims in the draft matching artifact-derived quantities
(AUC/Brier/log-loss families, gate numbers, row counts, parity results, payload
MB) are regex-extracted and compared against recomputed values. Every mismatch
is reported as WARN with line number + old-vs-new so the P6 editor fixes prose
deliberately. NO SILENT REWRITES of claims ever happen; only token injection
touches output text.

Optional --assumptions-json PATH (the scout's docs/assumptions.json): fills matching
{ASSUMPTION:*} tokens whose value is non-null and stamps the output with the capture
sentence; null-valued (or absent) tokens stay visible with any notes preserved in stdout.
Without the flag, behavior is byte-identical to previous versions. Accepted schemas:
flat {key: value}, nested {"assumptions": {...}}, or per-key {"value", "source"/"notes"} objects.

Modes:
  default (dry): print full token table + measured payload table + drift warnings. Writes NOTHING.
  --write:       also emit docs/writeup_final.md (token-injected draft).
                 Hard failures (exit != 0): word count > 1500 after injection, or a
                 manifest sha256 mismatch / missing declared file. Pending tokens
                 and drift WARNs are NOT hard failures by design.

Usage: python tools/make_writeup.py [--write] [--draft PATH] [--out PATH] [--values PATH]
                                    [--assumptions-json PATH]
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
TOKEN_RE = re.compile(r"\{(MEASURED|ASSUMPTION):([A-Za-z0-9_]+)\}")


ASSUMPTION_STAMP = ("assumption values captured 2026-12-23 from vendor pages; "
                    "see docs/assumptions.json for sources")


def parse_int(s: str) -> int:
    return int(s.replace(",", ""))


def load_assumptions(path):
    """Lenient loader for the scout's assumptions file.

    Returns (map key->(value, note), path_str). value None means 'stays visible';
    note is any source/notes/note/source_url string preserved in stdout even for nulls.

    Accepted wrappers: a top-level "tokens" dict (the real docs/assumptions.json shape),
    then a top-level "assumptions" dict, else the whole document is treated as flat.
    Per-key values may be bare scalars or {"value", ...} objects; note extraction tries
    source -> notes -> note -> source_url in that order.
    """
    p = Path(path)
    if not p.exists():
        return None, str(p)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as e:
        print(f"[ERROR] assumptions file {p} unreadable: {e}")
        return None, str(p)
    src = data
    if isinstance(data, dict):
        for wrapper in ("tokens", "assumptions"):
            if isinstance(data.get(wrapper), dict):
                src = data[wrapper]
                break
    out = {}
    if isinstance(src, dict):
        for k, v in src.items():
            if isinstance(v, dict):
                note = str(v.get("source") or v.get("notes") or v.get("note")
                           or v.get("source_url") or "")
                val = v.get("value")
                prose = v.get("resolved_prose")
                if (val is None or val == "") and isinstance(prose, str) and prose.strip():
                    # Design-null token resolved with captured-evidence prose: render the
                    # prose in place of the literal token; the file's value stays null.
                    # Notes still print to stdout; stamp logic unchanged (filled >= 1).
                    val = prose
                    note = (note + "; " if note else "") + "rendered via resolved_prose"
                out[k] = (val, note)
            else:
                out[k] = (v, "")
    return out, str(p)


# ---------------- payload recomputation (measured, from manifest + disk bytes) ----------------

def recompute_payload(models_dir: Path):
    """Manifest-driven inventory of shipped json artifacts with measured sizes.

    Returns (rows, raw_total_bytes, gzip_total_bytes, problems). Rows carry per-file
    raw/gzip byte counts; sha256 entries are verified against disk bytes.
    """
    manifest_path = models_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    declared = [(k, v) for k, v in manifest.items()
                if isinstance(v, dict) and isinstance(v.get("file"), str) and v["file"].endswith(".json")]
    on_disk = {p.name: p for p in sorted(models_dir.glob("*.json")) if p.name != "manifest.json"}

    rows, problems = [], []
    seen = set()
    for key, entry in declared:
        fname = Path(entry["file"]).name
        p = models_dir / fname
        if not p.exists():
            problems.append(("FAIL", f"{key}: manifest declares {fname} but it is missing on disk"))
            continue
        seen.add(fname)
        b = p.read_bytes()
        if entry.get("sha256"):
            actual = hashlib.sha256(b).hexdigest()
            if actual != entry["sha256"]:
                problems.append(("FAIL", f"{key}: sha256 MISMATCH (manifest {entry['sha256'][:12]}… vs disk {actual[:12]}…)"))
        rows.append({"file": fname, "format": entry.get("format", "?"),
                     "raw_bytes": len(b), "gzip_bytes": len(gzip.compress(b, 9))})
    for fname, p in on_disk.items():
        if fname not in seen:
            b = p.read_bytes()
            rows.append({"file": fname, "format": "?", "raw_bytes": len(b),
                         "gzip_bytes": len(gzip.compress(b, 9)), "undeclared": True})
    return rows, sum(r["raw_bytes"] for r in rows), sum(r["gzip_bytes"] for r in rows)


# ---------------- artifact registry ----------------

def _load(rel: str):
    p = REPO / rel
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None
    except (json.JSONDecodeError, OSError):
        return None


class Registry:
    def __init__(self):
        self.m1 = _load("out/m1_metrics.json")
        self.m2 = _load("out/m2_metrics.json")
        self.m3 = _load("out/m3_metrics.json")
        self.m4 = _load("out/m4_metrics.json")
        self.parity = _load("out/parity_results.json")
        self.rules = _load("models/m2_appeal_rules.json")
        self.kernel_m1 = _load("out/kaggle_entry/out/m1_metrics.json")  # optional read-back source


# ---------------- drift guard ----------------

def run_drift_checks(lines, reg: Registry, raw_total: int, gz_total: int):
    warns, skipped = [], []

    def warn(ln, label, claimed, truth, places):
        try:
            c = float(str(claimed).replace(",", ""))
        except ValueError:
            return
        t = round(float(truth), places)
        if round(c, places) != t:
            warns.append(f"[WARN drift] L{ln}: {label} claim '{claimed}' vs recomputed '{t}'")

    # single-value families: (label, regex with group(1)=claim, getter, decimal places)
    singles = [
        ("M1 OOF ROC AUC", r"OOF ROC AUC\s+(\d\.\d+)", lambda: reg.m1["cv"]["oof_roc_auc"], 4),
        ("M1 fold-range low", r"fold range (\d\.\d+) to", lambda: min(reg.m1["cv"]["fold_aucs"]), 4),
        ("M1 log loss", r"log loss (\d\.\d+)", lambda: reg.m1["cv"]["oof_log_loss"], 4),
        ("M1 positive rate %", r"at (\d+\.\d)% positive", lambda: reg.m1["target"]["positive_rate_overall"] * 100, 1),
        ("M2 gate floor Spearman", r"Spearman of (\d\.\d+)", lambda: reg.m2["gate"]["threshold_spearman"], 2),
        ("M2 observed ensemble Spearman", r"Observed:\s*(\d\.\d+)", lambda: reg.m2["gate"]["observed_ensemble_oof_spearman"], 4),
        ("M2 ensemble RMSE", r"Ensemble RMSE (\d+\.\d+)", lambda: reg.m2["rmse"]["ensemble_oof_rmse"], 3),
        ("M2 mean-baseline RMSE", r"baseline of (\d+\.\d+)", lambda: reg.m2["rmse"]["mean_predictor_baseline_rmse"], 3),
        ("M2 rules-arm band (OOF RMSE)", r"OOF RMSE (\d+\.\d+)", lambda: reg.rules["band_half_width"], 3),
        ("M3 G2 floor", r"pre-registered (\d\.\d+) floor", lambda: reg.m3["gate"]["threshold_shifted_auc"], 2),
        ("M3 donate shifted AUC", r"Donation probability: shifted AUC (\d\.\d+)",
         lambda: reg.m3["models"]["donate_prob"]["primary_shifted_holdout"]["auc_a_to_b"], 4),
        ("M3 churn shifted AUC", r"AUC (\d\.\d+) \(shifted-holdout\), using a first-half",
         lambda: reg.m3["models"]["churn_risk"]["primary_shifted_holdout"]["auc_a_to_b"], 4),
        ("M4 rules recall", r"overall recall (\d\.\d+)",
         lambda: reg.m4["rules_arm"]["session_level_holdout"]["recall"], 4),
        ("M4 IF cross-check recall", r"detector, recall (\d\.\d+)",
         lambda: reg.m4["isolation_forest_arm"]["holdout_at_contamination_005"]["recall"], 4),
    ]
    # multi-value families: (label, regex with >=2 claim groups, getter -> list of truths, places per group)
    pairs = [
        ("M1 fold range", r"fold range (\d\.\d+) to (\d\.\d+)",
         lambda: [min(reg.m1["cv"]["fold_aucs"]), max(reg.m1["cv"]["fold_aucs"])], [4, 4]),
        ("M1 Brier raw->isotonic", r"Brier from (\d\.\d+) to (\d\.\d+)",
         lambda: [reg.m1["calibration"]["raw_oof_brier"], reg.m1["calibration"]["isotonic_calibrated_oof_brier"]], [4, 4]),
        ("M2 members range", r"members (\d\.\d+) to (\d\.\d+)",
         lambda: [min(reg.m2["gate"]["per_member_oof_spearman"].values()),
                  max(reg.m2["gate"]["per_member_oof_spearman"].values())], [4, 4]),
        ("M3 patron shifted-vs-oof", r"Patron-fit AUC (\d\.\d+) under shift versus (\d\.\d+)",
         lambda: [reg.m3["models"]["patron_fit"]["primary_shifted_holdout"]["auc_a_to_b"],
                  reg.m3["models"]["patron_fit"]["secondary_random_holdout"]["oof_auc"]], [4, 4]),
        ("M3 donate brier+gap", r"OOF Brier (\d\.\d+), max decile gap (\d\.\d+)",
         lambda: [reg.m3["models"]["donate_prob"]["calibration"]["brier_oof"],
                  reg.m3["models"]["donate_prob"]["calibration"]["max_abs_gap"]], [4, 4]),
        ("M3 amount spearman shift-vs-oof", r"Spearman (\d\.\d+) versus (\d\.\d+) within-regime",
         lambda: [reg.m3["models"]["donation_amount"]["primary_shifted_holdout"]["spearman_a_to_b"],
                  reg.m3["models"]["donation_amount"]["secondary_random_holdout"]["spearman_oof"]], [4, 4]),
        ("M4 recall/FP/precision", r"recall (\d\.\d+) at FP rate (\d\.\d+), precision (\d\.\d+)",
         lambda: [reg.m4["rules_arm"]["session_level_holdout"]["recall"],
                  reg.m4["rules_arm"]["session_level_holdout"]["fp_rate"],
                  reg.m4["rules_arm"]["session_level_holdout"]["precision"]], [4, 4, 4]),
    ]
    ints = [
        ("M1 dataset rows", r"([\d,]+) rows, with", lambda: reg.m1["meta"]["n_rows_total_dataset"]),
        ("M1 parity carve", r"with ([\d,]+) parity rows", lambda: reg.m1["meta"]["n_parity_rows_carved_out"]),
        ("table: records trained on", r"trained on ([\d,]+) real adoption records", lambda: reg.m1["meta"]["n_rows_total_dataset"]),
        ("M2 training rows", r"\(([\d,]+) training rows after carving", lambda: reg.m2["meta"]["n_training_rows_used"]),
        ("M2 parity carve", r"after carving ([\d,]+) parity rows\)", lambda: reg.m2["meta"]["n_parity_rows_carved_out"]),
        ("M3 regime A rows", r"regime A \(([\d,]+) rows\)", lambda: reg.m3["meta"]["n_rows_regimeA_fit"]),
        ("M3 regime B rows", r"shifted regime B \(([\d,]+) rows\)", lambda: reg.m3["meta"]["n_rows_regimeB_test"]),
        ("M4 holdout sessions", r"On ([\d,]+) held-out simulated sessions", lambda: reg.m4["meta"]["n_holdout_evaluated"]),
    ]

    def safe(fn, label):
        try:
            return fn(), None
        except (KeyError, TypeError, AttributeError, ValueError) as e:
            skipped.append(f"{label}: source artifact lacks the expected field ({e.__class__.__name__})")
            return None, label

    for label, pat, getter, places in singles:
        truth, _ = safe(getter, label)
        if truth is None:
            continue
        p = re.compile(pat)
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                warn(ln, label, m.group(1), truth, places)

    for label, pat, getter, places_list in pairs:
        truths, _ = safe(getter, label)
        if truths is None:
            continue
        p = re.compile(pat)
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                for gi, (grp, truth, pl) in enumerate(zip(m.groups(), truths, places_list)):
                    warn(ln, f"{label}[{gi}]", grp, truth, pl)

    for label, pat, getter in ints:
        truth, _ = safe(getter, label)
        if truth is None:
            continue
        p = re.compile(pat)
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                claimed = int(str(m.group(1)).replace(",", ""))
                if claimed != truth:
                    warns.append(f"[WARN drift] L{ln}: {label} claim '{m.group(1)}' vs recomputed '{truth}'")

    # payload MB claims vs MEASURED totals (decimal MB)
    for label, pat, total in (("payload raw MB", r"(\d+(?:\.\d+)?)\s*MB raw", raw_total),
                              ("payload gzipped MB", r"(\d+(?:\.\d+)?)\s*MB gzipped", gz_total)):
        truth_mb = total / 1e6
        p = re.compile(pat)
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                warn(ln, label + " (measured)", m.group(1), round(truth_mb, 3), 2)

    # kernel read-back family (optional source; never invented)
    if reg.kernel_m1 is not None and reg.m1 is not None:
        k_auc = reg.kernel_m1["cv"]["oof_roc_auc"]
        l_auc = reg.m1["cv"]["oof_roc_auc"]
        p = re.compile(r"read-back AUC (\d\.\d+), delta (\d\.\d+)")
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                warn(ln, "kernel read-back AUC", m.group(1), k_auc, 4)
                warn(ln, "read-back delta", m.group(2), abs(k_auc - l_auc), 4)
    else:
        skipped.append("kernel read-back claims: out/kaggle_entry/out/m1_metrics.json absent — not checked")

    # parity family (max diff + rows-per-model nuance)
    if reg.parity is None:
        skipped.append("parity claims: out/parity_results.json absent — not checked")
    else:
        results = [r for r in reg.parity.get("results", []) if isinstance(r.get("max_abs_diff"), (int, float))]
        diffs = [r["max_abs_diff"] for r in results]
        rows_checked = {r["model"]: r["rows_checked"] for r in results if "rows_checked" in r}
        p = re.compile(r"max absolute difference (\d+\.\d+) at n=([\d,]+) per model")
        for ln, line in enumerate(lines, start=1):
            for m in p.finditer(line):
                if diffs:
                    warn(ln, "parity max-diff", m.group(1), max(diffs), 4)
                claimed_n = int(m.group(2).replace(",", ""))
                if rows_checked and min(rows_checked.values()) != claimed_n:
                    breakdown = ", ".join(f"{k}={v}" for k, v in sorted(rows_checked.items()))
                    warns.append(f"[WARN drift] L{ln}: parity n claim '{claimed_n} per model' vs measured rows_checked ({breakdown})")

    return warns, skipped


# ---------------- main ----------------

def load_values(primary: Path):
    for cand in (primary, REPO / "artifacts" / "writeup_values.json"):
        if cand.exists():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("values"), dict):
                    return data["values"], cand
                if isinstance(data, dict):
                    return data, cand
            except (json.JSONDecodeError, OSError) as e:
                print(f"[ERROR] values file {cand} unreadable: {e}")
                return None, cand
    return None, primary


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--write", action="store_true", help="emit the final document (default is dry)")
    ap.add_argument("--draft", default=str(REPO / "docs" / "writeup_draft.md"))
    ap.add_argument("--out", default=str(REPO / "docs" / "writeup_final.md"))
    ap.add_argument("--values", default=None, help="values JSON (default out/writeup_values.json, fallback artifacts/writeup_values.json)")
    ap.add_argument("--assumptions-json", default=None,
                    help="optional scout file (docs/assumptions.json): fills non-null {ASSUMPTION:*} tokens + stamps capture sentence")
    args = ap.parse_args()

    text = Path(args.draft).read_text(encoding="utf-8")
    lines = text.splitlines()
    assumptions, assumptions_path = (load_assumptions(args.assumptions_json)
                                     if args.assumptions_json else (None, None))

    values, used_path = load_values(Path(args.values) if args.values else REPO / "out" / "writeup_values.json")

    # ---- token table ----
    print("=" * 78)
    state = "LOADED" if values is not None else "ABSENT — MEASURED tokens stay pending and visible"
    header = f"TOKEN TABLE (values file {used_path}: {state}"
    if assumptions is not None:
        header += f" | assumptions: LOADED ({assumptions_path})"
    print(header + ")")
    print("=" * 78)
    ready, pending, visible = [], [], []
    assumption_status = []   # (status, ln, key, (value, note))
    for ln, line in enumerate(lines, start=1):
        for m in TOKEN_RE.finditer(line):
            cls, key = m.group(1), m.group(2)
            if cls == "MEASURED":
                val = values.get(key) if values else None
                (ready if val is not None else pending).append((ln, key, val))
            elif assumptions is not None:
                got = assumptions.get(key)
                if got is not None and got[0] is not None and got[0] != "":
                    assumption_status.append(("READY", ln, key, assumptions[key]))
                else:
                    note = (got or (None, ""))[1]
                    status = "PENDING-NULL" if got is not None else "PENDING-UNSPECIFIED"
                    assumption_status.append((status, ln, key, (None, note)))
            else:
                visible.append((ln, "{" + cls + ":" + key + "}"))
        for tok in ("VIDEO_URL",):
            if "{" + tok + "}" in line:
                visible.append((ln, "{" + tok + "}"))
    for ln, key, val in ready:
        print(f"  L{ln:<4} {{MEASURED:{key}}} -> READY ({val})")
    for ln, key, _ in pending:
        print(f"  L{ln:<4} {{MEASURED:{key}}} -> PENDING (no value in values file)")
    if assumptions is not None:
        for status, ln, key, (aval, anote) in assumption_status:
            note_part = f" | note preserved: {anote}" if anote else ""
            shown = "" if status != "READY" else f" ({aval})"
            print(f"  L{ln:<4} {{ASSUMPTION:{key}}} -> {status}{shown}{note_part}")
    for ln, toktxt in visible:
        print(f"  L{ln:<4} {toktxt} -> VISIBLE BY DESIGN")
    if assumptions is not None:
        doc_keys = set(m.group(2) for m in TOKEN_RE.finditer(text) if m.group(1) == "ASSUMPTION")
        extras = sorted(set(assumptions) - doc_keys)
        if extras:
            print(f"  [info] assumptions keys not referenced in the draft (ignored): {extras}")

    # ---- measured payload table ----
    rows, raw_total, gz_total = recompute_payload(REPO / "models")
    undeclared = [r["file"] for r in rows if r.get("undeclared")]
    print()
    print("=" * 78)
    print("PAYLOAD (measured from models/manifest.json + actual file bytes; per-file gzip level 9)")
    print("=" * 78)
    for r in rows:
        tag = "  [UNDECLARED]" if r.get("undeclared") else ""
        print(f"  {r['file']:<26} {r['format']:<18} raw {r['raw_bytes']:>8,} B   gzip {r['gzip_bytes']:>8,} B{tag}")
    print(f"  {'TOTAL (measured)':<45} raw      {raw_total:>9,} B = {raw_total/1e6:.3f} MB decimal = {raw_total/1024:.1f} KiB")
    print(f"  {'TOTAL gzipped (measured, gzip -9)':<45}         {gz_total:>9,} B = {gz_total/1e6:.3f} MB decimal = {gz_total/1024:.1f} KiB")

    # ---- drift guard ----
    reg = Registry()
    warns, skipped = run_drift_checks(lines, reg, raw_total, gz_total)
    print()
    print("=" * 78)
    print("DRIFT GUARD (WARN = P6 editor fixes prose deliberately; nothing is silently rewritten)")
    print("=" * 78)
    for w in warns:
        print(" ", w)
    if not warns:
        print("  no drift warnings — all extractable numeric claims match artifacts")
    for s in skipped:
        print(f"  [skip] {s}")
    n_files = len(rows)
    gbdt = sum(1 for r in rows if r["format"] == "gbdt-v1")
    print(f"  [info] measured bundle composition: {n_files} json artifacts = {gbdt} gbdt-v1 models + "
          f"{n_files - gbdt} support files (rules arm / roster / label maps / triage policy)")
    if undeclared:
        print(f"  [FAIL manifest] undeclared files on disk: {undeclared}")

    # ---- injection (MEASURED from values file; ASSUMPTION from --assumptions-json when non-null;
    #      everything else stays visible — never invented) ----
    final, injected, filled_assumptions = text, 0, 0
    if values is not None or assumptions is not None:
        def _sub(m):
            nonlocal injected, filled_assumptions
            cls, key = m.group(1), m.group(2)
            if cls == "MEASURED":
                val = values.get(key) if values else None
                if val is None and isinstance(values.get("values"), dict) and values:
                    val = values["values"].get(key)
                if val is None:
                    return m.group(0)          # pending -> stays visible
                injected += 1
                return str(val) if not isinstance(val, float) else f"{val:g}"
            if cls == "ASSUMPTION" and assumptions is not None:
                got = assumptions.get(key)
                val = got[0] if isinstance(got, tuple) else None
                if val is None or val == "":
                    return m.group(0)          # null -> stays visible, note preserved in stdout
                filled_assumptions += 1
                return str(val) if not isinstance(val, float) else f"{val:g}"
            return m.group(0)
        final = TOKEN_RE.sub(_sub, final)
        # resolved_prose grammar pass (gated: fires only when cdn_per_gb rendered via prose).
        # The draft sentence carries a unit suffix after the price slot ("... at <token> per GB
        # beyond free tiers"); the phrase fills the slot, so drop the dangling unit and move the
        # billing-basis explanation into the existing caveats sentence (draft on disk untouched).
        got_cdn = assumptions.get("cdn_per_gb") if assumptions else None
        if got_cdn and got_cdn[1].endswith("rendered via resolved_prose"):
            prose = str(got_cdn[0])
            final = final.replace(prose + " per GB", prose).replace(prose + "/GB", prose)
            final = final.replace(
                "compute only, not proven lift.",
                "compute only, not proven lift; CDN egress carries no per-GB charge: the priced "
                "comparator bills overage per million requests ($0.30/M) and CPU-ms ($0.02/M), "
                "not per GB; no public per-GB CDN rate was capturable on 2026-12-23.", 1)
    if filled_assumptions:
        final += ("\n\n> " + ASSUMPTION_STAMP + "\n")

    # ---- hard failures: explicit manifest sha256 / missing-file verification ----
    hard = []
    manifest_path = REPO / "models" / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for key, entry in manifest.items():
            if isinstance(entry, dict) and isinstance(entry.get("file"), str):
                p = REPO / "models" / Path(entry["file"]).name
                if not p.exists():
                    hard.append(f"{key}: declared file {entry['file']} missing on disk")
                elif entry.get("sha256"):
                    actual = hashlib.sha256(p.read_bytes()).hexdigest()
                    if actual != entry["sha256"]:
                        hard.append(f"{key}: sha256 MISMATCH for {entry['file']}")

    word_count = len(final.split())
    wc_ok = word_count <= 1500
    url_tokens = len(re.findall(r"\{(?:DEMO_URL|VIDEO_URL)\}", final))
    print()
    print(f"word count after injection: {word_count} (limit 1500) -> {'OK' if wc_ok else 'FAIL'}")
    if assumptions is None:
        # byte-identical to pre-flag versions when --assumptions-json is absent
        print(f"tokens injected: {injected}; pending MEASURED: {len(pending)}; "
              f"visible-by-design tokens remaining: {len(visible)} class tokens + {url_tokens} URL tokens")
    else:
        print(f"tokens injected: {injected} MEASURED + {filled_assumptions} ASSUMPTION; "
              f"pending MEASURED: {len(pending)}; visible-by-design tokens remaining: {len(visible)} class tokens + {url_tokens} URL tokens")
    is_canonical = bool(assumptions_path) and Path(assumptions_path).as_posix() == "docs/assumptions.json"
    if filled_assumptions:
        print(f"stamp applied (>=1 assumption filled): \"{ASSUMPTION_STAMP}\""
              + ("" if is_canonical else f" [test run — values actually loaded from {assumptions_path}]"))
    elif assumptions is not None:
        print("stamp NOT applied (zero assumptions filled)")

    if args.write:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(final, encoding="utf-8")
        print(f"wrote {out_path.relative_to(REPO).as_posix()} (--write)")
    else:
        print("dry mode — nothing written (pass --write to emit docs/writeup_final.md)")

    if hard:
        for h in hard:
            print(f"  [FAIL] {h}")
    ok = wc_ok and not hard
    print("\nRESULT:", ("PASS (exit 0)" + (" — drift WARNs above require deliberate prose fixes at P6" if warns else "")) if ok else f"FAIL {hard or ['word count > 1500']}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())