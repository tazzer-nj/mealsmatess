#!/usr/bin/env python3
"""Export human-review and licence-review packs from the pilot evidence.

This does not mark anything human-verified. It only makes the existing
uncertain records easier for a person to inspect.
"""

from __future__ import annotations

import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path("data/mmi")
HUMAN_REVIEW = ROOT / "reviews/pilot-100-human-review.jsonl"
LEDGER = ROOT / "reviews/ledger.jsonl"
REVIEW_CSV = ROOT / "reviews/pilot-100-human-review.csv"
LICENCE_CSV = ROOT / "reviews/pilot-100-licence-review.csv"
REVIEW_MD = ROOT / "reviews/pilot-100-human-review.md"


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def missing_fields(record: dict[str, Any]) -> list[str]:
    missing: list[str] = []
    for field in ("prep_time_minutes", "cook_time_minutes", "servings"):
        if record.get(field) is None:
            missing.append(field)
    if any(ingredient.get("quantity") is None for ingredient in record.get("ingredients", [])):
        missing.append("ingredient_quantity")
    if any(ingredient.get("unit") is None for ingredient in record.get("ingredients", [])):
        missing.append("ingredient_unit")
    return missing


def main() -> None:
    records = read_jsonl(HUMAN_REVIEW)
    ledger_by_recipe: dict[str, set[str]] = defaultdict(set)
    for row in read_jsonl(LEDGER):
        for issue in row.get("issues", []):
            ledger_by_recipe[row["recipe_id"]].add(issue["code"])

    review_rows: list[dict[str, Any]] = []
    for record in records:
        provenance = record.get("provenance") or {}
        review_rows.append(
            {
                "recipe_id": record["id"],
                "name": record["name"],
                "cuisine": record.get("cuisine"),
                "meal_category": record.get("meal_category"),
                "source_name": provenance.get("source_name"),
                "source_url": provenance.get("source_url") or "",
                "license": provenance.get("license"),
                "license_status": provenance.get("license_status"),
                "uncertain_reviewers": ",".join(record["review_summary"]["uncertain_reviewers"]),
                "failed_reviewers": ",".join(record["review_summary"]["failed_reviewers"]),
                "issue_codes": ",".join(sorted(ledger_by_recipe.get(record["id"], set()))),
                "missing_fields": ",".join(missing_fields(record)),
                "review_status": record["review_status"],
                "content_checksum": record.get("content_checksum"),
            }
        )
    review_rows.sort(key=lambda row: row["recipe_id"])
    REVIEW_CSV.parent.mkdir(parents=True, exist_ok=True)
    with REVIEW_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(review_rows[0].keys()))
        writer.writeheader()
        writer.writerows(review_rows)

    licence_rows = [
        row for row in review_rows if row["license_status"] == "review-required"
    ]
    with LICENCE_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=["recipe_id", "name", "source_name", "source_url", "license", "license_status"],
        )
        writer.writeheader()
        writer.writerows({key: row[key] for key in writer.fieldnames} for row in licence_rows)

    issue_counts = Counter()
    for row in review_rows:
        for code in row["issue_codes"].split(","):
            if code:
                issue_counts[code] += 1
    lines = [
        "# Pilot human-review pack",
        "",
        "This pack lists the 65 recipes that the deterministic reviewers could not accept. It does **not** mean a person has reviewed them.",
        "",
        f"- Human-review records: **{len(review_rows)}**",
        f"- Licence-review records: **{len(licence_rows)}**",
        "- Source records are CC BY-SA 4.0 and need licence review before commercial training/distribution.",
        "- Missing metadata is a source-data gap; do not invent times, servings, quantities or temperatures.",
        "",
        "## How to review",
        "",
        "1. Open the source URL in the CSV.",
        "2. Check the recipe against the listed issue codes and missing fields.",
        "3. Correct only facts supported by the source.",
        "4. Re-run the five passes after corrections.",
        "5. Record the reviewer name, date and decision in the ledger; never mark a record human-verified without a real person.",
        "",
        "## Issue counts",
        "",
        "| Code | Count |",
        "|---|---:|",
    ]
    lines.extend(f"| `{code}` | {count} |" for code, count in issue_counts.most_common())
    lines.extend(
        [
            "",
            "## Files",
            "",
            f"- `{REVIEW_CSV}`",
            f"- `{LICENCE_CSV}`",
            f"- `{HUMAN_REVIEW}`",
        ]
    )
    REVIEW_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "humanReviewRecords": len(review_rows),
                "licenceReviewRecords": len(licence_rows),
                "reviewCsv": str(REVIEW_CSV),
                "licenceCsv": str(LICENCE_CSV),
                "reviewMarkdown": str(REVIEW_MD),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
