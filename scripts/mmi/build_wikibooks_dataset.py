#!/usr/bin/env python3
"""Validate Wikibooks extracts and build reproducible SFT/eval splits.

Raw, validated and training data stay in separate files. This is a small
zero-budget experiment, not a production corpus: every record keeps its
source URL, revision and CC BY-SA licence, and the model card must disclose
that the adapter was trained on CC BY-SA text.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

SYSTEM = (
    "You are Mia, MealMate's practical food assistant. Be concise, accurate and "
    "explicit when a nutrition value is an estimate. Respect allergies and "
    "dietary restrictions. Do not invent ingredients."
)

BAD_MARKERS = (
    "used with permission",
    "all rights reserved",
    "copyright",
    "non-commercial",
)


def section(text: str, names: tuple[str, ...]) -> str:
    pattern = r"==\s*(?:" + "|".join(re.escape(name) for name in names) + r")\s*==(.*?)(?=\n==|\Z)"
    match = re.search(pattern, text, re.IGNORECASE | re.DOTALL)
    return match.group(1).strip() if match else ""


def bullets(value: str) -> list[str]:
    items = []
    for line in value.splitlines():
        line = line.strip()
        if not line or line.startswith("=="):
            continue
        line = re.sub(r"^[#*:;]+\s*", "", line)
        line = re.sub(r"\[https?://[^\]]+\]", "", line)
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            items.append(line)
    return items


def description(text: str) -> str:
    before = text.split("==Ingredients==", 1)[0]
    before = re.sub(r"__NOTOC__|__FORCETOC__", "", before)
    before = re.sub(r"\{\{[^{}]*\}\}", "", before)
    before = re.sub(r"\|[^\n]*", "", before)
    before = re.sub(r"\n{2,}", "\n", before).strip()
    return before[:600]


def split_for(record_id: str) -> str:
    bucket = int(hashlib.sha256(record_id.encode("utf-8")).hexdigest()[:8], 16) % 10
    if bucket == 0:
        return "test"
    if bucket == 1:
        return "validation"
    return "train"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", default="data/mmi/raw/wikibooks-cookbook.jsonl")
    parser.add_argument("--validated", default="data/mmi/validated/wikibooks-recipes.jsonl")
    parser.add_argument("--sft", default="data/mmi/training/sft.jsonl")
    parser.add_argument("--manifest", default="data/mmi/training/manifest.json")
    args = parser.parse_args()

    raw_rows = [json.loads(line) for line in Path(args.raw).read_text().splitlines() if line]
    validated: list[dict] = []
    rejected: list[dict] = []
    for row in raw_rows:
        text = row.get("text", "")
        lower = text.lower()
        title = row.get("title", "").removeprefix("Cookbook:").strip()
        ingredients = bullets(section(text, ("Ingredients", "Ingredient")))
        steps = bullets(section(text, ("Procedure", "Method", "Directions", "Instructions")))
        reason = None
        if len(text) < 300:
            reason = "too short"
        elif not ingredients:
            reason = "no ingredient section"
        elif len(steps) < 2:
            reason = "no procedure section"
        elif any(marker in lower for marker in BAD_MARKERS):
            reason = "incompatible source notice"
        elif not title:
            reason = "empty title"
        if reason:
            rejected.append({"id": row.get("id"), "title": title, "reason": reason})
            continue
        validated.append(
            {
                "id": row["id"],
                "title": title,
                "description": description(text),
                "ingredients": ingredients,
                "steps": steps,
                "source": row["source"],
                "provenance": "public-data",
                "validation": {
                    "status": "machine-checked",
                    "notes": "Wikibooks CC BY-SA extract; structure and source notice checked.",
                },
                "split": split_for(row["id"]),
            }
        )

    validated_path = Path(args.validated)
    validated_path.parent.mkdir(parents=True, exist_ok=True)
    validated_path.write_text(
        "".join(json.dumps(record, ensure_ascii=False) + "\n" for record in validated)
    )

    sft_path = Path(args.sft)
    sft_path.parent.mkdir(parents=True, exist_ok=True)
    with sft_path.open("w", encoding="utf-8") as handle:
        for record in validated:
            body = "\n".join(
                [
                    f"{record['title']}",
                    "",
                    "Ingredients:",
                    *[f"- {item}" for item in record["ingredients"]],
                    "",
                    "Method:",
                    *[f"{index}. {step}" for index, step in enumerate(record["steps"], start=1)],
                ]
            )
            for task, prompt, answer in (
                (
                    "recipe.generate",
                    f"Create a concise recipe for {record['title']}.",
                    body[:1800],
                ),
                (
                    "food.qa",
                    f"What is {record['title']}?",
                    (record["description"] or body)[:900],
                ),
            ):
                if len(answer) < 40:
                    continue
                handle.write(
                    json.dumps(
                        {
                            "id": f"{record['id']}-{task}",
                            "task": task,
                            "messages": [
                                {"role": "system", "content": SYSTEM},
                                {"role": "user", "content": prompt},
                                {"role": "assistant", "content": answer},
                            ],
                            "source": record["source"],
                            "license": "cc-by-sa",
                            "recordId": record["id"],
                            "split": record["split"],
                            "provenance": "public-data",
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )

    counts: dict[str, int] = {}
    for record in validated:
        counts[record["split"]] = counts.get(record["split"], 0) + 1
    sft_counts: dict[str, int] = {}
    for line in sft_path.read_text().splitlines():
        split = json.loads(line)["split"]
        sft_counts[split] = sft_counts.get(split, 0) + 1
    manifest = {
        "rawRecords": len(raw_rows),
        "validatedRecords": len(validated),
        "rejectedRecords": len(rejected),
        "splits": counts,
        "sftExamples": sft_counts,
        "source": {
            "name": "Wikibooks Cookbook",
            "license": "cc-by-sa",
            "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        },
        "rejections": rejected,
        "note": "Machine-checked only. Not human-verified for production training.",
    }
    Path(args.manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
