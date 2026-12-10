#!/usr/bin/env python3
"""Phase 3 controlled expansion to 500 distinct reviewed recipes."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from reviewers import (
    REVIEWER_IDS,
    REVIEW_VERSION,
    append_ledger,
    ledger_rows,
    load_ledger,
    review_key,
    review_recipe,
    review_summary,
)
from schema import now_iso

DEFAULT_INPUT = Path("data/mmi/datasets/v2-500/normalized/recipes-deduped.jsonl")
DEFAULT_OUTPUT = Path("data/mmi/datasets/v2-500")


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def write_jsonl(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records), encoding="utf-8")


def select_diverse(records: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    canonical = [record for record in records if not record.get("duplicate_of")]
    generated = [record for record in canonical if (record.get("provenance") or {}).get("source_type") == "generated"]
    public = [record for record in canonical if record not in generated]
    buckets: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for record in public:
        buckets[(record.get("cuisine") or "International", record.get("meal_category") or "main")].append(record)
    for bucket in buckets.values():
        bucket.sort(key=lambda record: str(record["id"]))
    selected = list(generated)
    keys = sorted(buckets)
    while len(selected) < limit and any(buckets[key] for key in keys):
        for key in keys:
            if buckets[key] and len(selected) < limit:
                selected.append(buckets[key].pop(0))
    return selected


def export_csv(path: Path, records: list[dict[str, Any]]) -> None:
    fields = ["id", "name", "cuisine", "meal_category", "servings", "prep_time_minutes", "cook_time_minutes", "difficulty", "review_status", "content_checksum"]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows({field: record.get(field) for field in fields} for record in records)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default=str(DEFAULT_INPUT))
    parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT))
    parser.add_argument("--limit", type=int, default=500)
    parser.add_argument("--dataset-version", default="phase3-v2-500")
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    if args.limit > 500:
        raise SystemExit("Phase 3 expansion is gated at 500 in this run.")

    output = Path(args.output_dir)
    records = select_diverse(read_jsonl(Path(args.input)), args.limit)
    if len(records) < args.limit:
        raise SystemExit(f"Only {len(records)} distinct records available; need {args.limit}.")
    ledger_path = output / "reviews/ledger.jsonl"
    completed = load_ledger(ledger_path) if args.resume else {}
    reviewed: list[dict[str, Any]] = []
    for index, record in enumerate(records, start=1):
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
                    "recipe_checksum": record.get("content_checksum"),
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
        if index % 50 == 0:
            print(f"reviewed {index}/{len(records)}", flush=True)

    reviewed_records: list[dict[str, Any]] = []
    for record, review in zip(records, reviewed):
        updated = dict(review.get("corrected_recipe") or record)
        updated["dataset_version"] = args.dataset_version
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

    by_status = {status: [record for record, review in zip(reviewed_records, reviewed) if review["status"] == status] for status in ("ACCEPTED", "HUMAN_REVIEW_REQUIRED", "NEEDS_CORRECTION", "QUARANTINED")}
    write_jsonl(output / "normalized/phase3-v2-500.jsonl", records)
    write_jsonl(output / "reviews/phase3-v2-500-reviewed.jsonl", reviewed_records)
    write_jsonl(output / "validated/phase3-v2-500-accepted.jsonl", by_status["ACCEPTED"])
    write_jsonl(output / "reviews/phase3-v2-500-human-review.jsonl", by_status["HUMAN_REVIEW_REQUIRED"])
    write_jsonl(output / "reviews/phase3-v2-500-needs-correction.jsonl", by_status["NEEDS_CORRECTION"])
    write_jsonl(output / "quarantined/phase3-v2-500-quarantined.jsonl", by_status["QUARANTINED"])
    export_csv(output / "exports/phase3-v2-500.csv", reviewed_records)
    write_jsonl(
        output / "provenance/phase3-v2-500.jsonl",
        [{"recipe_id": record["id"], "content_checksum": record.get("content_checksum"), **(record.get("provenance") or {})} for record in records],
    )

    summary = review_summary(reviewed)
    completion = {reviewer: sum(1 for review in reviewed if reviewer in review["reports"]) for reviewer in REVIEWER_IDS}
    issue_counts: Counter[str] = Counter()
    for line in ledger_path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            for issue in json.loads(line).get("issues", []):
                issue_counts[issue.get("code", "UNKNOWN")] += 1
    manifest = {
        "generatedAt": now_iso(),
        "datasetVersion": args.dataset_version,
        "schemaVersion": "1.0",
        "reviewVersion": REVIEW_VERSION,
        "reviewEngine": "deterministic-rules",
        "targetRecords": 30000,
        "expansionStage": 500,
        "totalRecords": len(reviewed_records),
        "distinctRecords": len({record["id"] for record in reviewed_records}),
        "generatedRecords": sum(1 for record in reviewed_records if (record.get("provenance") or {}).get("source_type") == "generated"),
        "importedRecords": sum(1 for record in reviewed_records if (record.get("provenance") or {}).get("source_type") != "generated"),
        "duplicateRecords": sum(1 for record in reviewed_records if record.get("duplicate_of")),
        "acceptedRecords": len(by_status["ACCEPTED"]),
        "humanReviewRecords": len(by_status["HUMAN_REVIEW_REQUIRED"]),
        "needsCorrectionRecords": len(by_status["NEEDS_CORRECTION"]),
        "quarantinedRecords": len(by_status["QUARANTINED"]),
        "humanVerifiedRecords": 0,
        "reviewCompletion": completion,
        "statuses": summary["statuses"],
        "reviewerResults": summary["reviewerResults"],
        "issueCodeCounts": dict(issue_counts),
        "sourceDistribution": dict(Counter((record.get("provenance") or {}).get("source_name", "Unknown") for record in reviewed_records)),
        "cuisineDistribution": dict(Counter(record.get("cuisine", "International") for record in reviewed_records)),
        "categoryDistribution": dict(Counter(record.get("meal_category", "main") for record in reviewed_records)),
        "licenseCoverage": dict(Counter((record.get("provenance") or {}).get("license_status", "unknown") for record in reviewed_records)),
        "acceptedChecksum": sha256_file(output / "validated/phase3-v2-500-accepted.jsonl"),
        "reviewedChecksum": sha256_file(output / "reviews/phase3-v2-500-reviewed.jsonl"),
        "ledgerRecordCount": sum(1 for line in ledger_path.read_text(encoding="utf-8").splitlines() if line.strip()),
    }
    manifest_path = output / "manifests/phase3-v2-500.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
