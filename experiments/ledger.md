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
| 2026-12-21 23:50 UTC | RAM-measured job: mini-parity-smoke-3 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 141 MB, tree total 166 MB, wall 2.7s, exit 1 | local | 0 GPU hours |
| 2026-12-22 00:07 UTC | RAM-measured job: mini-parity-smoke-4 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 141 MB, tree total 166 MB, wall 4.6s, exit 2 | local | 0 GPU hours |
| 2026-12-22 00:22 UTC | RAM-measured job: mini-parity-smoke-5 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 142 MB, tree total 166 MB, wall 6.4s, exit 0 | local | 0 GPU hours |
| 2026-12-22 00:25 UTC | RAM-measured job: schema-probe | local host | `.venv/Scripts/python.exe src/ml/schema_probe.py` | peak single-proc RSS 79 MB, tree total 83 MB, wall 0.7s, exit 0 | local | 0 GPU hours |
| 2026-12-22 00:35 UTC | RAM-measured job: m1-dry-subsample-0.1 | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py --subsample 0.1 --tag dry` | peak single-proc RSS 153 MB, tree total 157 MB, wall 1.6s, exit 1 | local | 0 GPU hours |
| 2026-12-22 00:41 UTC | RAM-measured job: m1-dry-subsample-0.1-retry | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py --subsample 0.1 --tag dry` | peak single-proc RSS 167 MB, tree total 171 MB, wall 2.2s, exit 0 | local | 0 GPU hours |
| 2026-12-22 00:42 UTC | RAM-measured job: g4-parity-dry | local host | `.venv/Scripts/python.exe tools/parity_test.py --models-dir out/dryrun_models --spec out/m1_dry_feature_spec.json --n 2000` | peak single-proc RSS 151 MB, tree total 209 MB, wall 1.5s, exit 0 | local | 0 GPU hours |
| 2026-12-22 02:18 UTC | RAM-measured job: mini-parity-smoke-6 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 139 MB, tree total 163 MB, wall 3.1s, exit 1 | local | 0 GPU hours |
| 2026-12-22 02:22 UTC | RAM-measured job: mini-parity-smoke-7 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 142 MB, tree total 166 MB, wall 4.7s, exit 2 | local | 0 GPU hours |
| 2026-12-22 02:32 UTC | RAM-measured job: mini-parity-smoke-8 | local host | `.venv/Scripts/python.exe out/tmp_scripts/run_mini_chain.py` | peak single-proc RSS 142 MB, tree total 169 MB, wall 4.4s, exit 0 | local | 0 GPU hours |
| 2026-12-22 02:43 UTC | RAM-measured job: m1-dry-subsample-0.1-final | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py --subsample 0.1 --tag dry` | peak single-proc RSS 166 MB, tree total 170 MB, wall 2.2s, exit 0 | local | 0 GPU hours |
| 2026-12-22 02:47 UTC | RAM-measured job: g4-parity-dry-final | local host | `.venv/Scripts/python.exe tools/parity_test.py --models-dir out/dryrun_models --spec out/m1_dry_feature_spec.json --n 2000` | peak single-proc RSS 154 MB, tree total 208 MB, wall 1.8s, exit 0 | local | 0 GPU hours |
| 2026-12-22 02:57 UTC | RAM-measured job: m1-full-train | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py` | peak single-proc RSS 173 MB, tree total 177 MB, wall 3.0s, exit 0 | local | 0 GPU hours |
| 2026-12-22 03:01 UTC | RAM-measured job: g4-parity-full | local host | `.venv/Scripts/python.exe tools/parity_test.py --n 2000` | peak single-proc RSS 154 MB, tree total 158 MB, wall 1.8s, exit 0 | local | 0 GPU hours |
| 2026-12-22 03:13 UTC | RAM-measured job: m1-dry-final-schema | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py --subsample 0.1 --tag dry` | peak single-proc RSS 167 MB, tree total 171 MB, wall 2.5s, exit 0 | local | 0 GPU hours |
| 2026-12-22 03:13 UTC | RAM-measured job: g4-parity-dry | local host | `.venv/Scripts/python.exe tools/parity_test.py --models-dir out/dryrun_models --spec out/m1_dry_feature_spec.json --n 2000` | peak single-proc RSS 155 MB, tree total 204 MB, wall 2.8s, exit 0 | local | 0 GPU hours |
| 2026-12-22 03:13 UTC | RAM-measured job: m1-full-train-final | local host | `.venv/Scripts/python.exe src/ml/train_urgency.py` | peak single-proc RSS 173 MB, tree total 177 MB, wall 4.6s, exit 0 | local | 0 GPU hours |
| 2026-12-22 03:13 UTC | RAM-measured job: g4-parity-full-final | local host | `.venv/Scripts/python.exe tools/parity_test.py --n 2000` | peak single-proc RSS 153 MB, tree total 158 MB, wall 2.1s, exit 0 | local | 0 GPU hours |
