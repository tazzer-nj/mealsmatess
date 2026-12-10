#!/usr/bin/env python3
"""Build the normalized + generated pilot corpus and run deduplication."""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from dedupe import find_duplicates
from generate import generate
from ingest import ingest
from schema import DATASET_VERSION, now_iso


def write_jsonl(path: Path, records: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records),
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--raw",
        nargs="+",
        default=[
            "data/mmi/raw/wikibooks-cookbook.jsonl",
            "data/mmi/raw/wikibooks-cookbook-300.jsonl",
        ],
    )
    parser.add_argument("--dataset-version", default=DATASET_VERSION)
    parser.add_argument("--output-dir", default="data/mmi")
    args = parser.parse_args()

    output_dir = Path(args.output_dir)
    ingest_result = ingest(
        [Path(path) for path in args.raw],
        output_dir / "normalized/recipes.jsonl",
        output_dir / "normalized/rejected.jsonl",
    )
    generated = generate()
    write_jsonl(output_dir / "generated/recipes.jsonl", generated)
    normalized = [
        json.loads(line)
        for line in (output_dir / "normalized/recipes.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    combined = normalized + generated
    write_jsonl(output_dir / "normalized/all-recipes.jsonl", combined)
    deduped, clusters = find_duplicates(combined)
    write_jsonl(output_dir / "normalized/recipes-deduped.jsonl", deduped)
    (output_dir / "normalized/duplicate-clusters.json").write_text(
        json.dumps(clusters, indent=2) + "\n", encoding="utf-8"
    )
    origins: dict[str, list[dict]] = {
        "generated": [],
        "adapted": [],
        "public-domain": [],
        "openly-licensed": [],
    }
    for record in combined:
        provenance = record.get("provenance") or {}
        source_type = provenance.get("source_type")
        if source_type == "generated":
            origins["generated"].append(record)
        elif source_type == "adapted":
            origins["adapted"].append(record)
        elif source_type == "public-domain":
            origins["public-domain"].append(record)
        elif provenance.get("license") == "cc-by-sa":
            origins["openly-licensed"].append(record)
    for origin, records in origins.items():
        write_jsonl(output_dir / f"origins/{origin}.jsonl", records)
    manifest = {
        "generatedAt": now_iso(),
        "datasetVersion": args.dataset_version,
        "rawRecords": ingest_result["rawRecords"],
        "importedRecords": len(normalized),
        "generatedRecords": len(generated),
        "combinedRecords": len(combined),
        "distinctCanonicalRecords": sum(1 for record in deduped if not record.get("duplicate_of")),
        "duplicateRecords": sum(1 for record in deduped if record.get("duplicate_of")),
        "duplicateClusters": len(clusters),
        "rejectedRecords": ingest_result["rejectedRecords"],
        "sourceDistribution": dict(Counter((record.get("provenance") or {}).get("source_name", "Unknown") for record in combined)),
        "cuisineDistribution": dict(Counter(record.get("cuisine", "International") for record in combined)),
        "categoryDistribution": dict(Counter(record.get("meal_category", "main") for record in combined)),
        "originCounts": {origin: len(records) for origin, records in origins.items()},
        "outputs": {
            "origins": "data/mmi/origins/",
            "normalized": "data/mmi/normalized/recipes.jsonl",
            "generated": "data/mmi/generated/recipes.jsonl",
            "combined": "data/mmi/normalized/all-recipes.jsonl",
            "deduped": "data/mmi/normalized/recipes-deduped.jsonl",
            "clusters": "data/mmi/normalized/duplicate-clusters.json",
            "rejected": "data/mmi/normalized/rejected.jsonl",
        },
    }
    path = output_dir / "manifests/dataset-build.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
