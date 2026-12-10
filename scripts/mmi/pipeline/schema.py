#!/usr/bin/env python3
"""Recipe schema, normalisation and deterministic metadata helpers.

Records are plain dictionaries/JSONL so the same data can be exported to
PostgreSQL, CSV or training examples without a framework.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Any

DATASET_VERSION = "pilot-100-v1"
SCHEMA_VERSION = "1.0"

REQUIRED_FIELDS = (
    "id",
    "name",
    "description",
    "cuisine",
    "meal_category",
    "servings",
    "prep_time_minutes",
    "cook_time_minutes",
    "difficulty",
    "ingredients",
    "instructions",
    "equipment",
    "dietary_tags",
    "allergens",
    "provenance",
    "dataset_version",
    "created_at",
    "review_status",
    "content_checksum",
)

UNICODE_FRACTIONS = {
    "½": "1/2",
    "¼": "1/4",
    "¾": "3/4",
    "⅓": "1/3",
    "⅔": "2/3",
    "⅛": "1/8",
    "⅜": "3/8",
    "⅝": "5/8",
    "⅞": "7/8",
    "⅕": "1/5",
    "⅖": "2/5",
    "⅗": "3/5",
    "⅘": "4/5",
    "⅙": "1/6",
    "⅚": "5/6",
}

UNIT_ALIASES = {
    "tablespoon": "tbsp",
    "tablespoons": "tbsp",
    "tbsps": "tbsp",
    "fl oz": "fl oz",
    "fluid ounce": "fl oz",
    "fluid ounces": "fl oz",
    "package": "package",
    "packages": "package",
    "pkg": "package",
    "tbsp": "tbsp",
    "teaspoon": "tsp",
    "teaspoons": "tsp",
    "tsps": "tsp",
    "tsp": "tsp",
    "cup": "cup",
    "cups": "cup",
    "gram": "g",
    "grams": "g",
    "g": "g",
    "kilogram": "kg",
    "kilograms": "kg",
    "kg": "kg",
    "milliliter": "ml",
    "milliliters": "ml",
    "millilitre": "ml",
    "millilitres": "ml",
    "ml": "ml",
    "liter": "l",
    "liters": "l",
    "litre": "l",
    "litres": "l",
    "l": "l",
    "ounce": "oz",
    "ounces": "oz",
    "oz": "oz",
    "pound": "lb",
    "pounds": "lb",
    "lb": "lb",
    "lbs": "lb",
    "pinch": "pinch",
    "pinches": "pinch",
    "clove": "clove",
    "cloves": "clove",
    "can": "can",
    "cans": "can",
    "slice": "slice",
    "slices": "slice",
    "sheet": "sheet",
    "sheets": "sheet",
    "piece": "piece",
    "pieces": "piece",
    "bunch": "bunch",
    "bunches": "bunch",
    "head": "head",
    "heads": "head",
    "sprig": "sprig",
    "sprigs": "sprig",
    "stick": "stick",
    "sticks": "stick",
    "packet": "packet",
    "packets": "packet",
    "drop": "drop",
    "drops": "drop",
    "dash": "dash",
    "dashes": "dash",
    "whole": "whole",
    "handful": "handful",
    "handfuls": "handful",
    "knob": "knob",
    "knobs": "knob",
    "pouch": "pouch",
    "pouches": "pouch",
    "jar": "jar",
    "jars": "jar",
    "bottle": "bottle",
    "bottles": "bottle",
}

QUANTITY_RE = re.compile(
    r"^(?P<qty>(?:\d+\s+)?\d+/\d+|\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?|\d+(?:\s+\d+/\d+)?)\s*"
)

CUISINE_KEYWORDS = (
    ("South African", (
        "bobotie", "chakalaka", "pap", "samp", "mogodu", "umngqusho", "vetkoek",
        "kota", "malva", "boerewors", "bunny chow", "potjiekos", "sosatie",
        "koeksister", "melktert", "bredie", "biltong", "droëwors", "amasi",
        "morogo", "dombolo", "umphokoqo",
    )),
    ("Nigerian", ("jollof", "egusi", "suya", "efo", "pounded yam", "moi moi", "akara", "ogbono", "abula", "ewa", "pepper soup")),
    ("Ghanaian", ("waakye", "banku", "kenkey", "groundnut soup", "kelewele", "fufu", "red red")),
    ("Kenyan", ("ugali", "sukuma wiki", "nyama choma", "githeri", "mandazi", "irio")),
    ("Ethiopian", ("injera", "doro wat", "shiro", "tibs", "berbere", "kitfo")),
    ("Indian", ("curry", "masala", "biryani", "dal", "paneer", "chapati", "samosa", "tikka", "dosa", "chutney", "naan")),
    ("Chinese", ("stir fry", "wok", "dim sum", "dumpling", "szechuan", "sichuan", "fried rice", "chow mein")),
    ("Japanese", ("sushi", "miso", "ramen", "tempura", "teriyaki", "onigiri", "dashi", "udon")),
    ("Korean", ("kimchi", "bibimbap", "bulgogi", "tteokbokki", "gochujang")),
    ("Italian", ("pasta", "risotto", "lasagne", "lasagna", "pizza", "pesto", "tiramisu", "carbonara", "gnocchi")),
    ("French", ("ratatouille", "quiche", "croissant", "bouillabaisse", "coq au vin", "crepe", "crêpe", "souffle")),
    ("Mexican", ("taco", "enchilada", "quesadilla", "guacamole", "salsa", "tamale", "burrito", "pozole")),
    ("American", ("burger", "brownie", "pancake", "mac and cheese", "cornbread", "cobbler", "meatloaf")),
    ("British", ("shepherd's pie", "fish and chips", "scone", "yorkshire", "bangers", "treacle", "sticky toffee")),
    ("Mediterranean", ("hummus", "falafel", "tzatziki", "greek salad", "moussaka", "paella", "tapas")),
    ("Middle Eastern", ("shawarma", "kebab", "tabbouleh", "fattoush", "baklava", "harissa", "couscous")),
    ("Caribbean", ("jerk", "plantain", "callaloo", "ackee", "rotis", "rice and peas", "curry goat")),
    ("Brazilian", ("feijoada", "coxinha", "pao de queijo", "pão de queijo", "brigadeiro", "acai")),
)

MEAT_WORDS = (
    "beef", "chicken", "pork", "lamb", "mutton", "goat", "turkey", "duck",
    "veal", "bacon", "ham", "sausage", "mince", "meat", "venison", "rabbit",
)
FISH_WORDS = ("fish", "salmon", "tuna", "cod", "haddock", "anchovy", "sardine", "trout", "tilapia", "mackerel")
SHELLFISH_WORDS = ("shrimp", "prawn", "crab", "lobster", "mussel", "oyster", "clam", "scallop", "crayfish")
DAIRY_WORDS = ("milk", "butter", "cheese", "cream", "yoghurt", "yogurt", "ghee", "buttermilk", "feta", "parmesan", "mozzarella")
EGG_WORDS = ("egg", "eggs", "mayonnaise")
GLUTEN_WORDS = (
    "flour", "bread", "breadcrumb", "pasta", "noodle", "wheat", "barley", "rye",
    "couscous", "biscuit", "cake", "pastry", "filo", "phyllo", "semolina", "spaghetti",
    "macaroni", "lasagne", "lasagna", "tortilla", "panko",
)
PEANUT_WORDS = ("peanut", "groundnut")
TREE_NUT_WORDS = ("almond", "cashew", "walnut", "pecan", "pistachio", "hazelnut", "macadamia", "brazil nut")
SOY_WORDS = ("soy", "tofu", "tempeh", "miso", "edamame")
SESAME_WORDS = ("sesame", "tahini")
HONEY_WORDS = ("honey",)

EQUIPMENT_KEYWORDS = (
    ("oven", ("oven", "bake", "roast")),
    ("stovetop", ("stove", "hob", "simmer", "boil", "fry", "sauté", "saute", "pan")),
    ("saucepan", ("saucepan", "sauce pan", "pot")),
    ("frying pan", ("frying pan", "skillet", "frypan")),
    ("baking tin", ("baking tin", "cake tin", "baking pan", "loaf tin")),
    ("blender", ("blender", "food processor")),
    ("whisk", ("whisk", "beat")),
    ("mixing bowl", ("bowl",)),
    ("knife", ("knife", "chop", "slice", "dice")),
    ("chopping board", ("chopping board", "cutting board")),
    ("kettle", ("kettle",)),
    ("microwave", ("microwave",)),
    ("grill", ("grill", "broil")),
    ("colander", ("colander", "drain")),
    ("sieve", ("sieve", "sift")),
    ("rolling pin", ("rolling pin", "roll out")),
    ("wok", ("wok",)),
    ("steamer", ("steam", "steamer")),
    ("pressure cooker", ("pressure cooker",)),
    ("slow cooker", ("slow cooker",)),
    ("air fryer", ("air fryer",)),
    ("thermometer", ("thermometer",)),
)

DIFFICULTY_ORDER = {"easy": 0, "medium": 1, "hard": 2}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:80] or "recipe"


def stable_id(prefix: str, *parts: str) -> str:
    digest = hashlib.sha1("\x1f".join(parts).encode("utf-8")).hexdigest()[:16]
    return f"{prefix}-{digest}"


def canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def content_checksum(record: dict[str, Any]) -> str:
    payload = {
        key: record.get(key)
        for key in REQUIRED_FIELDS
        if key not in {"content_checksum", "review_status", "created_at"}
    }
    return hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()


def _normalise_quantity_text(value: str) -> str:
    text = value.strip()
    for glyph, replacement in UNICODE_FRACTIONS.items():
        text = text.replace(glyph, f" {replacement}")
    text = re.sub(r"(?<=\d)(?=\d/\d)", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _quantity_number(value: str | None) -> float | None:
    if not value:
        return None
    text = value.replace(",", ".")
    if re.search(r"[-–—]", text):
        parts = [part for part in re.split(r"\s*[-–—]\s*", text) if part]
        numbers = [_quantity_number(part) for part in parts]
        numbers = [number for number in numbers if number is not None]
        return sum(numbers) / len(numbers) if numbers else None
    try:
        if " " in text and "/" in text:
            whole, fraction = text.split(" ", 1)
            numerator, denominator = fraction.split("/", 1)
            return float(whole) + float(numerator) / float(denominator)
        if "/" in text:
            numerator, denominator = text.split("/", 1)
            return float(numerator) / float(denominator)
        return float(text)
    except (ValueError, ZeroDivisionError):
        return None


def parse_ingredient(raw: str) -> dict[str, Any]:
    """Parse a free-text ingredient line into a conservative structured row."""
    original = re.sub(r"\s+", " ", raw).strip()
    text = _normalise_quantity_text(original)
    quantity: str | None = None
    unit: str | None = None
    item = text
    match = QUANTITY_RE.match(text)
    if match:
        quantity = re.sub(r"\s+", " ", match.group("qty")).strip()
        item = text[match.end():].strip()
    if item:
        first, _, rest = item.partition(" ")
        alias = UNIT_ALIASES.get(first.lower().rstrip("."))
        if alias:
            unit = alias
            item = rest.strip()
        else:
            two, _, rest_two = item.partition(" ")
            alias = UNIT_ALIASES.get(two.lower().rstrip("."))
            if alias:
                unit = alias
                item = rest_two.strip()
        if quantity is not None and unit is None:
            # Count nouns such as "1 onion" or "2 eggs" carry an implicit whole unit.
            first_word = item.split(" ", 1)[0].lower()
            if first_word in {
                "onion", "eggs", "egg", "lemon", "lime", "tomato", "potato", "carrot",
                "pepper", "chilli", "chili", "garlic", "banana", "apple", "avocado",
                "cucumber", "courgette", "zucchini", "aubergine", "eggplant", "shallot",
                "spring", "scallion", "bay", "clove", "slice", "can", "tin",
            }:
                unit = "whole"
    item = re.sub(r"^\([^)]*\)\s*", "", item).strip()
    item = re.sub(r"\s*\([^)]*\)\s*$", "", item).strip()
    item = item.rstrip(".,;:")
    return {
        "raw": original,
        "item": item.lower(),
        "quantity": quantity,
        "quantity_value": _quantity_number(quantity),
        "unit": unit,
    }


def parse_minutes(value: str) -> float | None:
    if not value:
        return None
    durations: list[float] = []
    for match in re.finditer(
        r"(\d+(?:\.\d+)?)\s*(?:[-–—]|to)?\s*(\d+(?:\.\d+)?)?\s*(minutes?|mins?|hours?|hrs?)",
        value,
        re.IGNORECASE,
    ):
        low = float(match.group(1))
        high = float(match.group(2)) if match.group(2) else low
        if "hour" in match.group(3).lower() or "hr" in match.group(3).lower():
            low *= 60
            high *= 60
        durations.append((low + high) / 2)
    return round(sum(durations) / len(durations)) if durations else None


def parse_servings(value: str) -> int | None:
    for pattern in (
        r"serves?\s*(?:about\s*)?(\d+)",
        r"(\d+)\s*(?:to|[-–—]\s*\d+\s*)?servings?",
        r"makes?\s*(?:about\s*)?(\d+)",
        r"yield[s]?\s*:?\s*(\d+)",
    ):
        match = re.search(pattern, value, re.IGNORECASE)
        if match:
            return int(match.group(1))
    return None


def infer_cuisine(title: str, text: str = "") -> str:
    haystack = f"{title} {text[:1200]}".lower()
    for cuisine, keywords in CUISINE_KEYWORDS:
        if any(re.search(rf"\b{re.escape(keyword)}\b", haystack) for keyword in keywords):
            return cuisine
    return "International"


def infer_meal_category(title: str, text: str = "") -> str:
    haystack = f"{title} {text[:500]}".lower()
    if any(word in haystack for word in ("drink", "beverage", "tea", "coffee", "smoothie", "juice", "cocktail")):
        return "drink"
    if any(word in haystack for word in ("breakfast", "porridge", "pancake", "waffle", "omelette", "omelet")):
        return "breakfast"
    if any(word in haystack for word in ("dessert", "cake", "pudding", "cookie", "biscuit", "sweet", "jelly", "ice cream")):
        return "dessert"
    if any(word in haystack for word in ("bread", "bun", "scone", "pastry", "pie", "tart")):
        return "baking"
    if "soup" in haystack or "broth" in haystack or "stew" in haystack:
        return "soup"
    if "salad" in haystack:
        return "salad"
    if any(word in haystack for word in ("snack", "dip", "starter", "appetiser", "appetizer")):
        return "snack"
    if any(word in haystack for word in ("side", "sauce", "dressing", "condiment", "chutney")):
        return "side"
    return "main"


def infer_difficulty(instructions: list[str], ingredients: list[dict[str, Any]]) -> str:
    score = len(instructions) + max(0, len(ingredients) - 8) // 4
    if score <= 5:
        return "easy"
    if score <= 10:
        return "medium"
    return "hard"


def _has_any(text: str, words: tuple[str, ...]) -> bool:
    return any(re.search(rf"\b{re.escape(word)}\b", text) for word in words)


def infer_allergens(ingredients: list[dict[str, Any]]) -> list[str]:
    text = " ".join(str(item.get("item", "")) for item in ingredients).lower()
    allergens: list[str] = []
    for label, words in (
        ("gluten", GLUTEN_WORDS),
        ("dairy", DAIRY_WORDS),
        ("egg", EGG_WORDS),
        ("peanut", PEANUT_WORDS),
        ("tree nut", TREE_NUT_WORDS),
        ("soy", SOY_WORDS),
        ("fish", FISH_WORDS),
        ("shellfish", SHELLFISH_WORDS),
        ("sesame", SESAME_WORDS),
    ):
        if _has_any(text, words):
            allergens.append(label)
    return sorted(allergens)


def infer_dietary_tags(ingredients: list[dict[str, Any]]) -> list[str]:
    text = " ".join(str(item.get("item", "")) for item in ingredients).lower()
    has_meat = _has_any(text, MEAT_WORDS)
    has_fish = _has_any(text, FISH_WORDS + SHELLFISH_WORDS)
    has_dairy = _has_any(text, DAIRY_WORDS)
    has_egg = _has_any(text, EGG_WORDS)
    has_gluten = _has_any(text, GLUTEN_WORDS)
    has_nuts = _has_any(text, PEANUT_WORDS + TREE_NUT_WORDS)
    has_honey = _has_any(text, HONEY_WORDS)
    tags: list[str] = []
    if not has_meat and not has_fish:
        tags.append("vegetarian")
        if not has_dairy and not has_egg and not has_honey:
            tags.append("vegan")
    if not has_dairy:
        tags.append("dairy-free")
    if not has_egg:
        tags.append("egg-free")
    if not has_gluten:
        tags.append("gluten-free")
    if not has_nuts:
        tags.append("nut-free")
    protein_words = MEAT_WORDS + FISH_WORDS + SHELLFISH_WORDS + ("egg", "tofu", "lentil", "bean", "chickpea", "yoghurt", "cheese")
    if _has_any(text, protein_words):
        tags.append("high-protein")
    return sorted(set(tags))


def infer_equipment(instructions: list[str]) -> list[str]:
    text = " ".join(instructions).lower()
    equipment = [label for label, words in EQUIPMENT_KEYWORDS if _has_any(text, words)]
    return equipment


def infer_description(text: str, title: str) -> str:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for line in lines:
        if line.startswith(("__", "|", "=", "*", "#", "{{", "}}", "File:", "[[File:")):
            continue
        if line.lower() in {"ingredients", "procedure", "method", "directions"}:
            continue
        if len(line) >= 30:
            return re.sub(r"\s+", " ", line)[:600]
    return f"A recipe for {title}."


def clean_step(line: str) -> str | None:
    line = re.sub(r"^[#*:;]+\s*", "", line.strip())
    line = re.sub(r"^File:[^|]*\|", "", line, flags=re.IGNORECASE)
    line = re.sub(r"\[\[File:[^\]]*\]\]", "", line, flags=re.IGNORECASE)
    line = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", line)
    line = re.sub(r"\[\[([^\]]+)\]\]", r"\1", line)
    line = re.sub(r"<[^>]+>", "", line)
    line = re.sub(r"'{2,}", "", line)
    line = re.sub(r"^\d+[.)]\s*", "", line)
    line = re.sub(r"\s+", " ", line).strip(" |")
    if not line or line == "=" or line.lower() in {"preparation", "method", "procedure", "ingredients"}:
        return None
    if re.match(r"^[a-z]{2,3}:\S", line, re.IGNORECASE):
        return None
    if len(line) < 8:
        return None
    return line


def parse_steps(section_text: str) -> list[str]:
    steps: list[str] = []
    for line in section_text.splitlines():
        cleaned = clean_step(line)
        if cleaned:
            steps.append(cleaned)
    return steps


def normalise_recipe(record: dict[str, Any]) -> dict[str, Any]:
    """Fill deterministic derived fields and calculate the content checksum."""
    record = dict(record)
    ingredients = [
        parse_ingredient(item) if isinstance(item, str) else item
        for item in record.get("ingredients", [])
    ]
    instructions = [str(step).strip() for step in record.get("instructions", []) if str(step).strip()]
    record["ingredients"] = ingredients
    record["instructions"] = instructions
    record.setdefault("cuisine", infer_cuisine(str(record.get("name", "")), str(record.get("description", ""))))
    record.setdefault("meal_category", infer_meal_category(str(record.get("name", "")), str(record.get("description", ""))))
    record.setdefault("difficulty", infer_difficulty(instructions, ingredients))
    record.setdefault("equipment", infer_equipment(instructions))
    if not record.get("allergens"):
        record["allergens"] = infer_allergens(ingredients)
    if not record.get("dietary_tags"):
        record["dietary_tags"] = infer_dietary_tags(ingredients)
    record.setdefault("servings", None)
    record.setdefault("prep_time_minutes", None)
    record.setdefault("cook_time_minutes", None)
    record.setdefault("nutrition", {"status": "unavailable", "source": None})
    record.setdefault("cost", {"status": "unavailable", "currency": "ZAR"})
    record.setdefault("storage", None)
    record.setdefault("reheating", None)
    record.setdefault("substitutions", [])
    record.setdefault("dataset_version", DATASET_VERSION)
    record.setdefault("created_at", now_iso())
    record.setdefault("review_status", "pending")
    record["content_checksum"] = content_checksum(record)
    return record


def validate_schema(record: dict[str, Any]) -> list[dict[str, str]]:
    issues: list[dict[str, str]] = []
    for field in REQUIRED_FIELDS:
        if field not in record:
            issues.append({"code": "MISSING_FIELD", "severity": "critical", "message": f"Missing field: {field}"})
    if not str(record.get("name") or "").strip():
        issues.append({"code": "EMPTY_NAME", "severity": "critical", "message": "Recipe name is empty."})
    if not record.get("ingredients"):
        issues.append({"code": "NO_INGREDIENTS", "severity": "critical", "message": "No ingredients."})
    if not record.get("instructions"):
        issues.append({"code": "NO_INSTRUCTIONS", "severity": "critical", "message": "No instructions."})
    if not isinstance(record.get("servings"), int) or record.get("servings", 0) <= 0:
        issues.append({"code": "MISSING_SERVINGS", "severity": "warning", "message": "Servings are missing or invalid."})
    if record.get("prep_time_minutes") is None:
        issues.append({"code": "MISSING_PREP_TIME", "severity": "warning", "message": "Preparation time is missing."})
    if record.get("cook_time_minutes") is None:
        issues.append({"code": "MISSING_COOK_TIME", "severity": "warning", "message": "Cooking time is missing."})
    for index, ingredient in enumerate(record.get("ingredients", [])):
        if not isinstance(ingredient, dict) or not ingredient.get("item"):
            issues.append({"code": "BAD_INGREDIENT", "severity": "critical", "message": f"Ingredient {index + 1} has no item."})
        elif ingredient.get("quantity") is None:
            issues.append({"code": "MISSING_QUANTITY", "severity": "warning", "message": f"Ingredient {index + 1} has no quantity."})
        elif ingredient.get("unit") is None:
            issues.append({"code": "MISSING_UNIT", "severity": "warning", "message": f"Ingredient {index + 1} has no unit."})
    provenance = record.get("provenance") or {}
    if not provenance.get("source_name"):
        issues.append({"code": "MISSING_SOURCE", "severity": "critical", "message": "Source name is missing."})
    if not provenance.get("license"):
        issues.append({"code": "MISSING_LICENSE", "severity": "critical", "message": "Licence is missing."})
    if not record.get("content_checksum"):
        issues.append({"code": "MISSING_CHECKSUM", "severity": "critical", "message": "Content checksum is missing."})
    return issues
