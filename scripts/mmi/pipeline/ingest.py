#!/usr/bin/env python3
"""Turn attributable raw recipe extracts into the MMI recipe schema."""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from schema import (
    DATASET_VERSION,
    infer_cuisine,
    infer_description,
    infer_dietary_tags,
    infer_allergens,
    infer_difficulty,
    infer_equipment,
    infer_meal_category,
    normalise_recipe,
    now_iso,
    parse_ingredient,
    parse_minutes,
    parse_servings,
    parse_steps,
)

BAD_MARKERS = ("used with permission", "all rights reserved", "copyright", "non-commercial")

CUISINE_NAMES = {
    "albanian": "Albanian",
    "algerian": "Algerian",
    "american": "American",
    "british": "British",
    "caribbean": "Caribbean",
    "chinese": "Chinese",
    "ethiopian": "Ethiopian",
    "french": "French",
    "ghanaian": "Ghanaian",
    "indian": "Indian",
    "italian": "Italian",
    "japanese": "Japanese",
    "kenyan": "Kenyan",
    "korean": "Korean",
    "mediterranean": "Mediterranean",
    "mexican": "Mexican",
    "middle eastern": "Middle Eastern",
    "united kingdom": "British",
    "japan": "Japanese",
    "china": "Chinese",
    "korea": "Korean",
    "italy": "Italian",
    "france": "French",
    "mexico": "Mexican",
    "india": "Indian",
    "brazil": "Brazilian",
    "nigerian": "Nigerian",
    "south african": "South African",
    "brazilian": "Brazilian",
}


def section(text: str, names: tuple[str, ...]) -> str:
    pattern = r"==\s*(?:" + "|".join(re.escape(name) for name in names) + r")\s*==(.*?)(?=\n==|\Z)"
    match = re.search(pattern, text, re.IGNORECASE | re.DOTALL)
    return match.group(1).strip() if match else ""


def bullet_lines(value: str) -> list[str]:
    items: list[str] = []
    for line in value.splitlines():
        line = line.strip()
        if not line or line.startswith(("==", "{|", "|-", "|}", "!")) or line.endswith(":"):
            continue
        if "class=" in line or line.startswith("|"):
            continue
        line = re.sub(r"^[#*:;]+\s*", "", line)
        line = re.sub(r"\[https?://[^\]]+\]", "", line)
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            items.append(line)
    return items


def cuisine_from_text(title: str, text: str) -> str:
    match = re.search(r"Cuisine of ([A-Za-z ]+)", text, re.IGNORECASE)
    if match:
        key = match.group(1).strip().lower()
        if key in CUISINE_NAMES:
            return CUISINE_NAMES[key]
    return infer_cuisine(title, text)


def section_minutes(text: str, labels: tuple[str, ...]) -> float | None:
    for label in labels:
        match = re.search(rf"{label}[^.\n]{{0,100}}", text, re.IGNORECASE)
        if match:
            value = parse_minutes(match.group(0))
            if value is not None:
                return value
    return None


def parse_source(raw: dict) -> dict:
    source = raw.get("source") or {}
    license_name = str(source.get("license") or "unknown")
    return {
        "source_type": "public-data",
        "source_name": source.get("name") or "Unknown",
        "source_url": source.get("url") or "",
        "license": license_name,
        "license_url": source.get("licenseUrl") or "",
        "license_status": "review-required" if license_name == "cc-by-sa" else "unverified",
        "retrieved_at": source.get("retrievedAt") or now_iso(),
        "revision_id": source.get("revisionId"),
        "revision_timestamp": source.get("revisionTimestamp"),
        "checksum_sha256": source.get("checksumSha256"),
    }


def ingest_record(raw: dict) -> tuple[dict | None, str | None]:
    text = str(raw.get("text") or "")
    lower = text.lower()
    title = str(raw.get("title") or "").removeprefix("Cookbook:").strip()
    if len(text) < 300:
        return None, "too short"
    if not title:
        return None, "empty title"
    if any(marker in lower for marker in BAD_MARKERS):
        return None, "incompatible source notice"

    ingredients = bullet_lines(section(text, ("Ingredients", "Ingredient")))
    brief = section(text, ("Procedure (brief)", "Procedure brief"))
    procedure = brief if len(parse_steps(brief)) >= 2 else section(
        text, ("Procedure", "Method", "Directions", "Instructions")
    )
    steps = parse_steps(procedure)
    if not ingredients:
        return None, "no ingredient section"
    if len(steps) < 2:
        return None, "no usable procedure section"

    parsed_ingredients = [parse_ingredient(item) for item in ingredients]
    parsed_ingredients = [item for item in parsed_ingredients if item.get("item")]
    quantified = [item for item in parsed_ingredients if item.get("quantity") is not None]
    if len(parsed_ingredients) < 2:
        return None, "too few usable ingredients"
    if len(quantified) < 2:
        return None, "too few quantified ingredients"

    description = infer_description(text, title)
    servings = parse_servings(text)
    prep = section_minutes(text, ("prep(?:aration)?(?:\\s*time)?",))
    cook = section_minutes(text, ("cook(?:ing)?(?:\\s*time)?", "bake", "roast", "simmer", "fry"))
    category = infer_meal_category(title, description)
    cuisine = cuisine_from_text(title, text[:1600])
    record = {
        "id": str(raw.get("id") or f"wikibooks-{title}"),
        "name": title,
        "description": description,
        "cuisine": cuisine,
        "meal_category": category,
        "servings": servings,
        "prep_time_minutes": prep,
        "cook_time_minutes": cook,
        "difficulty": infer_difficulty(steps, parsed_ingredients),
        "ingredients": parsed_ingredients,
        "instructions": steps,
        "equipment": infer_equipment(steps),
        "dietary_tags": infer_dietary_tags(parsed_ingredients),
        "allergens": infer_allergens(parsed_ingredients),
        "nutrition": {"status": "unavailable", "source": None},
        "cost": {"status": "unavailable", "currency": "ZAR"},
        "storage": None,
        "reheating": None,
        "substitutions": [],
        "provenance": parse_source(raw),
        "dataset_version": DATASET_VERSION,
        "created_at": (raw.get("source") or {}).get("retrievedAt") or now_iso(),
        "review_status": "pending",
    }
    return normalise_recipe(record), None


def ingest(raw_paths: list[Path], normalized_path: Path, rejected_path: Path) -> dict:
    seen: set[str] = set()
    records: list[dict] = []
    rejected: list[dict] = []
    for raw_path in raw_paths:
        for line in raw_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            raw = json.loads(line)
            record, reason = ingest_record(raw)
            if reason or record is None:
                rejected.append({"id": raw.get("id"), "title": raw.get("title"), "reason": reason})
                continue
            if record["id"] in seen:
                rejected.append({"id": record["id"], "title": record["name"], "reason": "duplicate source id"})
                continue
            seen.add(record["id"])
            records.append(record)

    normalized_path.parent.mkdir(parents=True, exist_ok=True)
    normalized_path.write_text(
        "".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records),
        encoding="utf-8",
    )
    rejected_path.parent.mkdir(parents=True, exist_ok=True)
    rejected_path.write_text(
        "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rejected),
        encoding="utf-8",
    )
    return {
        "rawFiles": [str(path) for path in raw_paths],
        "rawRecords": len(records) + len(rejected),
        "normalizedRecords": len(records),
        "rejectedRecords": len(rejected),
        "rejections": rejected,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", nargs="+", default=["data/mmi/raw/wikibooks-cookbook.jsonl"])
    parser.add_argument("--normalized", default="data/mmi/normalized/recipes.jsonl")
    parser.add_argument("--rejected", default="data/mmi/normalized/rejected.jsonl")
    args = parser.parse_args()
    result = ingest([Path(path) for path in args.raw], Path(args.normalized), Path(args.rejected))
    print(json.dumps(result, indent=2)[:4000])


if __name__ == "__main__":
    main()
