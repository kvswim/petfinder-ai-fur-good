# Experiment ledger (committed project record)

One row per experiment, kernel run, or gate decision. Rules: numbers carry a trust tier (`in-sample` | `random-holdout` | `shifted-holdout` | `served`); gate decisions are recorded BEFORE further work on the affected arm; local jobs over 5 minutes go through `tools/measure_rss.py`, which appends their rows automatically.

Quota budget: zero Kaggle GPU hours; at most 6 full Kaggle CPU kernel runs for the whole campaign (probe run counter below). Local RAM cap: 900 MB per process, enforced by the wrapper.

| Date UTC | Action / hypothesis | Where | Result (trust tier) | Peak RSS local | Quota spent |
|---|---|---|---|---|---|
| 2026-12-21 20:10 | P0 setup: repo, memory files, guard tooling | local | no runs yet | n/a | 0 GPU h; probe runs used: 0/6 |
| 2026-12-21 20:24 UTC | RAM-measured job: smoke-imports | local host | `.venv/Scripts/python -c import lightgbm,sklearn,pandas;print('guard wrapper works')` | peak single-proc RSS 137 MB, tree total 141 MB, wall 1.5s, exit 0 | local | 0 GPU hours |
| 2026-12-21 21:02 UTC | RAM-measured job: dump-model-probe | local host | `.venv/Scripts/python.exe out/tmp_scripts/dump_probe.py` | peak single-proc RSS 141 MB, tree total 145 MB, wall 2.3s, exit 0 | local | 0 GPU hours |
| 2026-12-21 23:04 UTC | RAM-measured job: mini-parity-smoke | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 154 MB, tree total 203 MB, wall 10.9s, exit 3221226505 | local | 0 GPU hours |
| 2026-12-21 23:29 UTC | RAM-measured job: mini-parity-smoke-2 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 137 MB, tree total 162 MB, wall 3.2s, exit 1 | local | 0 GPU hours |
