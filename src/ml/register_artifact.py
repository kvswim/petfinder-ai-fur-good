#!/usr/bin/env python
"""Register a shipped artifact file in models/manifest.json (flat v2 format).

Every manifest entry that references a .json file must carry "format" and
"model_name" (tools/build_site.mjs validates this). This helper makes
registration scripted, never hand-edited: sha256 + size are computed from the
file itself at registration time.

Usage (standalone):
  python src/ml/register_artifact.py --file models/label_maps.json \
      --format label-maps-v1 --note "..." [--pedigree-json '{...}']

Imported by the builder scripts (label_maps.py, triage_policy.py) which call
register() directly after writing their artifact.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent


def sha256_file(p: Path) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def register(manifest_path: Path, file_path: Path, fmt: str, model_name: str | None = None,
             note: str | None = None, pedigree: dict | None = None) -> dict:
    """Add/replace the flat manifest entry for one artifact file; returns the entry."""
    file_path = Path(file_path)
    manifest_path = Path(manifest_path)
    manifest = {}
    if manifest_path.exists():
        old = json.loads(manifest_path.read_text(encoding="utf-8"))
        legacy = old.pop("models", None)   # migrate v1 nested manifests, as in export_js
        if isinstance(legacy, dict):
            for k, v in legacy.items():
                if isinstance(v, dict):
                    old[k] = v
        manifest = old

    name = model_name or file_path.stem
    entry = {
        "format": fmt,
        "model_name": name,
        "file": file_path.name,          # bare name: sibling of manifest.json (docs/models-safe)
        "sha256": sha256_file(file_path),
        "size_bytes": file_path.stat().st_size,
    }
    if note:
        entry["note"] = note
    if pedigree:
        entry["pedigree"] = pedigree
    manifest[name] = entry
    manifest["format_version"] = 2
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return entry


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--file", required=True)
    ap.add_argument("--format", required=True)
    ap.add_argument("--model-name", default=None)
    ap.add_argument("--note", default=None)
    ap.add_argument("--manifest", default=str(REPO / "models" / "manifest.json"))
    args = ap.parse_args()
    entry = register(Path(args.manifest), Path(args.file), args.format,
                     model_name=args.model_name, note=args.note)
    print(f"registered {entry['file']} (sha256 {entry['sha256'][:16]}…, {entry['size_bytes']} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())