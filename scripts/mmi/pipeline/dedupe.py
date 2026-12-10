#!/usr/bin/env python3
"""Conservative duplicate detection for the recipe corpus."""

from __future__ import annotations

import argparse
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

STOPWORDS = {"a", "an", "and", "the", "with", "of", "for", "in", "on", "to", "style", "recipe"}


def name_key(name: str) -> str:
    tokens = re.findall(r"[a-z0-9]+", name.lower())
    return " ".join(token for token in tokens if token not in STOPWORDS)


def ingredient_tokens(recipe: dict) -> set[str]:
    tokens: set[str] = set()
    for ingredient in recipe.get("ingredients", []):
        item = str(ingredient.get("item") or "").lower()
        tokens.update(token for token in re.findall(r"[a-z]+", item) if len(token) > 2)
    return tokens


def jaccard(left: set[str], right: set[str]) -> float:
    if not left and not right:
        return 1.0
    return len(left & right) / len(left | right)


def instruction_similarity(left: dict, right: dict) -> float:
    left_text = " ".join(left.get("instructions", [])).lower()
    right_text = " ".join(right.get("instructions", [])).lower()
    return SequenceMatcher(None, left_text, right_text).ratio()


def find_duplicates(records: list[dict]) -> tuple[list[dict], list[dict]]:
    """Return records annotated with duplicate metadata plus cluster summaries.

    The first record in each cluster is the canonical record. Later records are
    retained in the corpus with ``duplicate_of`` set; they are not silently
    deleted because regional variations need human review.
    """
    canonical: list[dict] = []
    annotated_records: list[dict] = []
    clusters: list[dict] = []
    for record in sorted(records, key=lambda item: str(item.get("id"))):
        duplicate_of = None
        duplicate_reason = None
        duplicate_score = 0.0
        possible_duplicate_of = None
        possible_duplicate_reason = None
        key = name_key(str(record.get("name") or ""))
        for candidate in canonical:
            candidate_key = name_key(str(candidate.get("name") or ""))
            same_cuisine = record.get("cuisine") == candidate.get("cuisine")
            name_score = SequenceMatcher(None, key, candidate_key).ratio()
            ingredient_score = jaccard(ingredient_tokens(record), ingredient_tokens(candidate))
            step_score = instruction_similarity(record, candidate)
            if key and key == candidate_key:
                if same_cuisine:
                    duplicate_of = candidate["id"]
                    duplicate_reason = "normalized-name"
                    duplicate_score = 1.0
                    break
                possible_duplicate_of = candidate["id"]
                possible_duplicate_reason = "cross-cuisine-name-match"
                possible_duplicate_score = 1.0
            if same_cuisine and name_score >= 0.94 and ingredient_score >= 0.75 and step_score >= 0.80:
                duplicate_of = candidate["id"]
                duplicate_reason = "near-duplicate"
                duplicate_score = round((name_score + ingredient_score + step_score) / 3, 4)
                break
            if same_cuisine and ingredient_score >= 0.92 and step_score >= 0.92:
                duplicate_of = candidate["id"]
                duplicate_reason = "ingredient-and-method"
                duplicate_score = round((ingredient_score + step_score) / 2, 4)
                break
        annotated = dict(record)
        annotated["possible_duplicate_of"] = possible_duplicate_of
        annotated["possible_duplicate_reason"] = possible_duplicate_reason
        annotated["possible_duplicate_score"] = possible_duplicate_score if possible_duplicate_of else 0.0
        if duplicate_of:
            annotated["duplicate_of"] = duplicate_of
            annotated["duplicate_reason"] = duplicate_reason
            annotated["duplicate_score"] = duplicate_score
            for cluster in clusters:
                if cluster["canonical_id"] == duplicate_of:
                    cluster["member_ids"].append(record["id"])
                    break
            else:
                clusters.append(
                    {
                        "canonical_id": duplicate_of,
                        "member_ids": [record["id"]],
                        "reason": duplicate_reason,
                        "score": duplicate_score,
                    }
                )
        else:
            annotated["duplicate_of"] = None
            annotated["duplicate_reason"] = None
            annotated["duplicate_score"] = 0.0
            canonical.append(annotated)
        annotated_records.append(annotated)
    return annotated_records, clusters


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="data/mmi/normalized/recipes.jsonl")
    parser.add_argument("--output", default="data/mmi/normalized/recipes-deduped.jsonl")
    parser.add_argument("--clusters", default="data/mmi/normalized/duplicate-clusters.json")
    args = parser.parse_args()
    records = [json.loads(line) for line in Path(args.input).read_text(encoding="utf-8").splitlines() if line]
    annotated, clusters = find_duplicates(records)
    Path(args.output).write_text(
        "".join(json.dumps(record, ensure_ascii=False) + "\n" for record in annotated),
        encoding="utf-8",
    )
    Path(args.clusters).write_text(json.dumps(clusters, indent=2) + "\n", encoding="utf-8")
    duplicates = sum(1 for record in annotated if record.get("duplicate_of"))
    print(json.dumps({"records": len(annotated), "clusters": len(clusters), "duplicates": duplicates}, indent=2))


if __name__ == "__main__":
    main()
