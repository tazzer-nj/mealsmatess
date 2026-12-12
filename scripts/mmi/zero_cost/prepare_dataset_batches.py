#!/usr/bin/env python3
"""Validate, deduplicate and shard MMI SFT data for free notebook GPUs.

The split is deterministic, so rerunning after a disconnect produces the same
shards. Building from scratch is intentional: it avoids half-written state and
duplicate rows. Training checkpoints, not dataset shards, carry resume state.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROLES = {"system", "user", "assistant"}


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def record_key(record: dict) -> str:
    messages = record.get("messages") or []
    user = next((m.get("content", "") for m in messages if m.get("role") == "user"), "")
    assistant = next(
        (m.get("content", "") for m in messages if m.get("role") == "assistant"), ""
    )
    return hashlib.sha256(f"{normalize(user)}\n{normalize(assistant)}".encode()).hexdigest()


def split_for(group_key: str, seed: int, val_fraction: float, test_fraction: float) -> str:
    bucket = int(hashlib.sha256(f"{seed}:{group_key}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    if bucket < test_fraction:
        return "test"
    if bucket < test_fraction + val_fraction:
        return "validation"
    return "train"


def group_key(record: dict) -> str:
    if record.get("recordId"):
        return str(record["recordId"])
    source = record.get("source")
    if isinstance(source, dict) and source.get("url"):
        return str(source["url"])
    return str(record.get("id", "")).rsplit("-", 1)[0]


def validate(record: dict) -> list[str]:
    problems = []
    if not isinstance(record.get("id"), str) or not record["id"].strip():
        problems.append("missing id")
    messages = record.get("messages")
    if not isinstance(messages, list) or len(messages) < 2:
        problems.append("messages must contain at least user and assistant")
        return problems
    roles = [message.get("role") for message in messages if isinstance(message, dict)]
    if any(role not in ROLES for role in roles):
        problems.append("unknown message role")
    if "user" not in roles or "assistant" not in roles:
        problems.append("missing user or assistant message")
    for message in messages:
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            problems.append("empty message content")
            break
        if len(content) > 32_000:
            problems.append("message content exceeds 32000 characters")
            break
    return problems


def checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--input",
        nargs="+",
        default=["data/mmi/training/sft.jsonl"],
        help="One or more JSONL files with id/messages records.",
    )
    parser.add_argument("--output-dir", default="artifacts/mmi/dataset-batches")
    parser.add_argument("--shard-size", type=int, default=500)
    parser.add_argument("--val-fraction", type=float, default=0.05)
    parser.add_argument("--test-fraction", type=float, default=0.05)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--max-records", type=int, default=0)
    args = parser.parse_args()

    if args.shard_size <= 0:
        raise SystemExit("--shard-size must be positive")
    if args.val_fraction < 0 or args.test_fraction < 0:
        raise SystemExit("split fractions must be non-negative")
    if args.val_fraction + args.test_fraction >= 1:
        raise SystemExit("validation plus test fraction must be below 1")

    seen: set[str] = set()
    records: list[dict] = []
    duplicate_count = 0
    input_count = 0
    invalid: list[dict] = []
    source_files = []

    for raw_path in args.input:
        path = Path(raw_path)
        if not path.exists():
            raise SystemExit(f"Input not found: {path}")
        source_files.append({"path": str(path), "sha256": checksum(path)})
        for line_number, line in enumerate(path.read_text().splitlines(), start=1):
            if not line.strip():
                continue
            input_count += 1
            try:
                record = json.loads(line)
            except json.JSONDecodeError as error:
                invalid.append({"file": str(path), "line": line_number, "reason": str(error)})
                continue
            problems = validate(record)
            if problems:
                invalid.append(
                    {"file": str(path), "line": line_number, "id": record.get("id"), "reasons": problems}
                )
                continue
            key = record_key(record)
            if key in seen:
                duplicate_count += 1
                continue
            seen.add(key)
            record["_dedupeKey"] = key
            records.append(record)
            if args.max_records and len(records) >= args.max_records:
                break
        if args.max_records and len(records) >= args.max_records:
            break

    if not records:
        raise SystemExit("No valid records found.")

    grouped: dict[str, list[dict]] = {"train": [], "validation": [], "test": []}
    groups: dict[str, list[dict]] = {}
    for record in records:
        groups.setdefault(group_key(record), []).append(record)

    group_splits: dict[str, str] = {}
    for key, group in groups.items():
        existing = {str(record.get("split")) for record in group if record.get("split") in grouped}
        split = next(iter(existing)) if len(existing) == 1 else split_for(
            key, args.seed, args.val_fraction, args.test_fraction
        )
        group_splits[key] = split
        for record in group:
            record["split"] = split
            grouped[split].append(record)

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    shards = []
    for split in ("train", "validation", "test"):
        for index in range(0, len(grouped[split]), args.shard_size):
            chunk = grouped[split][index : index + args.shard_size]
            path = output_dir / f"{split}-{index // args.shard_size:05d}.jsonl"
            with path.open("w") as handle:
                for record in chunk:
                    clean = {key: value for key, value in record.items() if key != "_dedupeKey"}
                    handle.write(json.dumps(clean, ensure_ascii=False) + "\n")
            shards.append(
                {
                    "split": split,
                    "path": str(path),
                    "records": len(chunk),
                    "sha256": checksum(path),
                }
            )

    manifest = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "seed": args.seed,
        "shardSize": args.shard_size,
        "validationFraction": args.val_fraction,
        "testFraction": args.test_fraction,
        "sourceFiles": source_files,
        "groupKey": "recordId, then source.url, then id prefix",
        "counts": {
            "inputRecords": input_count,
            "accepted": len(records),
            "duplicatesRemoved": duplicate_count,
            "invalid": len(invalid),
            "groups": len(groups),
            "groupsSpanningSplits": 0,
            **{split: len(grouped[split]) for split in grouped},
        },
        "shards": shards,
        "invalid": invalid[:100],
        "note": "Deterministic group split. Existing split values are preserved; groups without a split are hashed. Rerun after a disconnect; training checkpoints carry resume state.",
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["counts"], indent=2))
    print(f"Manifest: {manifest_path}")


if __name__ == "__main__":
    main()
