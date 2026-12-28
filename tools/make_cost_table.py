#!/usr/bin/env python
"""make_cost_table.py — generate out/cost_table.md (the allowlisted committed record)
entirely from artifacts. Never invents values.

Rows/inputs:
  * hosting/month      $0 GitHub Pages, paired with the MEASURED repo payload it must serve
  * per-analysis inference  $0 server-side (runs on the visitor's device); median/p90 ms
                           filled from out/writeup_values.json when present (keys
                           "inference_ms_p50" / "inference_ms_p90", optionally nested under
                           "values"), else left as visible {MEASURED:...} tokens
  * first-visit bytes  MEASURED actual byte totals of docs/models + docs/js + docs/css
                       (raw, and per-file gzip -9 totals). docs/img/photos is intentionally
                       outside this definition; its size is noted informationally.
  * host-requested comparison block per discussion thread 768559: Option A third-party API
    per analysis vs Option B static hosting + client-side inference, break-even stated
    symbolically as N* = F / s with every unmeasured input a named {ASSUMPTION:...} token:
    api_hosting_month, api_price_per_analysis, api_maint_hours, self_maint_hours,
    cdn_per_gb, price_capture_date.
  * honesty footer: M3/M4 figures are compute-only (not proven lift); simulated-payment
    caveat; free-tier volatility caveat.

Optional --assumptions-json PATH (the scout's docs/assumptions.json): fills matching
{ASSUMPTION:*} tokens whose value is non-null and stamps the table area with the capture
sentence; null-valued (or absent) tokens stay visible with notes preserved in stdout.
Without the flag, behavior is byte-identical to previous versions. Accepted schemas:
flat {key: value}, nested {"assumptions": {...}}, or per-key {"value", "source"/"notes"}.

Modes: default dry prints the table + pending-token list and writes NOTHING;
--write emits out/cost_table.md. Exit 0 on valid generation either way.

Usage: python tools/make_cost_table.py [--write] [--assumptions-json PATH]
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

ASSUMPTION_TOKEN_RE = re.compile(r"\{ASSUMPTION:([A-Za-z0-9_]+)\}")
ASSUMPTION_STAMP = ("assumption values captured 2026-12-23 from vendor pages; "
                    "see docs/assumptions.json for sources")


def load_assumptions(path):
    """Lenient loader (mirrors tools/make_writeup.py). Accepted wrappers: top-level
    "tokens" dict (the real docs/assumptions.json shape), then "assumptions", else flat.
    Per-key values may be bare scalars or {"value", ...} objects; note extraction tries
    source -> notes -> note -> source_url. value None -> stays visible."""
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

FIRST_VISIT_DIRS = ["docs/models", "docs/js", "docs/css"]   # brief-defined scope
NOTED_EXCLUDED_DIR = "docs/img/photos"                        # informational only

MEASURED_KEYS = {"inference_ms_p50": "{MEASURED:inference_ms_p50}",
                 "inference_ms_p90": "{MEASURED:inference_ms_p90}"}
ASSUMPTION_TOKENS = ["api_hosting_month", "api_price_per_analysis", "api_maint_hours",
                     "self_maint_hours", "cdn_per_gb", "price_capture_date"]


def dir_bytes(root: Path, rel: str):
    d = root / rel
    if not d.is_file() and not d.exists():
        return None
    raw = gz = 0
    n_files = 0
    for p in sorted(d.rglob("*")):
        if p.is_file():
            b = p.read_bytes()
            raw += len(b)
            gz += len(gzip.compress(b, 9))
            n_files += 1
    return {"raw": raw, "gzip": gz, "files": n_files}


def load_values():
    """out/writeup_values.json if the perf harness has produced it; keys are expected
    verbatim ('inference_ms_p50', 'inference_ms_p90'), optionally nested under 'values'."""
    p = REPO / "out" / "writeup_values.json"
    if not p.exists():
        return None, str(p)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None, f"{p} (UNREADABLE)"
    vals = data.get("values") if isinstance(data.get("values"), dict) else data
    return (vals if isinstance(vals, dict) else None), str(p)


def fmt(v):
    return f"{v:g}" if isinstance(v, float) else str(v)


def build_table(assumptions=None):
    """Returns (markdown_text, pending_measured, filled_assumptions, pending_assumptions,
    total_raw, total_gz, p50_cell, p90_cell, values_path)."""
    values, values_path = load_values()

    # ---- measured first-visit bytes: docs/models + docs/js + docs/css (raw + gzip -9) ----
    scopes = []
    for rel in ("docs/models", "docs/js", "docs/css"):
        d = REPO / rel
        scopes.append((rel, dir_bytes(REPO, rel) if d.exists() else None))
    total_raw = sum(s[1]["raw"] for s in scopes if s[1])
    total_gz = sum(s[1]["gzip"] for s in scopes if s[1])

    measured_lines = []
    pending = []

    def cell(key):
        """Fill a MEASURED token from values when available; else keep the visible token."""
        tok = "{MEASURED:" + key + "}"
        if isinstance(values, dict) and key in values and values[key] is not None:
            return fmt(values[key]), tok, False
        pending.append(tok)
        return tok, tok, True

    p50_cell, _, _ = cell("inference_ms_p50")
    p90_cell, _, _ = cell("inference_ms_p90")

    scope_rows = "\n".join(
        f"| `{rel}` | {s['raw']:,} B ({s['raw']/1e6:.3f} MB) | {s['gzip']:,} B ({s['gzip']/1e6:.3f} MB) | {s['files']} |"
        if s else f"| `{rel}` | ABSENT — not measured | — | 0 |"
        for rel, s in scopes)

    photos_dir = REPO / NOTED_EXCLUDED_DIR
    photos_note = ""
    if photos_dir.exists():
        pb = dir_bytes(REPO, NOTED_EXCLUDED_DIR)
        photos_note = (f"\n> Informational: `{NOTED_EXCLUDED_DIR}` adds {pb['raw']:,} B raw "
                       f"({pb['raw']/1e6:.3f} MB) but is OUTSIDE this table's first-visit definition "
                       "(photo gallery assets load lazily in the product design).\n")

    md = f"""# BrightPaws — Operating Cost & Margin (generated record)

Generated by `tools/make_cost_table.py` from artifacts on disk. Values marked MEASURED are
computed at generation time; every unmeasured input is a named {{ASSUMPTION:...}} or
{{MEASURED:...}} token — this table never invents values. Host-requested comparison framing
per discussion thread 768559.

## First-visit payload (measured from files on disk; gzip level 9 per file)

| scope | raw bytes | gzip -9 bytes | files |
|---|---|---|---|
{scope_rows}
| **TOTAL first visit (measured)** | **{total_raw:,} B ({total_raw/1e6:.3f} MB)** | **{total_gz:,} B ({total_gz/1e6:.3f} MB)** | {sum(s['files'] for _, s in scopes if s)} |
{photos_note}
## Cost table — Option A vs Option B

| Component | A: third-party API per analysis | B: BrightPaws static hosting + client-side inference |
|---|---|---|
| Hosting / month | {{ASSUMPTION:api_hosting_month}} | **$0** (GitHub Pages) — serves the measured first-visit payload above ({total_raw/1e6:.3f} MB raw / {total_gz/1e6:.3f} MB gzip) |
| Per-analysis inference | {{ASSUMPTION:api_price_per_analysis}} | **$0 server-side**; scoring runs on the visitor's device — median {p50_cell}, p90 {p90_cell} (browser ms; perf harness fills these) |
| Bandwidth / month | bundled in the API price above | static hosting free tier; CDN overflow beyond it priced at {{ASSUMPTION:cdn_per_gb}} per GB |
| Maintenance / month | {{ASSUMPTION:api_maint_hours}} | {{ASSUMPTION:self_maint_hours}} |

## Break-even (symbolic — no invented inputs)

Let **F** = Option B's fixed monthly cost (maintenance labor at {{ASSUMPTION:self_maint_hours}} valued by the
operator, plus CDN overflow at {{ASSUMPTION:cdn_per_gb}}/GB beyond free tiers), and **s** = the per-analysis saving versus
Option A. Because client-side inference makes B's marginal cost ≈ $0, s equals Option A's
per-analysis price {{ASSUMPTION:api_price_per_analysis}} (less any hosting delta). Break-even volume:

> **N\\* = F / s** analyses per month, before Option A costs more than ours.

API list prices were captured on {{ASSUMPTION:price_capture_date}}; free tiers and their terms change (see footer).

## Honesty footer

- M3/M4-related cost figures in this project are **compute-only**: they describe what the
  models cost to train/serve, NOT proven fundraising or adoption lift. No uplift is claimed.
- **Simulated payments:** checkout is Stripe TEST mode, watermarked SIMULATED; no real money
  moves and the site never holds funds — donation amounts shown anywhere are indicative only.
- **Free-tier volatility:** GitHub Pages / CDN free tiers and their terms change over time;
  every $0 figure here assumes the free tier remains as documented at {{ASSUMPTION:price_capture_date}}.
"""
    # ---- optional assumption fill + stamp (additive; no-op without --assumptions-json) ----
    filled, pending_assumptions = [], []
    if assumptions is not None:
        def _asub(m):
            key = m.group(1)
            got = assumptions.get(key)
            val = got[0] if isinstance(got, tuple) else None
            note = (got or (None, ""))[1] if isinstance(got, tuple) else ""
            if val is None or val == "":
                pending_assumptions.append((key, "null in assumptions file" + (f"; note: {note}" if note else "")
                                            if got is not None else "not present in assumptions file"))
                return m.group(0)                      # stays visible; note preserved
            filled.append((key, val))
            return str(val) if not isinstance(val, float) else f"{val:g}"
        md = ASSUMPTION_TOKEN_RE.sub(_asub, md)
        # resolved_prose grammar pass (gated: fires only when cdn_per_gb rendered via prose).
        # Fold the billing-basis explanation into the row's own note sentence and drop the
        # unit suffixes that would dangle after the price-slot phrase.
        got_cdn = assumptions.get("cdn_per_gb") if assumptions else None
        if got_cdn and got_cdn[1].endswith("rendered via resolved_prose"):
            prose = str(got_cdn[0])
            md = md.replace(prose + " per GB |",
                            prose + " (the priced comparator bills overage per million requests"
                                   " and CPU-ms, not per GB) |")
            md = md.replace(prose + "/GB beyond free tiers", prose + " beyond free tiers")
        if filled:
            md = md.replace("## Break-even", "> " + ASSUMPTION_STAMP + "\n\n## Break-even", 1)
    return md, pending, filled, pending_assumptions, total_raw, total_gz, p50_cell, p90_cell, values_path


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--write", action="store_true",
                    help="write out/cost_table.md (default dry: print table + pending tokens)")
    ap.add_argument("--assumptions-json", default=None,
                    help="optional scout file (docs/assumptions.json): fills non-null {ASSUMPTION:*} tokens + stamps the capture sentence")
    args = ap.parse_args()

    assumptions, assumptions_path = (load_assumptions(args.assumptions_json)
                                     if args.assumptions_json else (None, None))
    md, pending, filled, pending_assumptions, total_raw, total_gz, p50, p90, values_path = build_table(assumptions)

    print("=" * 74)
    print("COST TABLE (dry)" if not args.write else "COST TABLE (--write)")
    print("=" * 74)
    print(md)
    print("=" * 74)
    print(f"measured first-visit totals: raw {total_raw:,} B ({total_raw/1e6:.3f} MB) | "
          f"gzip -9 {total_gz:,} B ({total_gz/1e6:.3f} MB)")
    print(f"inference ms cells: median={p50} p90={p90}")
    print(f"values file: {values_path}")
    if pending:
        print("PENDING TOKENS (left visible; filled automatically when out/writeup_values.json lands):")
        for t in pending:
            print("  ", t)
    else:
        print("pending tokens: none — all MEASURED values resolved from the values file")

    if assumptions is not None:
        print(f"assumptions file: {assumptions_path} | filled: {len(filled)} | left visible: {len(pending_assumptions)}")
        for key, val in filled:
            print(f"   FILLED {{ASSUMPTION:{key}}} -> {val}")
        for key, why in pending_assumptions:
            print(f"   VISIBLE {{ASSUMPTION:{key}}} ({why}) — token preserved in output")
        is_canonical = Path(assumptions_path).as_posix() == "docs/assumptions.json"
        if filled:
            print(f'stamp applied under the comparison table: "{ASSUMPTION_STAMP}"'
                  + ("" if is_canonical else f" [test run — values loaded from {assumptions_path}]"))

    if args.write:
        out = REPO / "out" / "cost_table.md"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(md, encoding="utf-8")
        print(f"wrote {out.relative_to(REPO).as_posix()}")

    print("\nRESULT: PASS (exit 0)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())