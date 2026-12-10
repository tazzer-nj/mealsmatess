#!/usr/bin/env python3
"""Run the 100-recipe MMI pilot through all five review passes.

The pilot is resumable through ``data/mmi/reviews/ledger.jsonl``. It never
claims human verification and never promotes a model or dataset to production.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from pathlib import Path
from typing import Any

from reviewers import (
    REVIEW_VERSION,
    REVIEWER_IDS,
    append_ledger,
    ledger_rows,
    load_ledger,
    review_key,
    review_recipe,
    review_summary,
)
from schema import DATASET_VERSION, content_checksum, now_iso

ROOT = Path(".")
DEFAULT_INPUT = ROOT / "data/mmi/normalized/recipes-deduped.jsonl"
DEFAULT_LIMIT = 100


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def write_jsonl(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records),
        encoding="utf-8",
    )


def select_records(records: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    canonical = [record for record in records if not record.get("duplicate_of")]
    # Keep the pilot deterministic and source-diverse by sorting on the stable id.
    return sorted(canonical, key=lambda record: str(record["id"]))[:limit]


def sft_example(record: dict[str, Any]) -> dict[str, Any]:
    body = "\n".join(
        [
            record["name"],
            "",
            "Ingredients:",
            *[
                f"- {ingredient.get('quantity') or ''} {ingredient.get('unit') or ''} {ingredient.get('item')}".strip()
                for ingredient in record["ingredients"]
            ],
            "",
            "Method:",
            *[f"{index}. {step}" for index, step in enumerate(record["instructions"], start=1)],
        ]
    )
    return {
        "id": f"{record['id']}-recipe.generate",
        "task": "recipe.generate",
        "messages": [
            {
                "role": "system",
                "content": "You are Mia, MealMate's practical food assistant. Be concise, accurate and explicit when a nutrition value is an estimate. Respect allergies and dietary restrictions. Do not invent ingredients.",
            },
            {"role": "user", "content": f"Create a concise recipe for {record['name']}."},
            {"role": "assistant", "content": body[:1800]},
        ],
        "recordId": record["id"],
        "dataset_version": record.get("dataset_version"),
        "license": (record.get("provenance") or {}).get("license"),
        "license_status": (record.get("provenance") or {}).get("license_status"),
        "provenance": (record.get("provenance") or {}).get("source_type"),
        "training_eligible": False,
        "note": "Preview only. Do not train until licence and human-verification gates pass.",
    }


def export_csv(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = [
        "id", "name", "cuisine", "meal_category", "servings", "prep_time_minutes",
        "cook_time_minutes", "difficulty", "review_status", "content_checksum",
    ]
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for record in records:
            writer.writerow({field: record.get(field) for field in fields})


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default=str(DEFAULT_INPUT))
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    parser.add_argument("--min-south-african", type=int, default=20)
    parser.add_argument("--dataset-version", default=DATASET_VERSION)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--ledger", default="data/mmi/reviews/ledger.jsonl")
    parser.add_argument("--output-dir", default="data/mmi")
    args = parser.parse_args()

    if args.limit > 100:
        raise SystemExit("Phase 1 stops at 100 recipes; scaling requires approval.")
    records = select_records(read_jsonl(Path(args.input)), args.limit)
    if len(records) < args.limit:
        raise SystemExit(f"Only {len(records)} canonical records available; need {args.limit}.")
    south_african = sum(1 for record in records if record.get("cuisine") == "South African")
    if south_african < args.min_south_african:
        raise SystemExit(
            f"Only {south_african} South African recipes selected; need {args.min_south_african}."
        )

    ledger_path = Path(args.ledger)
    completed = load_ledger(ledger_path) if args.resume else {}
    reviewed: list[dict[str, Any]] = []
    for index, record in enumerate(records, start=1):
        checksum = record.get("content_checksum") or content_checksum(record)
        keys = [review_key(record, reviewer) for reviewer in REVIEWER_IDS]
        if args.resume and all(key in completed for key in keys):
            reports = {reviewer: completed[key] for reviewer, key in zip(REVIEWER_IDS, keys)}
            failed = [reviewer for reviewer, report in reports.items() if report.get("result") == "FAIL"]
            uncertain = [reviewer for reviewer, report in reports.items() if report.get("result") == "UNCERTAIN"]
            quarantine = any(report.get("quarantine") for report in reports.values())
            status = "QUARANTINED" if quarantine else "NEEDS_CORRECTION" if failed else "HUMAN_REVIEW_REQUIRED" if uncertain else "ACCEPTED"
            reviewed.append(
                {
                    "recipe_id": record["id"],
                    "recipe_checksum": checksum,
                    "status": status,
                    "reports": reports,
                    "failed_reviewers": failed,
                    "uncertain_reviewers": uncertain,
                    "machine_reviewed": True,
                    "human_verified": False,
                    "production_eligible": False,
                    "corrections": [],
                    "corrected_recipe": record,
                    "reviewed_at": now_iso(),
                }
            )
            continue
        review = review_recipe(record)
        append_ledger(ledger_path, ledger_rows(record, review, review.get("corrections")))
        reviewed.append(review)
        if index % 10 == 0:
            print(f"reviewed {index}/{len(records)}", flush=True)

    reviewed_records: list[dict[str, Any]] = []
    for record, review in zip(records, reviewed):
        updated = dict(review.get("corrected_recipe") or record)
        updated["review_status"] = review["status"]
        updated["review_summary"] = {
            "status": review["status"],
            "failed_reviewers": review["failed_reviewers"],
            "uncertain_reviewers": review["uncertain_reviewers"],
            "machine_reviewed": True,
            "human_verified": False,
            "production_eligible": False,
        }
        reviewed_records.append(updated)

    accepted = [record for record, review in zip(reviewed_records, reviewed) if review["status"] == "ACCEPTED"]
    quarantined = [record for record, review in zip(reviewed_records, reviewed) if review["status"] == "QUARANTINED"]
    needs_correction = [record for record, review in zip(reviewed_records, reviewed) if review["status"] == "NEEDS_CORRECTION"]
    human_review = [record for record, review in zip(reviewed_records, reviewed) if review["status"] == "HUMAN_REVIEW_REQUIRED"]

    output_dir = Path(args.output_dir)
    write_jsonl(output_dir / "normalized/pilot-100.jsonl", records)
    write_jsonl(output_dir / "reviews/pilot-100-reviewed.jsonl", reviewed_records)
    versioned_name = f"{args.dataset_version}-accepted.jsonl"
    write_jsonl(output_dir / "validated/pilot-100-accepted.jsonl", accepted)
    write_jsonl(output_dir / "validated" / versioned_name, accepted)
    write_jsonl(output_dir / "quarantined/pilot-100-quarantined.jsonl", quarantined)
    write_jsonl(output_dir / "reviews/pilot-100-needs-correction.jsonl", needs_correction)
    write_jsonl(output_dir / "reviews/pilot-100-human-review.jsonl", human_review)
    write_jsonl(output_dir / "training/pilot-100-sft-preview.jsonl", [sft_example(record) for record in accepted])
    write_jsonl(
        output_dir / "provenance/pilot-100.jsonl",
        [
            {
                "recipe_id": record["id"],
                "content_checksum": record.get("content_checksum"),
                **record.get("provenance", {}),
            }
            for record in records
        ],
    )
    export_csv(output_dir / "exports/pilot-100.csv", reviewed_records)
    pilot_origins: dict[str, list[dict[str, Any]]] = {
        "generated": [],
        "adapted": [],
        "public-domain": [],
        "openly-licensed": [],
    }
    for record in reviewed_records:
        provenance = record.get("provenance") or {}
        source_type = provenance.get("source_type")
        if source_type == "generated":
            pilot_origins["generated"].append(record)
        elif source_type == "adapted":
            pilot_origins["adapted"].append(record)
        elif source_type == "public-domain":
            pilot_origins["public-domain"].append(record)
        elif provenance.get("license") == "cc-by-sa":
            pilot_origins["openly-licensed"].append(record)
    for origin, origin_records in pilot_origins.items():
        write_jsonl(output_dir / f"origins/pilot-100-{origin}.jsonl", origin_records)
    def sha256_file(path: Path) -> str:
        import hashlib
        return hashlib.sha256(path.read_bytes()).hexdigest()

    summary = review_summary(reviewed)
    statuses = summary["statuses"]
    source_distribution = Counter(
        (record.get("provenance") or {}).get("source_name", "Unknown") for record in reviewed_records
    )
    license_coverage = Counter(
        (record.get("provenance") or {}).get("license_status", "unknown") for record in reviewed_records
    )
    cuisine_distribution = Counter(record.get("cuisine", "International") for record in reviewed_records)
    category_distribution = Counter(record.get("meal_category", "main") for record in reviewed_records)
    issue_counts: Counter[str] = Counter()
    if ledger_path.exists():
        for line in ledger_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            for issue in json.loads(line).get("issues", []):
                issue_counts[issue.get("code", "UNKNOWN")] += 1
    manifest = {
        "generatedAt": now_iso(),
        "datasetVersion": args.dataset_version,
        "schemaVersion": "1.0",
        "reviewVersion": REVIEW_VERSION,
        "reviewEngine": "deterministic-rules",
        "recipeTarget": 30000,
        "pilotTarget": args.limit,
        "totalRecords": len(reviewed_records),
        "distinctRecords": len({record["id"] for record in reviewed_records}),
        "importedRecords": sum(1 for record in reviewed_records if (record.get("provenance") or {}).get("source_type") != "generated"),
        "generatedRecords": sum(1 for record in reviewed_records if (record.get("provenance") or {}).get("source_type") == "generated"),
        "duplicateRecords": sum(1 for record in reviewed_records if record.get("duplicate_of")),
        "quarantinedRecords": statuses.get("QUARANTINED", 0),
        "acceptedRecords": statuses.get("ACCEPTED", 0),
        "needsCorrectionRecords": statuses.get("NEEDS_CORRECTION", 0),
        "humanReviewRecords": statuses.get("HUMAN_REVIEW_REQUIRED", 0),
        "machineReviewedRecords": len(reviewed_records),
        "humanVerifiedRecords": 0,
        "acceptedChecksum": sha256_file(output_dir / "validated" / versioned_name),
        "reviewedChecksum": sha256_file(output_dir / "reviews/pilot-100-reviewed.jsonl"),
        "ledgerRecordCount": sum(1 for line in ledger_path.read_text(encoding="utf-8").splitlines() if line.strip()) if ledger_path.exists() else 0,
        "licenses": dict(license_coverage),
        "reviewCompletion": {
            reviewer: sum(1 for review in reviewed if reviewer in review["reports"])
            for reviewer in REVIEWER_IDS
        },
        "statuses": statuses,
        "reviewerResults": summary["reviewerResults"],
        "sourceDistribution": dict(source_distribution),
        "licenseCoverage": dict(license_coverage),
        "cuisineDistribution": dict(cuisine_distribution),
        "categoryDistribution": dict(category_distribution),
        "southAfricanRecords": sum(1 for record in reviewed_records if record.get("cuisine") == "South African"),
        "pilotOriginCounts": {origin: len(origin_records) for origin, origin_records in pilot_origins.items()},
        "reviewerEngines": {reviewer: "deterministic-rules" for reviewer in REVIEWER_IDS},
        "issueCodeCounts": dict(issue_counts),
        "reviewerNotes": [
            "All five passes are deterministic code; no model judged a recipe.",
            "Structure UNCERTAIN is dominated by missing source metadata (times, servings, quantities, units), not crashes.",
            "Food-safety uses the cited USDA FSIS table and a 0.6 °C rounding tolerance for 165 °F.",
            "Raw shrimp was initially quarantined from an ingredient label; the rule now checks raw/undercooked wording in instructions only.",
            "Cross-cuisine name matches are possible regional variants, not automatic duplicates.",
            "CC BY-SA records remain licence-review-required and are not production-eligible.",
        ],
        "outputs": {
            "origins": "data/mmi/origins/pilot-100-*.jsonl",
            "reviewed": "data/mmi/reviews/pilot-100-reviewed.jsonl",
            "accepted": "data/mmi/validated/pilot-100-accepted.jsonl",
            "acceptedVersioned": f"data/mmi/validated/{versioned_name}",
            "quarantined": "data/mmi/quarantined/pilot-100-quarantined.jsonl",
            "needsCorrection": "data/mmi/reviews/pilot-100-needs-correction.jsonl",
            "humanReview": "data/mmi/reviews/pilot-100-human-review.jsonl",
            "sftPreview": "data/mmi/training/pilot-100-sft-preview.jsonl",
            "ledger": str(ledger_path),
            "csv": "data/mmi/exports/pilot-100.csv",
        },
        "limitations": [
            "Machine-reviewed only; zero human verification.",
            "CC BY-SA source text requires legal review before commercial training/distribution.",
            "The pilot is 100 recipes, not the 30,000-recipe target.",
            "No recipe is approved for production use.",
        ],
    }
    manifest_path = output_dir / "manifests/pilot-100.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"manifest": str(manifest_path), **{key: manifest[key] for key in ("totalRecords", "acceptedRecords", "needsCorrectionRecords", "humanReviewRecords", "quarantinedRecords")}}, indent=2))


if __name__ == "__main__":
    main()
