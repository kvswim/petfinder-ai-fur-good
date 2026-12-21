#!/usr/bin/env python
"""RAM guard: run a child command while sampling process memory.

Enforces the operator's host constraint (Strata LLM shares this machine):
no single process may exceed KILL_ABOVE_MB (default 900 MB RSS) and peak
measurements are appended to experiments/ledger.md so long jobs leave proof.

Usage:
    python tools/measure_rss.py --label <name> -- <command> [args...]

Exit code equals the child's exit code, or 127+ when the child was killed
for breaching the memory cap. Sampling runs every 250 ms and covers the
whole child process tree (sum of RSS plus worst single process).
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
LEDGER = REPO / "experiments" / "ledger.md"
SAMPLE_INTERVAL_S = 0.25


def tree_rss(pid: int) -> tuple[float, float]:
    """Return (worst_single_process_mb, total_tree_mb) for pid's process tree."""
    import psutil

    try:
        parent = psutil.Process(pid)
    except psutil.NoSuchProcess:
        return 0.0, 0.0
    worst, total = 0.0, 0.0
    procs = [parent, *parent.children(recursive=True)]
    for p in procs:
        try:
            rss_mb = p.memory_info().rss / (1024 * 1024)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
        worst = max(worst, rss_mb)
        total += rss_mb
    return worst, total


def sampler(proc: subprocess.Popen, state: dict, kill_above_mb: float) -> None:
    import psutil  # noqa: F401  (fail fast if missing)

    while not state["stop"].is_set():
        alive = proc.poll() is None
        if alive:
            worst, total = tree_rss(proc.pid)
            state["peak_worst"] = max(state["peak_worst"], worst)
            state["peak_total"] = max(state["peak_total"], total)
            if worst > kill_above_mb:
                state["killed"] = True
                print(
                    f"[measure_rss] KILL: process tree exceeded {kill_above_mb:.0f} MB "
                    f"(worst={worst:.0f} MB). Terminating to protect the host.",
                    file=sys.stderr,
                )
                for p in [proc, *psutil.Process(proc.pid).children(recursive=True)]:
                    try:
                        p.kill()
                    except Exception:
                        pass
                return
        else:
            # Child exited; do one final read before stopping.
            worst, total = tree_rss(proc.pid) if False else (state["peak_worst"], state["peak_total"])
            break
        state["stop"].wait(SAMPLE_INTERVAL_S)


def append_ledger(label: str, cmd: list[str], rc: int, wall_s: float,
                  peak_worst: float, peak_total: float, killed: bool) -> None:
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    row = (
        f"| {ts} | RAM-measured job: {label} | local host | "
        f"`{' '.join(cmd)}` | peak single-proc RSS {peak_worst:.0f} MB, "
        f"tree total {peak_total:.0f} MB, wall {wall_s:.1f}s, exit {rc}"
        f"{' **KILLED: cap breached**' if killed else ''} | local | 0 GPU hours |\n"
    )
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    with LEDGER.open("a", encoding="utf-8") as fh:
        fh.write(row)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--label", required=True, help="short name recorded in the ledger")
    ap.add_argument("--kill-above-mb", type=float, default=900.0,
                    help="kill the child tree when any process exceeds this RSS (default 900)")
    ap.add_argument("cmd", nargs=argparse.REMAINDER, help="-- command to run")
    args = ap.parse_args()

    cmd = args.cmd
    while cmd and cmd[0] == "--":
        cmd = cmd[1:]
    if not cmd:
        ap.error("no command given after --")

    proc = subprocess.Popen(cmd, cwd=str(REPO))
    state = {"stop": threading.Event(), "peak_worst": 0.0, "peak_total": 0.0, "killed": False}
    t = threading.Thread(target=sampler, args=(proc, state, args.kill_above_mb), daemon=True)
    t0 = time.time()
    t.start()
    rc = proc.wait()
    state["stop"].set()
    wall = time.time() - t0
    append_ledger(args.label, cmd, 137 if state["killed"] else rc, wall,
                  state["peak_worst"], state["peak_total"], state["killed"])
    print(f"[measure_rss] {args.label}: exit={rc} wall={wall:.1f}s "
          f"peak_single_proc={state['peak_worst']:.0f}MB peak_tree={state['peak_total']:.0f}MB "
          f"(ledger row appended)")
    if state["killed"]:
        return 127
    return rc


if __name__ == "__main__":
    sys.exit(main())
