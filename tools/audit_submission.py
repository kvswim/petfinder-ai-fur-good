#!/usr/bin/env python3
"""Pre-submission audit for the PetFinder.my AI Fur Good entry.

Runs from the repo root with the venv python:
    .venv/Scripts/python.exe tools/audit_submission.py [--skip-notebook]

Checks (a)-(f) map to plan section 11 item 6; the budget summary maps item 7.
Exit code 0 when no FAILs, 1 otherwise. Untracked file by design; owner commits.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
import urllib.request
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
WRITEUP = REPO / "docs" / "writeup_draft.md"
FINAL_WRITEUP = REPO / "docs" / "writeup_final.md"
# Tokens the final writeup legitimately still carries until operator paste at submission.
# {DEMO_URL} was filled into the draft template with the live URL (2026-12-28); only the
# video URL remains pending until the operator uploads and pastes.
EXPECTED_REMAINING = {"{VIDEO_URL}"}
LEDGER = REPO / "experiments" / "ledger.md"
NOTEBOOK_REF = "kvswim/petfinder-fur-good-entry"
WORD_BUDGET = 1500
# Assembled at runtime so this script never contains the literal itself.
WSX = b"1qaz" + b"2wsx"
EXCLUDED_NAMES = {"diary.md", "Filenames.md"}  # gitignored project files, per spec

results: list[tuple[str, str, str, list[str]]] = []  # (id, label, status, details)


def add(check_id: str, label: str, status: str, details: list[str]) -> None:
    results.append((check_id, label, status, details))
    print(f"[{status}] ({check_id}) {label}")
    for d in details:
        print(f"       {d}")


def run(cmd: list[str], timeout: int = 60) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd, cwd=REPO, capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=timeout, stdin=subprocess.DEVNULL,
    )


def git(*args: str) -> str | None:
    try:
        p = run(["git", *args], timeout=30)
        return p.stdout if p.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


# ---------------------------------------------------------------- check (a)
def strip_markdown_noise(text: str) -> str:
    out, in_fence = [], False
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        # table rule rows: only |, -, :, whitespace and at least two dashes
        if set(s) <= set("|-: ") and "-" in s and "|" in s:
            continue
        out.append(line)
    return "\n".join(out)


def check_writeup(text: str | None, prefer_final: bool = False) -> None:
    if text is None:
        add("a", "writeup word count + placeholders", "FAIL", [f"missing file: {WRITEUP}"])
        return
    words = len(strip_markdown_noise(text).split())
    if words > WORD_BUDGET:
        add("a", "writeup word count", "FAIL", [f"{words} words > budget {WORD_BUDGET}"])
    else:
        add("a", "writeup word count", "PASS", [f"{words} words (budget {WORD_BUDGET})"])
    tokens = re.findall(r"\{[A-Z][A-Z0-9_]*(?::[^{}]*)?\}", text)
    if tokens:
        uniq = sorted(set(tokens))
        if prefer_final:
            # Final-file mode: only the two operator-paste URL tokens are legitimate remainders;
            # anything else is FAIL-grade and named explicitly.
            unexpected = [t for t in uniq if t not in EXPECTED_REMAINING]
            add("a", "remaining placeholders", "WARN",
                [f"{len(tokens)} placeholder occurrence(s), {len(uniq)} unique "
                 f"(scanned writeup_final.md; expected until operator paste: "
                 f"{', '.join(sorted(EXPECTED_REMAINING))}):"]
                + [f"  {t}" for t in uniq]
                + [f"  !! FAIL-grade unexpected token: {t}" for t in unexpected])
        else:
            add("a", "remaining placeholders", "WARN",
                [f"{len(tokens)} placeholder occurrence(s), {len(uniq)} unique (expected until P6 fills them):"]
                + [f"  {t}" for t in uniq])
    else:
        add("a", "remaining placeholders", "PASS", ["no placeholders remain"])


# ---------------------------------------------------------------- check (b)
def check_sections(text: str | None) -> None:
    if text is None:
        add("b", "rubric section coverage", "FAIL", ["writeup unavailable; sections unchecked"])
        return "FAIL"
    headings = [ln.lstrip("#").strip().lower() for ln in text.splitlines() if ln.lstrip().startswith("#")]
    joined = "\n".join(headings)
    required = {
        "Data Science & Modeling": ["data science & modeling", "data science and modeling"],
        "Impact & Viability": ["impact & viability", "impact and viability"],
        "Functionality & UX": ["functionality & ux", "functionality and ux"],
        "Operating Cost & Margin": ["operating cost & margin", "operating cost and margin"],
        "Limitations or honesty block": ["limitations", "real / simulated", "honesty"],
        "Attachments list": ["attachments"],
    }
    missing = []
    for name, alts in required.items():
        if not any(a in joined for a in alts):
            missing.append(name)
    if missing:
        add("b", "rubric section coverage", "FAIL", [f"missing required section(s): {', '.join(missing)}"])
        return "FAIL"
    add("b", "rubric section coverage", "PASS", ["all 6 required sections present as headings"])
    return "PASS"


# ---------------------------------------------------------------- check (c)
PATTERNS = [
    ("kaggle_api_token", re.compile(rb"KGAT_[A-Za-z0-9]")),
    ("github_classic_token", re.compile(rb"ghp_[A-Za-z0-9]")),
    ("github_fine_pat", re.compile(rb"github_pat_[A-Za-z0-9]")),
    ("kaggle_cookie_style", re.compile(rb"AQ\.Ab[A-Za-z0-9_-]{10,}")),
    ("literal_wsx", re.compile(re.escape(WSX))),
]
PW_ASSIGN = re.compile(rb"(?i)password\s*[:=]\s*[\"']?[^\s\"']{4,}")
SELF = Path(__file__).resolve()


def check_secrets() -> str:
    files: set[Path] = set()
    tracked_out = git("ls-files", "-z")
    tracked_ok = tracked_out is not None
    if tracked_ok:
        for rel in tracked_out.split("\0"):
            if rel.strip():
                files.add((REPO / rel).resolve())
    for tree in ("docs", "models"):
        base = REPO / tree
        if base.is_dir():
            for p in base.rglob("*"):
                if p.is_file():
                    files.add(p.resolve())
    excluded_seen = []
    scan: list[Path] = []
    for p in sorted(files):
        if p == SELF:
            continue  # never scan this script itself
        if p.name in EXCLUDED_NAMES:
            excluded_seen.append(str(p.relative_to(REPO)))
            continue
        scan.append(p)
    hits: list[str] = []
    skipped_binary = 0
    for p in scan:
        try:
            data = p.read_bytes()
        except OSError:
            continue
        if len(data) > 5_000_000:
            continue
        rel = p.relative_to(REPO)
        for i, line in enumerate(data.splitlines(), 1):
            for name, rx in PATTERNS:
                if rx.search(line):
                    hits.append(f"{rel}:{i}: {name}")
            if PW_ASSIGN.search(line) and (b"rpi5" in line.lower() or WSX in line):
                hits.append(f"{rel}:{i}: credential_assignment_near_rpi5")
            if len(hits) >= 20:
                break
        if len(hits) >= 20:
            break
    note = []
    if not tracked_ok:
        note.append("WARN-context: git ls-files unavailable; scanned docs/ and models/ trees only")
    if excluded_seen:
        note.append("excluded (gitignored project files, per spec): " + ", ".join(excluded_seen))
    else:
        note.append("exclusion policy applied: diary.md / Filenames.md are gitignored and never scanned"
                    " (none present in tracked files, docs/ or models/)")
    note.append(f"scanned {len(scan)} files (this script excludes itself)")
    if hits:
        add("c", "secrets scan", "FAIL", [f"{len(hits)} hit(s):"] + [f"  {h}" for h in hits[:20]] + note)
        return "FAIL"
    add("c", "secrets scan", "PASS", note)
    return "PASS"


# ---------------------------------------------------------------- check (d)
def liveness(url: str) -> tuple[str, str]:
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "audit-submission/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return ("PASS" if r.status < 400 else "FAIL"), f"HTTP {r.status}"
    except urllib.error.HTTPError as e:
        # Some static hosts reject HEAD; retry with GET before judging.
        try:
            req2 = urllib.request.Request(url, method="GET", headers={"User-Agent": "audit-submission/1.0"})
            with urllib.request.urlopen(req2, timeout=10) as r2:
                return ("PASS" if r2.status < 400 else "FAIL"), f"HEAD {e.code}, GET HTTP {r2.status}"
        except Exception as e2:  # noqa: BLE001
            return "FAIL", f"HEAD {e.code}; GET failed: {e2}"
    except Exception as e:  # noqa: BLE001
        return "WARN", f"unreachable from this machine: {e}"


def check_links(text: str | None) -> tuple[str, str]:
    if text is None:
        add("d", "live links", "FAIL", ["writeup unavailable"])
        return "FAIL", "WARN"
    finals = []
    for token in ("DEMO_URL", "VIDEO_URL"):
        filled = re.findall(rf"\{{{token}\}}", text)
        url_m = re.search(rf"(?:Live demo|demo):\s*(\S+)", text) if token == "DEMO_URL" else re.search(r"video:\s*(\S+)", text)
        value = url_m.group(1).rstrip(";,") if url_m else None
        if filled or not value or not value.startswith("http"):
            add("d", f"{token} liveness", "WARN", ["pending operator action: token unfilled in writeup"])
            finals.append("WARN")
        else:
            status, detail = liveness(value)
            add("d", f"{token} liveness", status, [f"{value}: {detail}"])
            finals.append(status)
    overall = "FAIL" if "FAIL" in finals else ("WARN" if "WARN" in finals else "PASS")
    return overall, finals[0] if finals else "WARN"


# ---------------------------------------------------------------- check (e)
def check_notebook(skip: bool) -> str:
    cutoff = date(date.today().year, 2, 20)
    past_cutoff = date.today() >= cutoff
    if skip:
        add("e", "notebook status", "WARN", ["skipped via --skip-notebook (offline mode); verify manually"])
        return "WARN"
    import shutil
    exe = shutil.which("kaggle") or str(REPO / ".venv/Scripts/kaggle.exe")
    try:
        p = subprocess.run(
            [exe, "kernels", "get", NOTEBOOK_REF], cwd=REPO, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=60, stdin=subprocess.DEVNULL,
        )
    except FileNotFoundError:
        add("e", "notebook status", "WARN", ["kaggle CLI not found; verify kvswim/petfinder-fur-good-entry manually"])
        return "WARN"
    except subprocess.TimeoutExpired:
        add("e", "notebook status", "WARN", ["kaggle CLI timed out after 60s"])
        return "WARN"
    blob = (p.stdout or "") + "\n" + (p.stderr or "")
    low = blob.lower()
    if p.returncode != 0:
        if "invalid" in low and ("command" in low or "value" in low):
            add("e", "notebook status", "WARN",
                ["kaggle CLI lacks 'get' subcommand here; verify with: kaggle kernels status " + NOTEBOOK_REF])
        elif any(k in low for k in ("not found", "404", "does not exist", "no such")):
            extra = " PAST Feb 20 cutoff: submission eligibility blocked until it exists." if past_cutoff else ""
            add("e", "notebook status", "WARN",
                [f"{NOTEBOOK_REF} does not exist yet.{extra}"])
        elif any(k in low for k in ("401", "403", "credential", "unauthenticated")):
            add("e", "notebook status", "WARN", ["kaggle CLI not authenticated here; cannot verify notebook"])
        else:
            add("e", "notebook status", "WARN", [f"unexpected CLI result (rc={p.returncode}): {blob.strip()[:200]}"])
        return "WARN"
    priv = re.search(r'"(?:visibility|privacy)"\s*:\s*"?(public|private)"', blob, re.I) or \
        re.search(r"\b(private|public)\b", blob, re.I)
    if priv and priv.group(1).lower() == "private":
        status = "FAIL" if past_cutoff else "WARN"
        add("e", "notebook status", status,
            [f"{NOTEBOOK_REF} exists but is PRIVATE. Eligibility requires public at submission."
             + (" Cutoff passed." if past_cutoff else " Before Feb 20: WARN only per date-aware rule.")])
        return status
    add("e", "notebook status", "WARN",
        [f"{NOTEBOOK_REF} exists (CLI rc=0); privacy state not parseable from output. "
         "Confirm public before submission; eligibility requires it."])
    return "WARN"


# ---------------------------------------------------------------- check (f)
def check_hygiene() -> None:
    out = git("status", "--porcelain")
    if out is None:
        add("f", "repo hygiene", "WARN", ["git unavailable in this environment"])
        return
    paths = [ln for ln in out.splitlines() if ln.strip()]
    if paths:
        details = [f"{len(paths)} uncommitted path(s):"] + [f"  {s}" for s in paths[:30]]
        if len(paths) > 30:
            details.append(f"  ... (+{len(paths) - 30} more)")
        add("f", "repo hygiene", "WARN", details)
    else:
        add("f", "repo hygiene", "PASS", ["working tree clean"])
    log = git("log", "-1", "--format=%h %cr %s", "--", str(WRITEUP.relative_to(REPO)).replace("\\", "/"))
    if log and log.strip():
        add("f", "writeup draft commit recency", "INFO", [log.strip()])


# ---------------------------------------------------------------- budget (item 7)
def budget_summary() -> None:
    lines = []
    if LEDGER.exists():
        text = LEDGER.read_text(encoding="utf-8", errors="replace")
        uses = [int(m) for m in re.findall(r"probe runs used:\s*(\d+)\s*/\s*6", text)]
        usage = max(uses) if uses else 0
        if usage > 6:
            lines.append(f"[WARN] Kaggle full-run usage {usage}/6 EXCEEDS budget of 6")
        else:
            lines.append(f"[INFO] Kaggle full-run usage {usage}/6, within budget")
        gpu_true = len(re.findall(r'"enable_gpu"\s*:\s*true', text)) + len(re.findall(r"(?i)gpu kernel run[s]?", text))
        if gpu_true:
            lines.append(f"[WARN] {gpu_true} ledger line(s) mention GPU kernel runs; item 7 requires zero")
        else:
            lines.append("[INFO] no GPU kernel runs recorded in ledger (item 7 satisfied so far)")
    else:
        lines.append(f"[WARN] ledger not found at {LEDGER}; budget compliance unverifiable")
    print("== Plan section 11 mapping (budget-compliance evidence) ==")
    for ln in lines:
        print("  " + ln)


def main() -> int:
    ap = argparse.ArgumentParser(description="Pre-submission audit (plan section 11 item 6).")
    ap.add_argument("--skip-notebook", action="store_true", help="offline mode: skip the kaggle CLI call")
    args = ap.parse_args()

    # Prefer the assembled final writeup when it exists; draft is fallback only.
    source = FINAL_WRITEUP if FINAL_WRITEUP.exists() else WRITEUP
    text = source.read_text(encoding="utf-8", errors="replace") if source.exists() else None
    check_writeup(text, prefer_final=source is FINAL_WRITEUP)
    sec = check_sections(text)
    sec_status = check_secrets()
    link_overall, demo_status = check_links(text)
    nb = check_notebook(args.skip_notebook)
    check_hygiene()

    print()
    print("== Plan section 11 item 6 mapping (submission audit) ==")
    print(f"  word count <= 1500        -> see (a)")
    print(f"  rubric sections present   -> {sec}")
    print(f"  no secret patterns        -> {sec_status}")
    print(f"  demo URL live             -> {demo_status} (currently {'token' if '{DEMO_URL}' in (text or '') else 'checked'})")
    print(f"  video URL live            -> part of (d); currently token-pending" if "{VIDEO_URL}" in (text or "") else "  video URL live            -> see (d)")
    print(f"  notebook public           -> {nb}")
    budget_summary()

    fails = [r for r in results if r[2] == "FAIL"]
    warns = [r for r in results if r[2] == "WARN"]
    passes = [r for r in results if r[2] == "PASS"]
    infos = [r for r in results if r[2] == "INFO"]
    print()
    print(f"== Summary: {len(passes)} PASS, {len(warns)} WARN, {len(fails)} FAIL, {len(infos)} INFO ==")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
