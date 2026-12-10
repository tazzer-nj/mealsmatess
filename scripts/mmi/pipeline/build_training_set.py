#!/usr/bin/env python3
"""Build the experimental Phase 1 SFT set from accepted pilot recipes.

Only accepted, original generated records are used. These records are
machine-reviewed, not human-verified. The output is explicitly marked
experimental and must not be presented as an approved production dataset.
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Any

ACCEPTED = Path("data/mmi/validated/pilot-100-accepted.jsonl")
OUTPUT = Path("data/mmi/training/pilot-100-sft.jsonl")
MANIFEST = Path("data/mmi/training/pilot-100-manifest.json")
SYSTEM = (
    "You are Mia, MealMate's practical food assistant. Be concise, accurate and "
    "explicit when a nutrition value is an estimate. Respect allergies and dietary "
    "restrictions. Do not invent ingredients."
)


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def split_for(record_id: str) -> str:
    bucket = int(hashlib.sha256(record_id.encode()).hexdigest()[:8], 16) % 10
    if bucket < 8:
        return "train"
    if bucket < 9:
        return "validation"
    return "test"


def example(record: dict[str, Any]) -> dict[str, Any]:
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
        "split": split_for(record["id"]),
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": f"Create a concise recipe for {record['name']}."},
            {"role": "assistant", "content": body[:1800]},
        ],
        "recordId": record["id"],
        "dataset_version": record.get("dataset_version"),
        "license": (record.get("provenance") or {}).get("license"),
        "license_status": (record.get("provenance") or {}).get("license_status"),
        "provenance": (record.get("provenance") or {}).get("source_type"),
        "training_eligible": False,
        "experimental_only": True,
        "human_verified": False,
        "note": "Experimental only: machine-reviewed, not human-verified. Do not promote.",
    }


def main() -> None:
    records = read_jsonl(ACCEPTED)
    examples = [example(record) for record in records]
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in examples),
        encoding="utf-8",
    )
    split_counts = Counter(item["split"] for item in examples)
    manifest = {
        "version": "pilot-100-v1-experimental",
        "source": "data/mmi/validated/pilot-100-accepted.jsonl",
        "records": len(records),
        "examples": len(examples),
        "splits": dict(split_counts),
        "license": "original",
        "licenseStatus": "original",
        "trainingEligible": False,
        "experimentalOnly": True,
        "humanVerified": False,
        "machineReviewed": True,
        "note": "Experimental CPU training only. No human-verification gate has passed.",
        "output": str(OUTPUT),
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
