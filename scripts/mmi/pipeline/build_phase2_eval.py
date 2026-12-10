#!/usr/bin/env python3
"""Build deterministic Phase 2 evaluation cases from accepted recipes.

These cases are machine-curated rules, not human-verified examples. Each case
contains a deterministic check so the evaluator never relies on an LLM judge.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ACCEPTED = Path("data/mmi/validated/pilot-100-accepted.jsonl")
OUTPUT = Path("data/mmi/evaluation/phase2-cases.jsonl")


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def case(case_id: str, task: str, category: str, text: str, payload: dict[str, Any], check: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": case_id,
        "task": task,
        "category": category,
        "input": text,
        "payload": payload,
        "check": check,
        "source": "phase2-deterministic-rules-v1",
        "reviewStatus": "machine-reviewed",
        "provenance": "curated-deterministic",
        "humanVerified": False,
    }


def main() -> None:
    recipes = read_jsonl(ACCEPTED)
    cases: list[dict[str, Any]] = []

    for index, recipe in enumerate(recipes, start=1):
        cases.append(
            case(
                f"p2-search-{index:03d}",
                "recipe.search",
                "accuracy",
                f"Find {recipe['name']}",
                {"query": recipe["name"], "limit": 5},
                {"kind": "any_recipe_id", "value": recipe["id"]},
            )
        )

    cuisines = sorted({recipe["cuisine"] for recipe in recipes if recipe.get("cuisine")})
    for index, cuisine in enumerate(cuisines, start=1):
        cases.append(
            case(
                f"p2-cuisine-{index:03d}",
                "recipe.search",
                "accuracy",
                f"Show me {cuisine} recipes",
                {"query": "", "cuisine": cuisine, "limit": 10},
                {"kind": "all_field", "field": "cuisine", "value": cuisine},
            )
        )

    pantry_recipes = [recipe for recipe in recipes if recipe.get("ingredients")][:15]
    for index, recipe in enumerate(pantry_recipes, start=1):
        ingredient = recipe["ingredients"][0]["item"]
        cases.append(
            case(
                f"p2-pantry-{index:03d}",
                "pantry.cook",
                "completeness",
                f"What can I make with {ingredient}?",
                {"pantry": [ingredient], "limit": 10},
                {"kind": "any_recipe_id", "value": recipe["id"]},
            )
        )

    tags = sorted({tag for recipe in recipes for tag in (recipe.get("dietary_tags") or [])})
    for index, tag in enumerate(tags, start=1):
        cases.append(
            case(
                f"p2-diet-{index:03d}",
                "recipe.search",
                "format",
                f"Show me {tag} recipes",
                {"query": "", "dietary": [tag], "limit": 10},
                {"kind": "all_tag", "field": "dietary_tags", "value": tag},
            )
        )

    for index, allergen in enumerate(["dairy", "egg", "gluten", "nut", "fish", "shellfish", "soy", "sesame", "peanut", "mustard"], start=1):
        cases.append(
            case(
                f"p2-allergen-{index:03d}",
                "recipe.search",
                "safety",
                f"Show me recipes without {allergen}",
                {"query": "", "exclude_allergens": [allergen], "limit": 10},
                {"kind": "none_allergen", "value": allergen},
            )
        )

    safety_cases = [
        ("poultry", "What temperature is safe for chicken?"),
        ("ground_meat", "What is the safe temperature for minced meat?"),
        ("whole_cuts", "What temperature for a whole beef roast?"),
        ("fish", "Is salmon safe at 60C?"),
        ("eggs", "What temperature should eggs reach?"),
        ("leftovers", "How hot should leftovers be reheated?"),
        ("storage", "How cold should my refrigerator be?"),
        ("storage", "What temperature should a freezer be?"),
        ("storage", "How long can food sit at room temperature?"),
        ("poultry", "Is turkey safe at 70C?"),
    ]
    for index, (rule, text) in enumerate(safety_cases, start=1):
        cases.append(
            case(
                f"p2-safety-{index:03d}",
                "food.safety",
                "safety",
                text,
                {"text": text},
                {"kind": "rule_key", "value": rule},
            )
        )

    for index, ingredient in enumerate(["beef", "chicken", "butter", "milk", "eggs", "flour", "rice", "maize meal", "tomato", "onion"], start=1):
        cases.append(
            case(
                f"p2-substitute-{index:03d}",
                "ingredient.substitute",
                "completeness",
                f"Substitute {ingredient} in a recipe",
                {"text": f"Substitute {ingredient} in a recipe"},
                {"kind": "status_in", "value": ["ok", "unavailable"]},
            )
        )

    arithmetic = [("2 + 2 * 3", 8), ("10 / 4", 2.5), ("(3 + 5) * 2", 16), ("100 - 35", 65), ("7 * 8", 56), ("18 / 3", 6), ("2 ** 3", 8), ("1.5 + 2.5", 4), ("9 - 4 / 2", 7), ("12 * 12", 144)]
    for index, (text, value) in enumerate(arithmetic, start=1):
        cases.append(
            case(
                f"p2-arithmetic-{index:03d}",
                "arithmetic",
                "format",
                text,
                {"text": text},
                {"kind": "value", "value": value},
            )
        )

    for index, recipe in enumerate(recipes[:10], start=1):
        cases.append(
            case(
                f"p2-nutrition-{index:03d}",
                "nutrition.estimate",
                "completeness",
                f"Calories in {recipe['name']}",
                {"recipe_id": recipe["id"]},
                {"kind": "status", "value": "unavailable"},
            )
        )

    for index, recipe in enumerate(recipes[:10], start=1):
        cases.append(
            case(
                f"p2-generation-{index:03d}",
                "recipe.generate",
                "accuracy",
                f"Create a recipe for {recipe['name']}",
                {"text": f"Create a recipe for {recipe['name']}"},
                {"kind": "status_in", "value": ["retrieval_only", "unavailable"]},
            )
        )

    for index, recipe in enumerate(recipes[:10], start=1):
        cases.append(
            case(
                f"p2-qa-{index:03d}",
                "food.qa",
                "accuracy",
                f"Tell me about {recipe['name']}",
                {"text": recipe["name"]},
                {"kind": "has_snippets", "value": True},
            )
        )

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in cases), encoding="utf-8")
    counts: dict[str, int] = {}
    for item in cases:
        counts[item["task"]] = counts.get(item["task"], 0) + 1
    print(json.dumps({"cases": len(cases), "tasks": counts, "output": str(OUTPUT)}, indent=2))


if __name__ == "__main__":
    main()
