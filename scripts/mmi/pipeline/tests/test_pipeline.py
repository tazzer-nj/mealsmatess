import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE = Path(__file__).resolve().parents[1]
ROOT = PIPELINE.parents[2]
sys.path.insert(0, str(PIPELINE))

from dedupe import find_duplicates
from generate import generate
from reviewers import (
    REVIEWER_IDS,
    apply_safe_corrections,
    append_ledger,
    ledger_rows,
    load_ledger,
    review_key,
    review_recipe,
    reviewer_culinary,
    reviewer_food_safety,
    reviewer_nutrition_allergen,
    reviewer_provenance_usefulness,
    reviewer_structure,
    safety_reference,
)
from dataset_io import export_dataset, import_dataset
from human_review import record_decision
from retrieval import RecipeRetrieval, build_index
from router import MmiRouter
from schema import (
    REQUIRED_FIELDS,
    content_checksum,
    normalise_recipe,
    parse_ingredient,
    validate_schema,
)


def base_recipe(name="Test Chicken", instructions=None, ingredients=None):
    recipe = {
        "id": "test-recipe",
        "name": name,
        "description": "A test chicken recipe with rice and vegetables.",
        "cuisine": "International",
        "meal_category": "main",
        "servings": 2,
        "prep_time_minutes": 5,
        "cook_time_minutes": 20,
        "difficulty": "easy",
        "ingredients": ingredients or ["200 g chicken", "1 cup rice", "1 tbsp oil", "1 tsp salt"],
        "instructions": instructions or ["Cook the chicken in the oil for 10 minutes.", "Add the rice and salt and cook for 10 minutes."],
        "equipment": ["frying pan"],
        "dietary_tags": [],
        "allergens": [],
        "nutrition": {"status": "unavailable", "source": None},
        "cost": {"status": "unavailable", "currency": "ZAR"},
        "storage": None,
        "reheating": None,
        "substitutions": [],
        "provenance": {
            "source_type": "generated",
            "source_name": "Test",
            "source_url": None,
            "license": "original",
            "license_url": None,
            "license_status": "original",
            "retrieved_at": "2026-12-03T00:00:00Z",
        },
        "dataset_version": "test-v1",
        "created_at": "2026-12-03T00:00:00Z",
        "review_status": "pending",
    }
    return normalise_recipe(recipe)


class SchemaTests(unittest.TestCase):
    def test_parse_ingredient_quantities_units_and_counts(self):
        item = parse_ingredient("1 1/2 cups flour")
        self.assertEqual(item["quantity"], "1 1/2")
        self.assertEqual(item["unit"], "cup")
        self.assertEqual(item["item"], "flour")
        self.assertEqual(parse_ingredient("2 whole eggs")["unit"], "whole")
        self.assertEqual(parse_ingredient("1 onion")["unit"], "whole")

    def test_checksum_is_stable_and_changes_with_content(self):
        recipe = base_recipe()
        self.assertEqual(content_checksum(recipe), content_checksum(dict(recipe)))
        changed = dict(recipe)
        changed["instructions"] = recipe["instructions"] + ["Season to taste."]
        self.assertNotEqual(content_checksum(recipe), content_checksum(changed))

    def test_schema_reports_critical_missing_fields(self):
        bad = {"id": "bad", "name": "", "ingredients": [], "instructions": []}
        issues = validate_schema(bad)
        self.assertTrue(any(issue["severity"] == "critical" for issue in issues))

    def test_json_schema_required_fields_match_python_schema(self):
        schema = json.loads((ROOT / "data/mmi/schema/recipe.schema.json").read_text())
        self.assertEqual(set(schema["required"]), set(REQUIRED_FIELDS))


class ReviewerTests(unittest.TestCase):
    def test_structure_passes_complete_and_fails_missing_ingredients(self):
        recipe = generate()[0]
        self.assertEqual(reviewer_structure(recipe)["result"], "PASS")
        bad = dict(recipe)
        bad["ingredients"] = []
        self.assertEqual(reviewer_structure(bad)["result"], "FAIL")

    def test_culinary_flags_baking_without_temperature(self):
        recipe = base_recipe(instructions=["Bake the chicken for 20 minutes.", "Serve hot."])
        self.assertEqual(reviewer_culinary(recipe)["result"], "UNCERTAIN")
        safe = base_recipe(instructions=["Bake the chicken at 180 °C for 20 minutes.", "Serve hot."])
        self.assertEqual(reviewer_culinary(safe)["result"], "PASS")

    def test_safety_quarantines_unsafe_poultry_temperature(self):
        unsafe = base_recipe(instructions=["Cook the chicken at 60 °C for 20 minutes."])
        report = reviewer_food_safety(unsafe)
        self.assertEqual(report["result"], "FAIL")
        self.assertTrue(report["quarantine"])
        safe = base_recipe(instructions=["Cook the chicken at 74 °C for 20 minutes."])
        self.assertEqual(reviewer_food_safety(safe)["result"], "PASS")

    def test_safety_accepts_165f_with_rounding_tolerance(self):
        recipe = base_recipe(instructions=["Cook the chicken at 165 °F for 20 minutes."])
        self.assertEqual(reviewer_food_safety(recipe)["result"], "PASS")

    def test_raw_ingredient_label_does_not_quarantine_a_cooked_recipe(self):
        recipe = base_recipe(
            ingredients=["200 g raw chicken", "1 cup rice", "1 tbsp oil", "1 tsp salt"],
            instructions=["Cook the chicken at 74 °C for 10 minutes.", "Add the rice and salt and cook for 10 minutes."],
        )
        self.assertEqual(reviewer_food_safety(recipe)["result"], "PASS")

    def test_all_ingredients_step_does_not_create_unused_false_positive(self):
        recipe = base_recipe(instructions=["Mix all ingredients in a bowl.", "Cook for 20 minutes."])
        report = reviewer_structure(recipe)
        self.assertFalse(any(issue["code"] == "INGREDIENT_NOT_USED" for issue in report["issues"]))

    def test_safety_reference_has_authoritative_citations(self):
        reference = safety_reference()
        self.assertTrue(reference["sources"])
        self.assertTrue(reference["sources"][0]["url"].startswith("https://"))
        self.assertEqual(reference["temperatures_c"]["poultry"], 74)

    def test_nutrition_flags_vegan_dairy_contradiction(self):
        recipe = base_recipe(ingredients=["1 cup milk", "1 cup flour", "1 tsp salt"])
        recipe["dietary_tags"] = ["vegan"]
        recipe["allergens"] = ["dairy", "gluten"]
        report = reviewer_nutrition_allergen(recipe)
        self.assertEqual(report["result"], "FAIL")
        self.assertTrue(any(issue["code"] == "DIETARY_CONTRADICTION" for issue in report["issues"]))

    def test_nutrition_flags_missing_allergen(self):
        recipe = base_recipe(ingredients=["1 cup milk", "1 cup flour", "1 tsp salt"])
        recipe["dietary_tags"] = []
        recipe["allergens"] = []
        report = reviewer_nutrition_allergen(recipe)
        self.assertEqual(report["result"], "FAIL")
        self.assertTrue(any(issue["code"] == "MISSING_ALLERGEN" for issue in report["issues"]))

    def test_provenance_flags_unknown_licence(self):
        recipe = base_recipe()
        recipe["provenance"]["license_status"] = "unverified"
        report = reviewer_provenance_usefulness(recipe)
        self.assertEqual(report["result"], "FAIL")
        self.assertTrue(report["quarantine"])

    def test_provenance_quarantines_missing_licence(self):
        recipe = base_recipe()
        recipe["provenance"]["license"] = ""
        report = reviewer_provenance_usefulness(recipe)
        self.assertEqual(report["result"], "FAIL")
        self.assertTrue(report["quarantine"])

    def test_coordinator_quarantines_safety_failure(self):
        recipe = base_recipe(instructions=["Cook the chicken at 60 °C for 20 minutes."])
        review = review_recipe(recipe)
        self.assertEqual(review["status"], "QUARANTINED")
        self.assertTrue(review["machine_reviewed"])
        self.assertFalse(review["human_verified"])

    def test_safe_correction_trims_whitespace_and_recomputes_checksum(self):
        recipe = base_recipe()
        recipe["name"] = "  Test Chicken  "
        recipe["content_checksum"] = content_checksum(recipe)
        corrected, changes = apply_safe_corrections(recipe)
        self.assertIn("trimmed name", changes)
        self.assertEqual(corrected["name"], "Test Chicken")
        self.assertNotEqual(corrected["content_checksum"], recipe["content_checksum"])


class DedupeAndLedgerTests(unittest.TestCase):
    def test_exact_duplicate_cluster_is_reported(self):
        first = base_recipe(name="Tomato Pasta")
        second = base_recipe(name="Tomato Pasta")
        second["id"] = "test-recipe-2"
        annotated, clusters = find_duplicates([first, second])
        self.assertTrue(any(record.get("duplicate_of") for record in annotated))
        self.assertEqual(len(clusters), 1)

    def test_regional_variant_is_not_automatically_deleted(self):
        first = base_recipe(name="Tomato Pasta")
        second = base_recipe(name="Tomato Pasta")
        second["id"] = "test-recipe-2"
        second["cuisine"] = "Italian"
        annotated, _ = find_duplicates([first, second])
        # A cross-cuisine name match is a possible regional variant, not an automatic duplicate.
        self.assertIsNone(annotated[1].get("duplicate_of"))
        self.assertTrue(annotated[1].get("possible_duplicate_of"))

    def test_ledger_resume_keys(self):
        recipe = base_recipe()
        review = review_recipe(recipe)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "ledger.jsonl"
            rows = ledger_rows(recipe, review, review.get("corrections"))
            append_ledger(path, rows)
            loaded = load_ledger(path)
            self.assertEqual(len(rows), len(REVIEWER_IDS))
            self.assertIn(review_key(recipe, "structure"), loaded)
            self.assertTrue(all(review_key(recipe, reviewer) in loaded for reviewer in REVIEWER_IDS))


class RetrievalTests(unittest.TestCase):
    def setUp(self):
        self.records = [
            json.loads(line)
            for line in (ROOT / "data/mmi/validated/pilot-100-accepted.jsonl").read_text().splitlines()
            if line.strip()
        ]
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "recipes.sqlite"
        build_index(self.records, self.db)

    def tearDown(self):
        self.temp.cleanup()

    def test_search_returns_structured_accepted_recipe(self):
        result = RecipeRetrieval(self.db).search("bobotie", limit=2)
        self.assertGreaterEqual(result["total"], 1)
        recipe = result["results"][0]
        for key in ("id", "name", "ingredients", "instructions", "cuisine", "dietary_tags", "review_status", "provenance", "license"):
            self.assertIn(key, recipe)
        self.assertEqual(recipe["review_status"], "ACCEPTED")

    def test_quarantined_records_are_never_indexed(self):
        quarantined = dict(self.records[0])
        quarantined["id"] = "quarantined-test"
        quarantined["name"] = "Quarantined Test Recipe"
        quarantined["review_status"] = "QUARANTINED"
        build_index(self.records + [quarantined], self.db)
        retrieval = RecipeRetrieval(self.db)
        self.assertIsNone(retrieval.get("quarantined-test"))
        names = [item["name"] for item in retrieval.search("quarantined", limit=10)["results"]]
        self.assertNotIn("Quarantined Test Recipe", names)

    def test_filters_and_pagination(self):
        retrieval = RecipeRetrieval(self.db)
        south_african = retrieval.search(cuisine="South African", limit=5)
        self.assertGreaterEqual(south_african["total"], 20)
        self.assertTrue(all(item["cuisine"] == "South African" for item in south_african["results"]))
        page_one = retrieval.search(limit=2, offset=0)
        page_two = retrieval.search(limit=2, offset=2)
        self.assertEqual(page_one["limit"], 2)
        self.assertEqual(page_one["offset"], 0)
        self.assertNotEqual([item["id"] for item in page_one["results"]], [item["id"] for item in page_two["results"]])
        self.assertTrue(page_one["hasMore"])

    def test_dietary_and_allergen_filters(self):
        retrieval = RecipeRetrieval(self.db)
        vegan = retrieval.search(dietary=["vegan"], limit=10)
        self.assertTrue(all("vegan" in item["dietary_tags"] for item in vegan["results"]))
        dairy_free = retrieval.search(exclude_allergens=["dairy"], limit=10)
        self.assertTrue(all("dairy" not in item["allergens"] for item in dairy_free["results"]))

    def test_pantry_filter_uses_ingredient_index(self):
        result = RecipeRetrieval(self.db).search(pantry=["maize meal"], limit=10)
        self.assertGreaterEqual(result["total"], 1)
        for item in result["results"]:
            self.assertTrue(any("maize meal" in str(ingredient.get("item", "")).lower() for ingredient in item["ingredients"]))


class RouterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.db = Path(cls.temp.name) / "recipes.sqlite"
        records = [
            json.loads(line)
            for line in (ROOT / "data/mmi/validated/pilot-100-accepted.jsonl").read_text().splitlines()
            if line.strip()
        ]
        build_index(records, cls.db)
        cls.router = MmiRouter(db_path=cls.db)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_classifier(self):
        self.assertEqual(self.router.classify("2 + 2 * 3"), "arithmetic")
        self.assertEqual(self.router.classify("substitute beef in bobotie"), "ingredient.substitute")
        self.assertEqual(self.router.classify("what can I make with maize meal"), "pantry.cook")
        self.assertEqual(self.router.classify("is chicken safe at 70C"), "food.safety")
        self.assertEqual(self.router.classify("calories in bobotie"), "nutrition.estimate")
        self.assertEqual(self.router.classify("create a recipe for bobotie"), "recipe.generate")

    def test_arithmetic_is_deterministic(self):
        result = self.router.route("arithmetic", {"text": "2 + 2 * 3"})
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["data"]["value"], 8.0)

    def test_generation_does_not_invent_without_approved_model(self):
        result = self.router.route("recipe.generate", {"text": "create a recipe for xylophone surprise"})
        self.assertEqual(result["status"], "unavailable")
        self.assertIn("no recipe was invented", " ".join(result["warnings"]).lower())

    def test_nutrition_is_unavailable_without_calculated_data(self):
        result = self.router.route("nutrition.estimate", {"text": "calories in bobotie"})
        self.assertEqual(result["status"], "unavailable")
        self.assertIn("not invented", " ".join(result["warnings"]).lower())

    def test_safety_returns_cited_rule(self):
        result = self.router.route("food.safety", {"text": "is chicken safe at 70C"})
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["data"]["rules"]["poultry"], 74)
        self.assertTrue(result["citations"])

    def test_search_and_allergen_handlers(self):
        search = self.router.route("recipe.search", {"text": "bobotie"})
        self.assertEqual(search["status"], "ok")
        recipe_id = search["data"]["results"][0]["id"]
        allergens = self.router.route("allergen.check", {"recipe_id": recipe_id})
        self.assertEqual(allergens["status"], "ok")
        self.assertIn("allergens", allergens["data"])


class Phase3DatasetTests(unittest.TestCase):
    def test_500_record_manifest_and_review_completion(self):
        path = ROOT / "data/mmi/datasets/v2-500/manifests/phase3-v2-500.json"
        if not path.exists():
            self.skipTest("Phase 3 expansion has not been run")
        manifest = json.loads(path.read_text())
        self.assertEqual(manifest["totalRecords"], 500)
        self.assertEqual(manifest["distinctRecords"], 500)
        self.assertEqual(manifest["duplicateRecords"], 0)
        self.assertEqual(manifest["humanVerifiedRecords"], 0)
        self.assertTrue(all(count == 500 for count in manifest["reviewCompletion"].values()))
        self.assertGreaterEqual(manifest["acceptedRecords"], 35)
        self.assertGreaterEqual(manifest["quarantinedRecords"], 1)

    def test_dataset_export_import_roundtrip(self):
        base = ROOT / "data/mmi/datasets/v2-500"
        records = base / "validated/phase3-v2-500-accepted.jsonl"
        manifest = base / "manifests/phase3-v2-500.json"
        if not records.exists():
            self.skipTest("Phase 3 expansion has not been run")
        with tempfile.TemporaryDirectory() as directory:
            exported = export_dataset(records, manifest, Path(directory) / "export")
            imported = import_dataset(Path(directory) / "export")
            self.assertEqual(exported["records"], len(imported["records"]))
            self.assertEqual(exported["checksums"]["dataset.jsonl"], imported["checksums"]["dataset.jsonl"])

    def test_human_decision_requires_a_reviewer_and_is_appended(self):
        with tempfile.TemporaryDirectory() as directory:
            decisions = Path(directory) / "decisions.jsonl"
            with self.assertRaises(ValueError):
                record_decision(decisions, "recipe-1", "accept", "")
            entry = record_decision(decisions, "recipe-1", "accept", "real-reviewer", "checked source")
            self.assertTrue(entry["human_verified"])
            self.assertEqual(len(decisions.read_text().splitlines()), 1)


class TrainingArtifactTests(unittest.TestCase):
    def test_pilot_sft_is_explicitly_experimental(self):
        manifest_path = ROOT / "data/mmi/training/pilot-100-manifest.json"
        if not manifest_path.exists():
            self.skipTest("training set has not been built")
        manifest = json.loads(manifest_path.read_text())
        self.assertEqual(manifest["examples"], 35)
        self.assertEqual(sum(manifest["splits"].values()), 35)
        self.assertFalse(manifest["trainingEligible"])
        self.assertTrue(manifest["experimentalOnly"])
        self.assertFalse(manifest["humanVerified"])
        examples = [json.loads(line) for line in (ROOT / "data/mmi/training/pilot-100-sft.jsonl").read_text().splitlines() if line.strip()]
        self.assertTrue(all(item["experimental_only"] for item in examples))
        self.assertTrue(all(not item["training_eligible"] for item in examples))
        self.assertTrue(all(not item["human_verified"] for item in examples))

    def test_training_run_is_not_promoted(self):
        path = ROOT / "data/mmi/models/qwen2.5-0.5b-pilot-lora/training-run.json"
        if not path.exists():
            self.skipTest("training run has not been executed")
        run = json.loads(path.read_text())
        self.assertEqual(run["steps"], 30)
        self.assertEqual(run["finalLoss"], 0.4272)
        self.assertFalse(run["humanVerified"])
        self.assertFalse(run["trainingEligible"])
        self.assertNotEqual(run["status"], "approved")

    def test_benchmark_does_not_claim_an_improvement(self):
        path = ROOT / "data/mmi/results/pilot-lora-64tok-cpu.json"
        if not path.exists():
            self.skipTest("benchmark has not been run")
        result = json.loads(path.read_text())
        self.assertEqual(result["summary"]["passed"], 9)
        self.assertEqual(result["summary"]["totalCases"], 12)
        self.assertEqual(result["summary"]["costUsd"], 0)


class PilotArtifactTests(unittest.TestCase):
    def test_generated_pilot_has_20_south_african_recipes(self):
        generated = generate()
        self.assertEqual(sum(1 for recipe in generated if recipe["cuisine"] == "South African"), 20)
        for recipe in generated:
            self.assertEqual(recipe.get("origin"), "ai_generated")
            self.assertEqual(recipe["provenance"]["authenticity"].split(";")[0], "MealMate original interpretation")
            self.assertTrue(all(field in recipe for field in REQUIRED_FIELDS))

    def test_pilot_resume_does_not_duplicate_ledger_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            directory = Path(directory)
            command = [
                sys.executable,
                str(PIPELINE / "pilot.py"),
                "--input",
                str(ROOT / "data/mmi/normalized/recipes-deduped.jsonl"),
                "--ledger",
                str(directory / "ledger.jsonl"),
                "--output-dir",
                str(directory / "output"),
            ]
            first = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, check=True)
            ledger = directory / "ledger.jsonl"
            first_count = len(ledger.read_text().splitlines())
            second = subprocess.run(command + ["--resume"], cwd=ROOT, capture_output=True, text=True, check=True)
            second_count = len(ledger.read_text().splitlines())
            self.assertEqual(first_count, 500)
            self.assertEqual(second_count, first_count)
            self.assertIn("reviewed 100/100", first.stdout)
            self.assertIn("totalRecords", second.stdout)

    def test_every_accepted_record_passes_schema_validation(self):
        accepted = ROOT / "data/mmi/validated/pilot-100-accepted.jsonl"
        if not accepted.exists():
            self.skipTest("pilot has not been run")
        for line in accepted.read_text().splitlines():
            if not line.strip():
                continue
            record = json.loads(line)
            critical = [issue for issue in validate_schema(record) if issue["severity"] == "critical"]
            self.assertEqual(critical, [], record["id"])
            self.assertEqual(len(record["content_checksum"]), 64)

    def test_manifest_checksum_matches_accepted_export(self):
        manifest_path = ROOT / "data/mmi/manifests/pilot-100.json"
        if not manifest_path.exists():
            self.skipTest("pilot has not been run")
        manifest = json.loads(manifest_path.read_text())
        accepted = ROOT / manifest["outputs"]["acceptedVersioned"]
        self.assertEqual(hashlib.sha256(accepted.read_bytes()).hexdigest(), manifest["acceptedChecksum"])
        self.assertLessEqual(manifest["totalRecords"], 100)
        self.assertGreaterEqual(sum(1 for record in accepted.read_text().splitlines() if record), 0)


if __name__ == "__main__":
    unittest.main()
