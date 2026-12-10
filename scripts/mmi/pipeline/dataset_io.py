#!/usr/bin/env python3
"""Versioned dataset export and import with checksum verification."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def export_dataset(records_path: Path, manifest_path: Path, output_dir: Path) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    dataset_target = output_dir / "dataset.jsonl"
    manifest_target = output_dir / "manifest.json"
    shutil.copyfile(records_path, dataset_target)
    shutil.copyfile(manifest_path, manifest_target)
    dataset_sha = sha256_bytes(dataset_target.read_bytes())
    manifest_sha = sha256_bytes(manifest_target.read_bytes())
    checksums = {"dataset.jsonl": dataset_sha, "manifest.json": manifest_sha}
    (output_dir / "checksums.json").write_text(json.dumps(checksums, indent=2) + "\n", encoding="utf-8")
    return {"output": str(output_dir), "checksums": checksums, "records": sum(1 for line in dataset_target.read_text().splitlines() if line.strip())}


def import_dataset(export_dir: Path) -> dict[str, Any]:
    checksums = json.loads((export_dir / "checksums.json").read_text())
    for name, expected in checksums.items():
        actual = sha256_bytes((export_dir / name).read_bytes())
        if actual != expected:
            raise ValueError(f"Checksum mismatch for {name}: {actual} != {expected}")
    records = [json.loads(line) for line in (export_dir / "dataset.jsonl").read_text().splitlines() if line.strip()]
    manifest = json.loads((export_dir / "manifest.json").read_text())
    return {"records": records, "manifest": manifest, "checksums": checksums}


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--records", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    print(json.dumps(export_dataset(Path(args.records), Path(args.manifest), Path(args.output)), indent=2))


if __name__ == "__main__":
    main()
