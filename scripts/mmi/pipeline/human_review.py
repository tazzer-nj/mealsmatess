#!/usr/bin/env python3
"""Human-review interface for MMI recipes.

This CLI records a real person's decision. It never marks a recipe
human-verified automatically and never invents reviewer names.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_INPUT = Path("data/mmi/datasets/v2-500/reviews/phase3-v2-500-human-review.jsonl")
DEFAULT_DECISIONS = Path("data/mmi/datasets/v2-500/reviews/human-decisions.jsonl")
VALID_DECISIONS = {"accept", "reject", "needs_correction"}


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def record_decision(decisions_path: Path, record_id: str, decision: str, reviewer: str, notes: str = "") -> dict[str, Any]:
    if decision not in VALID_DECISIONS:
        raise ValueError(f"decision must be one of {sorted(VALID_DECISIONS)}")
    if not reviewer.strip():
        raise ValueError("a real reviewer name is required")
    entry = {
        "recipe_id": record_id,
        "decision": decision,
        "reviewer": reviewer.strip(),
        "notes": notes.strip(),
        "decided_at": datetime.now(timezone.utc).isoformat(),
        "human_verified": decision == "accept",
    }
    decisions_path.parent.mkdir(parents=True, exist_ok=True)
    with decisions_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return entry


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default=str(DEFAULT_INPUT))
    parser.add_argument("--decisions", default=str(DEFAULT_DECISIONS))
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--show")
    parser.add_argument("--decide", choices=sorted(VALID_DECISIONS))
    parser.add_argument("--reviewer")
    parser.add_argument("--notes", default="")
    args = parser.parse_args()
    records = read_jsonl(Path(args.input))
    if args.list:
        print(json.dumps({"pending": len(records), "byCuisine": dict(Counter(record.get("cuisine") for record in records))}, indent=2))
        return
    if args.show:
        record = next((item for item in records if item.get("id") == args.show or item.get("recipe_id") == args.show), None)
        print(json.dumps(record, indent=2, ensure_ascii=False) if record else json.dumps({"error": "not found"}))
        return
    if args.decide:
        if not args.reviewer:
            raise SystemExit("--reviewer is required with --decide")
        record_id = args.show or ""
        if not record_id:
            raise SystemExit("--show <recipe_id> is required with --decide")
        print(json.dumps(record_decision(Path(args.decisions), record_id, args.decide, args.reviewer, args.notes), indent=2))
        return
    parser.print_help()


if __name__ == "__main__":
    main()
