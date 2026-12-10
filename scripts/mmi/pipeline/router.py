#!/usr/bin/env python3
"""Central deterministic MMI router.

The router sends a task to code that can do it reliably. It never calls an
unapproved model. If no approved generator exists, recipe generation returns
retrieval candidates and an explicit unavailable status instead of inventing
a recipe.
"""

from __future__ import annotations

import ast
import json
import operator
import re
import time
from pathlib import Path
from typing import Any

try:
    from .retrieval import DEFAULT_ACCEPTED, RecipeRetrieval, build_index, read_jsonl
except ImportError:  # direct script/test import
    from retrieval import DEFAULT_ACCEPTED, RecipeRetrieval, build_index, read_jsonl

SAFETY_REFERENCE = Path("data/mmi/reference/food-safety.json")
ARITHMETIC = re.compile(r"^[\d\s+\-*/().%]+$")
TASK_ALIASES = {
    "recipe.search": "recipe.search",
    "recipe.generate": "recipe.generate",
    "ingredient.substitute": "ingredient.substitute",
    "pantry.cook": "pantry.cook",
    "nutrition.estimate": "nutrition.estimate",
    "allergen.check": "allergen.check",
    "food.safety": "food.safety",
    "food.qa": "food.qa",
    "arithmetic": "arithmetic",
    "meal.plan": "meal.plan",
}


def _safe_arithmetic(expression: str) -> float:
    operators = {
        ast.Add: operator.add,
        ast.Sub: operator.sub,
        ast.Mult: operator.mul,
        ast.Div: operator.truediv,
        ast.Pow: operator.pow,
        ast.USub: operator.neg,
        ast.UAdd: operator.pos,
        ast.Mod: operator.mod,
    }

    def evaluate(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in operators:
            return operators[type(node.op)](evaluate(node.left), evaluate(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in operators:
            return operators[type(node.op)](evaluate(node.operand))
        raise ValueError("Unsupported arithmetic expression")

    return evaluate(ast.parse(expression, mode="eval"))


class MmiRouter:
    def __init__(self, db_path: Path | None = None):
        self.db_path = db_path or Path("data/mmi/retrieval/recipes.sqlite")
        if not self.db_path.exists():
            build_index(read_jsonl(DEFAULT_ACCEPTED), self.db_path)
        self.retrieval = RecipeRetrieval(self.db_path)

    def classify(self, text: str) -> str:
        lower = text.lower().strip()
        if ARITHMETIC.match(lower) and any(char.isdigit() for char in lower):
            return "arithmetic"
        if any(word in lower for word in ("substitute", "replace", "swap")):
            return "ingredient.substitute"
        if any(word in lower for word in ("what can i make", "pantry", "using what i have")):
            return "pantry.cook"
        if "allerg" in lower:
            return "allergen.check"
        if any(word in lower for word in ("food safety", "safe to eat", "safe at", "internal temperature", "temperature", "leftover", "undercooked")):
            return "food.safety"
        if any(word in lower for word in ("calorie", "nutrition", "protein", "carb", "fat")):
            return "nutrition.estimate"
        if any(word in lower for word in ("meal plan", "weekly plan", "plan meals")):
            return "meal.plan"
        if any(word in lower for word in ("create a recipe", "generate a recipe", "recipe for", "make a recipe")):
            return "recipe.generate"
        if any(word in lower for word in ("search", "find", "show me", "recipes with", "recipes for")):
            return "recipe.search"
        return "food.qa"

    def route(self, task: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        task = TASK_ALIASES.get(task, task)
        payload = payload or {}
        started = time.perf_counter()
        try:
            result = self._execute(task, payload)
        except Exception as error:  # keep the API contract structured
            result = {
                "status": "error",
                "engine": "deterministic",
                "data": None,
                "citations": [],
                "warnings": [f"{type(error).__name__}: {error}"],
            }
        result.update({"task": task, "latency_ms": round((time.perf_counter() - started) * 1000, 2)})
        return result

    def answer(self, text: str) -> dict[str, Any]:
        task = self.classify(text)
        return self.route(task, {"text": text})

    def _execute(self, task: str, payload: dict[str, Any]) -> dict[str, Any]:
        if task == "arithmetic":
            value = _safe_arithmetic(str(payload.get("text", "0")).replace("%", "/100"))
            return {"status": "ok", "engine": "deterministic", "data": {"value": value}, "citations": [], "warnings": []}
        if task == "recipe.search":
            return self._search(payload)
        if task == "recipe.generate":
            return self._generate(payload)
        if task == "ingredient.substitute":
            return self._substitute(payload)
        if task == "pantry.cook":
            return self._pantry(payload)
        if task == "nutrition.estimate":
            return self._nutrition(payload)
        if task == "allergen.check":
            return self._allergens(payload)
        if task == "food.safety":
            return self._safety(payload)
        if task == "meal.plan":
            return self._meal_plan(payload)
        if task == "food.qa":
            return self._food_qa(payload)
        return {
            "status": "unsupported",
            "engine": "deterministic",
            "data": None,
            "citations": [],
            "warnings": [f"No deterministic handler for {task}"],
        }

    def _search(self, payload: dict[str, Any]) -> dict[str, Any]:
        result = self.retrieval.search(
            query=payload.get("query") or payload.get("text"),
            cuisine=payload.get("cuisine"),
            meal_category=payload.get("meal_category"),
            dietary=payload.get("dietary"),
            exclude_allergens=payload.get("exclude_allergens"),
            max_cook_time=payload.get("max_cook_time"),
            difficulty=payload.get("difficulty"),
            pantry=payload.get("pantry"),
            budget_max=payload.get("budget_max"),
            limit=int(payload.get("limit", 10)),
            offset=int(payload.get("offset", 0)),
        )
        return {
            "status": "ok" if result["results"] else "not_found",
            "engine": "retrieval",
            "data": result,
            "citations": [item["source_url"] for item in result["results"] if item.get("source_url")],
            "warnings": [] if result["results"] else ["No accepted recipe matched the deterministic filters."],
        }

    def _generate(self, payload: dict[str, Any]) -> dict[str, Any]:
        text = str(payload.get("text", ""))
        query = re.sub(r"(?i)^(create|generate|make)\s+(a\s+)?recipe\s+(for|with)\s+", "", text).strip(" .?!")
        result = self.retrieval.search(query=query, limit=5)
        if result["results"]:
            return {
                "status": "retrieval_only",
                "engine": "retrieval",
                "data": {
                    "message": "No approved generator is available. Returning accepted source recipes instead of inventing one.",
                    "candidates": result["results"],
                },
                "citations": [item["source_url"] for item in result["results"] if item.get("source_url")],
                "warnings": ["Generated recipe fallback is disabled until an approved model passes the release gate."],
            }
        return {
            "status": "unavailable",
            "engine": "retrieval",
            "data": {"message": "No approved recipe or generator is available for this request.", "candidates": []},
            "citations": [],
            "warnings": ["No approved model is available; no recipe was invented."],
        }

    def _substitute(self, payload: dict[str, Any]) -> dict[str, Any]:
        text = str(payload.get("text", ""))
        ingredient = str(payload.get("ingredient") or "")
        if not ingredient:
            match = re.search(r"(?:substitute|replace|swap)\s+(?:for\s+)?(.+?)(?:\s+(?:with|for|in)\s|$)", text, re.IGNORECASE)
            ingredient = (match.group(1) if match else text).strip(" .?!")
        matches = self.retrieval.search(query=ingredient, limit=10)["results"]
        suggestions: list[dict[str, str]] = []
        for recipe in matches:
            for substitution in recipe.get("substitutions", []) or []:
                suggestions.append({"ingredient": ingredient, "suggestion": substitution, "source": recipe["id"]})
        if not suggestions:
            return {
                "status": "unavailable",
                "engine": "deterministic",
                "data": {"ingredient": ingredient, "suggestions": []},
                "citations": [],
                "warnings": ["No source-backed substitution found; no substitution was invented."],
            }
        return {
            "status": "ok",
            "engine": "deterministic",
            "data": {"ingredient": ingredient, "suggestions": suggestions},
            "citations": [item["source_url"] for item in matches if item.get("source_url")],
            "warnings": ["Substitutions are source-backed suggestions, not allergy guarantees."],
        }

    def _pantry(self, payload: dict[str, Any]) -> dict[str, Any]:
        pantry = payload.get("pantry") or []
        if not pantry:
            text = str(payload.get("text", ""))
            pantry = [part.strip() for part in re.split(r",| and ", text) if part.strip()]
        strict = self.retrieval.search(pantry=pantry, limit=int(payload.get("limit", 10)))
        if strict["results"]:
            return {
                "status": "ok",
                "engine": "retrieval",
                "data": strict,
                "citations": [item["source_url"] for item in strict["results"] if item.get("source_url")],
                "warnings": [],
            }
        relaxed = self.retrieval.search(query=" ".join(pantry), limit=int(payload.get("limit", 10)))
        return {
            "status": "ok" if relaxed["results"] else "not_found",
            "engine": "retrieval",
            "data": relaxed,
            "citations": [item["source_url"] for item in relaxed["results"] if item.get("source_url")],
            "warnings": ["No recipe used every pantry item; results use a relaxed text match."] if relaxed["results"] else ["No accepted recipe matched."],
        }

    def _recipe_for(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        recipe_id = payload.get("recipe_id")
        if recipe_id:
            return self.retrieval.get(str(recipe_id))
        text = str(payload.get("text", ""))
        results = self.retrieval.search(query=text, limit=1)["results"]
        return results[0] if results else None

    def _nutrition(self, payload: dict[str, Any]) -> dict[str, Any]:
        recipe = self._recipe_for(payload)
        if not recipe:
            return {"status": "not_found", "engine": "deterministic", "data": None, "citations": [], "warnings": ["No accepted recipe matched."]}
        nutrition = recipe.get("nutrition") or {"status": "unavailable"}
        return {
            "status": "ok" if nutrition.get("status") == "calculated" else "unavailable",
            "engine": "deterministic",
            "data": {"recipe_id": recipe["id"], "nutrition": nutrition},
            "citations": [nutrition.get("source")] if nutrition.get("source") else [],
            "warnings": [] if nutrition.get("status") == "calculated" else ["No calculated nutrition data exists for this recipe; values were not invented."],
        }

    def _allergens(self, payload: dict[str, Any]) -> dict[str, Any]:
        recipe = self._recipe_for(payload)
        if not recipe:
            return {"status": "not_found", "engine": "deterministic", "data": None, "citations": [], "warnings": ["No accepted recipe matched."]}
        return {
            "status": "ok",
            "engine": "deterministic",
            "data": {"recipe_id": recipe["id"], "allergens": recipe.get("allergens", []), "dietary_tags": recipe.get("dietary_tags", [])},
            "citations": [],
            "warnings": ["Declared allergens are based on recipe metadata; always check packaging and cross-contamination."],
        }

    def _safety(self, payload: dict[str, Any]) -> dict[str, Any]:
        text = str(payload.get("text", "")).lower()
        reference = json.loads(SAFETY_REFERENCE.read_text())
        temperatures = reference.get("temperatures_c", {})
        storage = reference.get("storage", {})
        matches: dict[str, Any] = {}
        keyword_map = {
            "poultry": ("poultry", "chicken", "turkey"),
            "ground_meat": ("ground meat", "mince", "minced"),
            "whole_cuts": ("whole cut", "steak", "roast"),
            "fish": ("fish", "salmon", "tuna"),
            "eggs": ("egg", "omelette"),
            "leftovers": ("leftover", "reheat"),
        }
        for key, keywords in keyword_map.items():
            if any(keyword in text for keyword in keywords):
                matches[key] = temperatures[key]
        if any(word in text for word in ("fridge", "refrigerator", "freezer", "room temperature")):
            matches["storage"] = storage
        if not matches:
            return {"status": "unavailable", "engine": "deterministic", "data": {"rules": {}}, "citations": [], "warnings": ["No matching authoritative safety rule; do not guess."]}
        return {
            "status": "ok",
            "engine": "deterministic",
            "data": {"rules": matches, "notes": reference.get("notes", [])},
            "citations": [source.get("url") for source in reference.get("sources", []) if source.get("url")],
            "warnings": ["Food-safety rules are general guidance; use a food thermometer and local authority advice."],
        }

    def _meal_plan(self, payload: dict[str, Any]) -> dict[str, Any]:
        breakfast = self.retrieval.search(meal_category="breakfast", limit=2)["results"]
        main = self.retrieval.search(meal_category="main", limit=3)["results"]
        side = self.retrieval.search(meal_category="side", limit=2)["results"]
        plan = {"breakfast": breakfast, "main": main, "side": side}
        return {
            "status": "ok" if any(plan.values()) else "not_found",
            "engine": "retrieval",
            "data": plan,
            "citations": [item["source_url"] for group in plan.values() for item in group if item.get("source_url")],
            "warnings": ["Meal plan is assembled from accepted recipes only; no nutrition targets are applied."],
        }

    def _food_qa(self, payload: dict[str, Any]) -> dict[str, Any]:
        result = self.retrieval.search(query=str(payload.get("text", "")), limit=3)
        snippets = [
            {
                "recipe_id": item["id"],
                "name": item["name"],
                "description": item.get("description"),
                "cuisine": item.get("cuisine"),
                "prep_time_minutes": item.get("prep_time_minutes"),
                "cook_time_minutes": item.get("cook_time_minutes"),
                "dietary_tags": item.get("dietary_tags", []),
                "ingredients": [ingredient.get("item") for ingredient in item.get("ingredients", [])],
                "instructions": item.get("instructions", []),
                "source_url": item.get("source_url"),
            }
            for item in result["results"]
        ]
        return {
            "status": "ok" if snippets else "not_found",
            "engine": "retrieval",
            "data": {"snippets": snippets},
            "citations": [item["source_url"] for item in snippets if item.get("source_url")],
            "warnings": ["Answers are retrieval snippets, not generated prose."],
        }


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("text", nargs="+")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    router = MmiRouter()
    result = router.answer(" ".join(args.text))
    print(json.dumps(result, indent=2, ensure_ascii=False) if args.json else result["status"])


if __name__ == "__main__":
    main()
