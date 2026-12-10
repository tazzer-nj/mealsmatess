#!/usr/bin/env python3
"""Five deterministic, evidence-producing recipe review roles.

These are quality-control stages, not five independent foundation models.
Every report records the actual engine (deterministic rules v1.0).
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from schema import (
    DAIRY_WORDS,
    EGG_WORDS,
    FISH_WORDS,
    GLUTEN_WORDS,
    HONEY_WORDS,
    MEAT_WORDS,
    PEANUT_WORDS,
    SHELLFISH_WORDS,
    TREE_NUT_WORDS,
    infer_allergens,
    normalise_recipe,
    validate_schema,
)

REVIEW_VERSION = "1.0"
ENGINE = "deterministic-rules"
REFERENCE_PATH = Path(__file__).resolve().parents[3] / "data/mmi/reference/food-safety.json"


def safety_reference() -> dict[str, Any]:
    return json.loads(REFERENCE_PATH.read_text(encoding="utf-8"))
REVIEWER_IDS = (
    "structure",
    "culinary",
    "food-safety",
    "nutrition-allergen",
    "provenance-usefulness",
)


def _issue(code: str, severity: str, message: str) -> dict[str, str]:
    return {"code": code, "severity": severity, "message": message}


def _has(text: str, words: tuple[str, ...]) -> bool:
    return any(re.search(rf"\b{re.escape(word)}\b", text) for word in words)


def _result(issues: list[dict[str, str]], *, quarantine: bool = False) -> dict[str, Any]:
    critical = [issue for issue in issues if issue["severity"] == "critical"]
    warnings = [issue for issue in issues if issue["severity"] == "warning"]
    if critical:
        result = "FAIL"
    elif warnings:
        result = "UNCERTAIN"
    else:
        result = "PASS"
    confidence = 0.99 if not issues else max(0.55, 0.99 - 0.05 * len(issues))
    return {
        "result": result,
        "issues": issues,
        "quarantine": quarantine or any(issue.get("code", "").startswith("UNSAFE") for issue in critical),
        "confidence": round(confidence, 2),
    }


def reviewer_structure(recipe: dict[str, Any]) -> dict[str, Any]:
    issues = validate_schema(recipe)
    for issue in issues:
        if issue["severity"] == "critical" and issue["code"] in {
            "MISSING_PREP_TIME",
            "MISSING_COOK_TIME",
            "MISSING_SERVINGS",
        }:
            issue["severity"] = "warning"
    text = " ".join(recipe.get("instructions", []))
    if re.search(r"\{\{|\}\}|\[\[|\]\]|File:|https?://", text, re.IGNORECASE):
        issues.append(_issue("MALFORMED_INSTRUCTION", "warning", "Instruction contains raw wiki/markup content."))
    if any(len(step) < 10 for step in recipe.get("instructions", [])):
        issues.append(_issue("SHORT_INSTRUCTION", "warning", "One or more instructions are very short."))
    if any("preheat" in step.lower() for step in recipe.get("instructions", [])[2:]):
        issues.append(_issue("INSTRUCTION_ORDER", "warning", "Preheat instruction appears after other steps."))
    instructions = " ".join(recipe.get("instructions", [])).lower()
    instruction_tokens = set(re.findall(r"[a-z]{3,}", instructions))
    basics = {"salt", "pepper", "water", "oil", "sugar"}
    descriptors = {
        "fresh", "freshly", "finely", "chopped", "minced", "sliced", "diced", "grated",
        "ground", "dried", "whole", "large", "small", "medium", "thin", "thinly",
        "drained", "patted", "juiced", "peeled", "cooked", "raw", "extra", "virgin",
        "optional", "to", "taste", "and", "or", "the", "with",
    }
    uses_all_ingredients = bool(re.search(r"all (?:the )?ingredients|remaining ingredients", instructions))
    if not uses_all_ingredients:
        for ingredient in recipe.get("ingredients", []):
            item = str(ingredient.get("item") or "").lower()
            item_tokens = {
                token for token in re.findall(r"[a-z]{3,}", item) if token not in descriptors
            }
            if item and item not in basics and item_tokens and not _token_overlap(item_tokens, instruction_tokens):
                issues.append(
                    _issue("INGREDIENT_NOT_USED", "warning", f"Ingredient is not mentioned in the instructions: {item}.")
                )
    ingredient_text = " ".join(str(ingredient.get("item") or "") for ingredient in recipe.get("ingredients", [])).lower()
    cooking_instructions = re.sub(r"serve[^.]*\.?", "", instructions)
    for word in ("milk", "eggs", "flour", "butter", "chicken", "beef", "rice", "onion", "tomato", "garlic", "cheese", "cream"):
        if re.search(rf"\b{word}\b", cooking_instructions) and word not in ingredient_text:
            issues.append(
                _issue("STEP_REFERENCES_MISSING_INGREDIENT", "warning", f"Instructions mention {word}, but it is not listed.")
            )
    for verb in ("boil", "bake", "fry", "roast", "grill"):
        if verb in instructions and re.search(rf"do not {verb}|don't {verb}", instructions):
            issues.append(_issue("CONTRADICTORY_INSTRUCTION", "warning", f"Instructions both use and forbid {verb}."))
    prep = recipe.get("prep_time_minutes")
    cook = recipe.get("cook_time_minutes")
    for label, value in (("prep", prep), ("cook", cook)):
        if isinstance(value, (int, float)) and (value < 0 or value > 24 * 60):
            issues.append(_issue("IMPLAUSIBLE_TIME", "warning", f"Implausible {label} time: {value} minutes."))
    return _result(issues)


def _token_overlap(left: set[str], right: set[str]) -> bool:
    return any(
        a == b or (len(a) >= 4 and len(b) >= 4 and (a.startswith(b) or b.startswith(a)))
        for a in left
        for b in right
    )


def reviewer_culinary(recipe: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, str]] = []
    instructions = recipe.get("instructions", [])
    text = " ".join(instructions).lower()
    if len(instructions) < 2:
        issues.append(_issue("TOO_FEW_STEPS", "critical", "A recipe needs at least two usable steps."))
    if re.search(r"\b(bake|roast|oven)\b", text) and not re.search(
        r"\d+\s*°\s*[cf]|gas mark|moderate oven|hot oven", text
    ):
        issues.append(
            _issue(
                "MISSING_OVEN_TEMPERATURE",
                "warning",
                "Baking/roasting is described without a verifiable oven temperature.",
            )
        )
    for ingredient in recipe.get("ingredients", []):
        item = str(ingredient.get("item") or "")
        quantity = ingredient.get("quantity_value")
        unit = ingredient.get("unit")
        if quantity is None:
            continue
        if unit == "g" and quantity > 5000:
            issues.append(_issue("IMPLAUSIBLE_QUANTITY", "warning", f"Implausible quantity for {item}: {quantity} g."))
        if unit in {"l", "ml"} and quantity > (10 if unit == "l" else 10000):
            issues.append(_issue("IMPLAUSIBLE_QUANTITY", "warning", f"Implausible liquid quantity for {item}."))
        if item in {"salt", "sugar"} and unit == "cup" and quantity > 4:
            issues.append(_issue("IMPLAUSIBLE_QUANTITY", "warning", f"Implausible {item} quantity."))
    generic_title_words = {
        "recipe", "easy", "quick", "classic", "traditional", "homemade", "style",
        "pudding", "stew", "soup", "salad",
        "sauce", "dish", "meal", "breakfast", "dinner", "lunch", "vegan", "vegetarian",
        "south", "african", "nigerian", "ghanaian", "kenyan", "ethiopian", "indian",
        "italian", "mexican", "mediterranean", "middle", "eastern", "british", "american",
        "chinese", "japanese", "caribbean", "brazilian", "with", "and",
    }
    title_tokens = {
        token for token in re.findall(r"[a-z]{4,}", str(recipe.get("name") or "").lower())
        if token not in generic_title_words
    }
    ingredient_tokens = set(
        re.findall(r"[a-z]{4,}", " ".join(str(i.get("item") or "") for i in recipe.get("ingredients", [])).lower())
    )
    if title_tokens and ingredient_tokens and not _token_overlap(title_tokens, ingredient_tokens):
        issues.append(
            _issue("TITLE_INGREDIENT_MISMATCH", "info", "Title and ingredient list share no significant words.")
        )
    if not re.search(r"\b(cook|bake|fry|boil|simmer|roast|grill|steam|mix|stir|blend|chill|serve|combine|assemble|marinate|season|pour|knead|shape|heat)\b", text):
        issues.append(_issue("NO_COOKING_METHOD", "warning", "No recognisable cooking or preparation method."))
    equipment = " ".join(str(item) for item in recipe.get("equipment", [])).lower()
    if "oven" in text and "oven" not in equipment:
        issues.append(_issue("MISSING_EQUIPMENT", "warning", "Instructions use an oven but equipment does not list one."))
    return _result(issues)


def _temperature_claims(text: str) -> list[float]:
    values: list[float] = []
    for match in re.finditer(r"(\d{2,3})\s*°\s*([cf])", text, re.IGNORECASE):
        value = float(match.group(1))
        if match.group(2).lower() == "f":
            value = (value - 32) * 5 / 9
        values.append(value)
    return values


def reviewer_food_safety(recipe: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, str]] = []
    reference = safety_reference()
    temperatures = reference["temperatures_c"]
    ingredients = " ".join(str(item.get("item") or "") for item in recipe.get("ingredients", [])).lower()
    instructions = " ".join(recipe.get("instructions", [])).lower()
    text = f"{ingredients} {instructions}"
    has_poultry = _has(ingredients, ("chicken", "turkey", "duck"))
    has_ground = _has(ingredients, ("mince", "ground beef", "ground meat", "ground pork", "sausage"))
    has_meat = _has(ingredients, MEAT_WORDS) or has_poultry or has_ground
    has_fish = _has(ingredients, FISH_WORDS + SHELLFISH_WORDS)
    has_egg = _has(ingredients, EGG_WORDS)
    claims = _temperature_claims(text)
    # 165 °F converts to 73.9 °C; allow a small rounding tolerance.
    if has_poultry and claims and min(claims) + 0.6 < temperatures["poultry"]:
        issues.append(
            _issue(
                "UNSAFE_POULTRY_TEMPERATURE",
                "critical",
                f"Poultry temperature claim is below {temperatures['poultry']} °C.",
            )
        )
    if has_ground and claims and min(claims) + 0.6 < temperatures["ground_meat"]:
        issues.append(
            _issue(
                "UNSAFE_GROUND_MEAT_TEMPERATURE",
                "critical",
                f"Ground meat temperature claim is below {temperatures['ground_meat']} °C.",
            )
        )
    if has_meat and not claims and not re.search(
        r"until (?:fully )?cooked|no pink|juices run clear|cooked through", instructions
    ):
        issues.append(
            _issue(
                "UNVERIFIED_MEAT_DONENESS",
                "warning",
                "Meat doneness cannot be verified from a temperature or clear visual cue.",
            )
        )
    if has_fish and not claims and not re.search(
        r"until (?:fully )?cooked|opaque|flakes easily|cooked through|pink and done|until done", instructions
    ):
        issues.append(
            _issue(
                "UNVERIFIED_FISH_DONENESS",
                "warning",
                "Fish doneness cannot be verified from a temperature or clear visual cue.",
            )
        )
    if has_egg and not claims and not re.search(
        r"until (?:fully )?cooked|firm|set|cooked through", instructions
    ):
        issues.append(
            _issue(
                "UNVERIFIED_EGG_DONENESS",
                "warning",
                "Egg doneness cannot be verified from a temperature or clear visual cue.",
            )
        )
    if re.search(r"\b(raw|undercooked)\b", instructions) and (has_meat or has_fish or has_egg):
        issues.append(
            _issue(
                "UNSAFE_RAW_ANIMAL_FOOD",
                "critical",
                "Recipe references raw/undercooked animal food without a verified safety control.",
            )
        )
    if re.search(r"room temperature overnight", instructions) and (has_meat or has_fish):
        issues.append(_issue("UNSAFE_STORAGE", "critical", "Meat or fish is left at room temperature overnight."))
    if re.search(r"\b(canning|home canning|fermenting)\b", text):
        issues.append(
            _issue(
                "UNVERIFIED_PRESERVATION",
                "warning",
                "Preservation method needs an authoritative safety reference.",
            )
        )
    if re.search(r"(same (?:board|knife|surface)|cross[- ]contaminat)", instructions):
        issues.append(
            _issue("CROSS_CONTAMINATION_RISK", "warning", "Cross-contamination control is mentioned but not verified.")
        )
    if recipe.get("storage") or recipe.get("reheating"):
        issues.append(
            _issue("UNVERIFIED_STORAGE_ADVICE", "warning", "Storage/reheating advice is present but not backed by a source.")
        )
    reheating = str(recipe.get("reheating") or "")
    if reheating:
        reheat_claims = _temperature_claims(reheating)
        if reheat_claims and min(reheat_claims) + 0.6 < temperatures["leftovers"]:
            issues.append(
                _issue("UNSAFE_REHEATING_TEMPERATURE", "critical", f"Reheating claim is below {temperatures['leftovers']} °C.")
            )
    report = _result(
        issues,
        quarantine=any(issue["severity"] == "critical" and issue["code"].startswith("UNSAFE") for issue in issues),
    )
    report["reference"] = {
        "version": reference["version"],
        "sources": reference["sources"],
    }
    return report


def reviewer_nutrition_allergen(recipe: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, str]] = []
    declared = set(recipe.get("allergens") or [])
    inferred = set(infer_allergens(recipe.get("ingredients", [])))
    missing = sorted(inferred - declared)
    if missing:
        issues.append(_issue("MISSING_ALLERGEN", "critical", f"Undeclared allergen(s): {', '.join(missing)}."))
    ingredients = " ".join(str(item.get("item") or "") for item in recipe.get("ingredients", [])).lower()
    tags = set(recipe.get("dietary_tags") or [])
    has_meat = _has(ingredients, MEAT_WORDS + FISH_WORDS + SHELLFISH_WORDS)
    has_dairy = _has(ingredients, DAIRY_WORDS)
    has_egg = _has(ingredients, EGG_WORDS)
    has_gluten = _has(ingredients, GLUTEN_WORDS)
    has_nuts = _has(ingredients, PEANUT_WORDS + TREE_NUT_WORDS)
    has_honey = _has(ingredients, HONEY_WORDS)
    contradictions: list[str] = []
    if "vegan" in tags and (has_meat or has_dairy or has_egg or has_honey):
        contradictions.append("vegan tag conflicts with animal ingredients")
    if "vegetarian" in tags and has_meat:
        contradictions.append("vegetarian tag conflicts with meat/fish")
    if "gluten-free" in tags and has_gluten:
        contradictions.append("gluten-free tag conflicts with gluten ingredients")
    if "dairy-free" in tags and has_dairy:
        contradictions.append("dairy-free tag conflicts with dairy ingredients")
    if "egg-free" in tags and has_egg:
        contradictions.append("egg-free tag conflicts with egg ingredients")
    if "nut-free" in tags and has_nuts:
        contradictions.append("nut-free tag conflicts with nuts")
    for message in contradictions:
        issues.append(_issue("DIETARY_CONTRADICTION", "critical", message))
    nutrition = recipe.get("nutrition") or {}
    status = nutrition.get("status")
    if status == "calculated":
        if not nutrition.get("source"):
            issues.append(_issue("UNSOURCED_NUTRITION", "critical", "Calculated nutrition has no traceable source."))
        for key in ("calories", "protein_g", "carbs_g", "fat_g"):
            value = nutrition.get(key)
            if value is not None and (not isinstance(value, (int, float)) or value < 0):
                issues.append(_issue("INVALID_NUTRITION", "critical", f"Invalid nutrition value: {key}."))
    elif status == "estimated":
        if not nutrition.get("method"):
            issues.append(_issue("UNSOURCED_ESTIMATE", "warning", "Estimated nutrition has no documented method."))
    elif status not in {"unavailable", None}:
        issues.append(_issue("UNKNOWN_NUTRITION_STATUS", "warning", "Nutrition status is not recognised."))
    text = " ".join(recipe.get("instructions", [])).lower()
    if re.search(r"\b(cures?|detox|guaranteed|medicinal|heals?)\b", text):
        issues.append(_issue("UNSUPPORTED_HEALTH_CLAIM", "warning", "Instruction contains an unsupported health claim."))
    return _result(issues)


def reviewer_provenance_usefulness(recipe: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, str]] = []
    provenance = recipe.get("provenance") or {}
    if recipe.get("duplicate_of"):
        issues.append(
            _issue("DUPLICATE", "critical", f"Duplicate of {recipe['duplicate_of']} ({recipe.get('duplicate_reason')}).")
        )
    if not provenance.get("source_url") and provenance.get("source_type") != "generated":
        issues.append(_issue("MISSING_SOURCE_URL", "warning", "No source URL is recorded."))
    if not provenance.get("license"):
        issues.append(_issue("MISSING_LICENSE", "critical", "No licence is recorded."))
    if provenance.get("license_status") == "unverified":
        issues.append(_issue("UNVERIFIED_LICENSE", "critical", "Licence is unverified."))
    if provenance.get("license_status") == "review-required":
        issues.append(_issue("LICENSE_REVIEW_REQUIRED", "info", "Licence requires legal review before commercial use."))
    if provenance.get("source_type") == "generated":
        issues.append(_issue("GENERATED_CONTENT", "info", "Record was generated by the MealMate template pipeline; not human-verified."))
    if not str(recipe.get("description") or "").strip():
        issues.append(_issue("MISSING_DESCRIPTION", "critical", "No description is recorded."))
    if len(recipe.get("ingredients", [])) < 2:
        issues.append(_issue("TOO_FEW_INGREDIENTS", "critical", "Fewer than two ingredients."))
    if len(recipe.get("instructions", [])) < 2:
        issues.append(_issue("TOO_FEW_STEPS", "critical", "Fewer than two instructions."))
    if len(recipe.get("instructions", [])) > 25:
        issues.append(_issue("OVERLY_COMPLEX", "warning", "More than 25 steps may be unnecessarily complex."))
    description = str(recipe.get("description") or "").lower()
    if re.search(r"used with permission|all rights reserved|copyright", description):
        issues.append(_issue("SUSPICIOUS_COPYRIGHT", "critical", "Description contains a restrictive copyright notice."))
    generic_title_words = {
        "recipe", "easy", "quick", "classic", "traditional", "homemade", "style",
        "pudding", "stew", "soup", "salad",
        "sauce", "dish", "meal", "breakfast", "dinner", "lunch", "vegan", "vegetarian",
        "south", "african", "nigerian", "ghanaian", "kenyan", "ethiopian", "indian",
        "italian", "mexican", "mediterranean", "middle", "eastern", "british", "american",
        "chinese", "japanese", "caribbean", "brazilian", "with", "and",
    }
    title_tokens = {
        token for token in re.findall(r"[a-z]{4,}", str(recipe.get("name") or "").lower())
        if token not in generic_title_words
    }
    description_tokens = set(re.findall(r"[a-z]{4,}", description))
    if title_tokens and description_tokens and not _token_overlap(title_tokens, description_tokens):
        issues.append(_issue("WEAK_DESCRIPTION", "warning", "Description does not mention the recipe title."))
    return _result(
        issues,
        quarantine=any(
            issue["code"] in {"MISSING_LICENSE", "UNVERIFIED_LICENSE", "SUSPICIOUS_COPYRIGHT"} for issue in issues
        ),
    )


REVIEWERS = {
    "structure": reviewer_structure,
    "culinary": reviewer_culinary,
    "food-safety": reviewer_food_safety,
    "nutrition-allergen": reviewer_nutrition_allergen,
    "provenance-usefulness": reviewer_provenance_usefulness,
}


def apply_safe_corrections(recipe: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Apply only objective, low-risk cleanup before review."""
    corrected = dict(recipe)
    changes: list[str] = []
    for field in ("name", "description", "cuisine", "meal_category", "difficulty"):
        value = corrected.get(field)
        if isinstance(value, str) and value != value.strip():
            corrected[field] = value.strip()
            changes.append(f"trimmed {field}")
    instructions = [str(step).strip() for step in corrected.get("instructions", []) if str(step).strip()]
    if instructions != corrected.get("instructions"):
        corrected["instructions"] = instructions
        changes.append("removed empty instructions")
    ingredients = [
        ingredient for ingredient in corrected.get("ingredients", [])
        if isinstance(ingredient, dict) and ingredient.get("item")
    ]
    if ingredients != corrected.get("ingredients"):
        corrected["ingredients"] = ingredients
        changes.append("removed empty ingredients")
    if changes:
        corrected = normalise_recipe(corrected)
    return corrected, changes


def review_key(recipe: dict[str, Any], reviewer_id: str) -> str:
    checksum = recipe.get("content_checksum")
    return f"{recipe.get('id')}:{reviewer_id}:{reviewer_id}-{REVIEW_VERSION}:{checksum}"


def review_recipe(recipe: dict[str, Any]) -> dict[str, Any]:
    corrected, corrections = apply_safe_corrections(recipe)
    recipe = corrected
    reports: dict[str, dict[str, Any]] = {}
    for reviewer_id, reviewer in REVIEWERS.items():
        report = reviewer(recipe)
        report.update(
            {
                "reviewer_id": reviewer_id,
                "reviewer_version": f"{reviewer_id}-{REVIEW_VERSION}",
                "engine": ENGINE,
                "recipe_id": recipe["id"],
                "recipe_checksum": recipe.get("content_checksum"),
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        reports[reviewer_id] = report
    quarantine = any(report.get("quarantine") for report in reports.values())
    failed = [reviewer_id for reviewer_id, report in reports.items() if report["result"] == "FAIL"]
    uncertain = [reviewer_id for reviewer_id, report in reports.items() if report["result"] == "UNCERTAIN"]
    if quarantine:
        status = "QUARANTINED"
    elif failed:
        status = "NEEDS_CORRECTION"
    elif uncertain:
        status = "HUMAN_REVIEW_REQUIRED"
    else:
        status = "ACCEPTED"
    return {
        "recipe_id": recipe["id"],
        "recipe_checksum": recipe.get("content_checksum"),
        "status": status,
        "reports": reports,
        "failed_reviewers": failed,
        "uncertain_reviewers": uncertain,
        "machine_reviewed": True,
        "human_verified": False,
        "production_eligible": False,
        "corrections": corrections,
        "corrected_recipe": corrected,
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
    }


def ledger_rows(recipe: dict[str, Any], review: dict[str, Any], corrections: list[str] | None = None) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for reviewer_id, report in review["reports"].items():
        rows.append(
            {
                "recipe_id": recipe["id"],
                "reviewer_id": reviewer_id,
                "reviewer_version": report["reviewer_version"],
                "engine": report["engine"],
                "result": report["result"],
                "quarantine": bool(report.get("quarantine")),
                "issues": report["issues"],
                "severity": max(
                    (issue["severity"] for issue in report["issues"]),
                    key=lambda value: {"info": 0, "warning": 1, "critical": 2}.get(value, 0),
                    default="none",
                ),
                "confidence": report["confidence"],
                "timestamp": report["reviewed_at"],
                "recipe_checksum": recipe.get("content_checksum"),
                "reference_version": (report.get("reference") or {}).get("version"),
                "corrections": corrections or [],
            }
        )
    return rows


def append_ledger(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")


def load_ledger(path: Path) -> dict[str, dict[str, Any]]:
    completed: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return completed
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        key = f"{row['recipe_id']}:{row['reviewer_id']}:{row.get('reviewer_version')}:{row.get('recipe_checksum')}"
        completed[key] = row
    return completed


def review_summary(reviews: list[dict[str, Any]]) -> dict[str, Any]:
    statuses: dict[str, int] = {}
    reviewer_results: dict[str, dict[str, int]] = {reviewer: {} for reviewer in REVIEWER_IDS}
    for review in reviews:
        statuses[review["status"]] = statuses.get(review["status"], 0) + 1
        for reviewer_id, report in review["reports"].items():
            result = report["result"]
            reviewer_results[reviewer_id][result] = reviewer_results[reviewer_id].get(result, 0) + 1
    return {
        "recipes": len(reviews),
        "statuses": statuses,
        "reviewerResults": reviewer_results,
        "completedAllFivePasses": sum(1 for review in reviews if len(review["reports"]) == len(REVIEWER_IDS)),
        "machineReviewed": len(reviews),
        "humanVerified": 0,
        "approvedForProduction": 0,
    }
