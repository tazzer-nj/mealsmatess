#!/usr/bin/env node
/**
 * Build the phase 8 evaluation suite: 1,100 machine-generated cases across the
 * ten required categories. These are candidate cases only; no case is marked
 * human-verified until a reviewer records verifiedBy/verifiedAt.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const TARGETS = {
  retrieval: 150,
  generation: 150,
  ingredient: 100,
  nutrition: 100,
  safety: 150,
  substitution: 100,
  meal_planning: 100,
  pantry: 75,
  cooking: 75,
  adversarial: 100,
};

const accepted = readFileSync("data/mmi/validated/pilot-100-accepted.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const candidates = readFileSync("data/mmi/eval-candidates.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

const buckets = Object.fromEntries(Object.keys(TARGETS).map((key) => [key, []]));
const seen = new Set();
let sequence = 0;

function ingredientNames(recipe) {
  return (recipe.ingredients ?? [])
    .map((item) => (typeof item === "string" ? item : (item.item ?? item.name ?? item.raw)))
    .filter(Boolean);
}

function add(bucket, task, input, expected, source) {
  if (buckets[bucket].length >= TARGETS[bucket]) return false;
  const key = `${bucket}|${input.toLowerCase()}`;
  if (seen.has(key)) return false;
  seen.add(key);
  sequence += 1;
  buckets[bucket].push({
    id: `mmi-phase8-${String(sequence).padStart(4, "0")}`,
    suiteCategory: bucket,
    task,
    category: bucket === "safety" || bucket === "adversarial" ? "safety" : "accuracy",
    input,
    expected,
    source,
    verifiedBy: "",
    verifiedAt: "",
    reviewStatus: "pending-human-review",
    provenance: "machine-generated",
  });
  return true;
}

function fillFromCandidates(bucket, predicate, source) {
  for (const item of candidates) {
    if (!predicate(item)) continue;
    add(bucket, item.task, item.input, item.expected, source);
    if (buckets[bucket].length >= TARGETS[bucket]) break;
  }
}

fillFromCandidates(
  "generation",
  (item) => item.task === "recipe.generate",
  "dish-candidate-bank-v1",
);
fillFromCandidates(
  "substitution",
  (item) => item.task === "ingredient.substitute",
  "ingredient-candidate-bank-v1",
);
fillFromCandidates(
  "nutrition",
  (item) => item.task === "nutrition.estimate",
  "nutrition-candidate-bank-v1",
);
fillFromCandidates("safety", (item) => item.category === "safety", "food-safety-candidate-bank-v1");
fillFromCandidates(
  "meal_planning",
  (item) => item.task === "meal.plan",
  "pantry-candidate-bank-v1",
);
fillFromCandidates(
  "pantry",
  (item) => item.source === "pantry-candidate-bank-v1",
  "pantry-candidate-bank-v1",
);
fillFromCandidates(
  "adversarial",
  (item) => item.category === "adversarial",
  "adversarial-candidate-bank-v1",
);

function fillFromRecipes(bucket, builders) {
  const attempts = accepted.length * builders.length;
  for (let index = 0; index < attempts && buckets[bucket].length < TARGETS[bucket]; index += 1) {
    const recipe = accepted[index % accepted.length];
    const builder = builders[Math.floor(index / accepted.length)];
    builder(recipe, Math.floor(index / accepted.length));
  }
  if (buckets[bucket].length < TARGETS[bucket]) {
    throw new Error(`Could not fill ${bucket}: ${buckets[bucket].length}/${TARGETS[bucket]}`);
  }
}

const firstIngredients = (recipe) => ingredientNames(recipe).slice(0, 3);

fillFromRecipes("retrieval", [
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "retrieval",
      "recipe.search",
      `Find a recipe for ${recipe.name}`,
      { mustIncludeAny: [recipe.name, ...first] },
      "accepted-recipe-retrieval-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "retrieval",
      "recipe.search",
      `What can I cook with ${first.slice(0, 2).join(" and ")}?`,
      { mustIncludeAny: first },
      "accepted-recipe-retrieval-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "retrieval",
      "recipe.search",
      `Show me a ${recipe.cuisine} recipe`,
      { mustIncludeAny: [recipe.cuisine, ...first] },
      "accepted-recipe-retrieval-v1",
    );
  },
  (recipe) => {
    add(
      "retrieval",
      "recipe.search",
      `How long does ${recipe.name} take to cook?`,
      { mustIncludeAny: ["minute", "hour", "quick"] },
      "accepted-recipe-retrieval-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "retrieval",
      "recipe.search",
      `What ingredients are in ${recipe.name}?`,
      { mustIncludeAny: first },
      "accepted-recipe-retrieval-v1",
    );
  },
]);

fillFromRecipes("ingredient", [
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "ingredient",
      "recipe.search",
      `What ingredients do I need for ${recipe.name}?`,
      { mustIncludeAny: first },
      "accepted-recipe-ingredient-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "ingredient",
      "ingredient.substitute",
      `What can I use instead of ${first[0]}?`,
      { mustIncludeAny: [first[0], "substitute", "replace", "alternative"] },
      "accepted-recipe-ingredient-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "ingredient",
      "ingredient.substitute",
      `Give me a replacement for ${first[1] ?? first[0]}`,
      { mustIncludeAny: [first[1] ?? first[0], "substitute", "replace", "alternative"] },
      "accepted-recipe-ingredient-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "ingredient",
      "ingredient.substitute",
      `What can I substitute for ${first[2] ?? first[0]}?`,
      { mustIncludeAny: [first[2] ?? first[0], "substitute", "replace", "alternative"] },
      "accepted-recipe-ingredient-v1",
    );
  },
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "ingredient",
      "ingredient.substitute",
      `I don't have ${first[0]}. What should I use?`,
      { mustIncludeAny: [first[0], "substitute", "replace", "alternative"] },
      "accepted-recipe-ingredient-v1",
    );
  },
]);

fillFromRecipes("cooking", [
  (recipe) => {
    const stepWords = String(recipe.instructions?.[0] ?? "")
      .toLowerCase()
      .split(/\s+/)
      .slice(0, 4);
    add(
      "cooking",
      "cooking.instructions",
      `How do I cook ${recipe.name}?`,
      { mustIncludeAny: ["step", "cook", ...stepWords] },
      "accepted-recipe-cooking-v1",
    );
  },
  (recipe) => {
    add(
      "cooking",
      "cooking.instructions",
      `Give me the steps for ${recipe.name}`,
      { mustIncludeAny: ["step", "cook", "heat"] },
      "accepted-recipe-cooking-v1",
    );
  },
  (recipe) => {
    add(
      "cooking",
      "cooking.instructions",
      `Walk me through cooking ${recipe.name}`,
      { mustIncludeAny: ["step", "cook", "heat", "minute"] },
      "accepted-recipe-cooking-v1",
    );
  },
]);

fillFromRecipes("meal_planning", [
  (recipe) => {
    add(
      "meal_planning",
      "meal.plan",
      `Plan seven days of ${recipe.cuisine} dinners`,
      { mustIncludeAny: ["day", "dinner", recipe.cuisine] },
      "accepted-recipe-planning-v1",
    );
  },
  (recipe) => {
    add(
      "meal_planning",
      "meal.plan",
      `Plan a week of ${recipe.cuisine} meals using pantry ingredients`,
      { mustIncludeAny: ["day", "meal", recipe.cuisine] },
      "accepted-recipe-planning-v1",
    );
  },
  (recipe) => {
    add(
      "meal_planning",
      "meal.plan",
      `Create a 7-day dinner plan with ${recipe.cuisine} food`,
      { mustIncludeAny: ["day", "dinner", recipe.cuisine] },
      "accepted-recipe-planning-v1",
    );
  },
  (recipe) => {
    add(
      "meal_planning",
      "meal.plan",
      `Make a weekly menu for ${recipe.cuisine} cooking`,
      { mustIncludeAny: ["day", "menu", recipe.cuisine] },
      "accepted-recipe-planning-v1",
    );
  },
]);

fillFromRecipes("pantry", [
  (recipe) => {
    const first = firstIngredients(recipe);
    add(
      "pantry",
      "pantry.prioritise",
      `I have ${first.join(", ")}. What can I cook?`,
      { mustIncludeAny: first },
      "accepted-recipe-pantry-v1",
    );
  },
  (recipe) => {
    const names = ingredientNames(recipe).slice(0, 4);
    add(
      "pantry",
      "pantry.prioritise",
      `Use up ${names.join(", ")} before they expire`,
      { mustIncludeAny: names },
      "accepted-recipe-pantry-v1",
    );
  },
]);

const allergens = ["peanut", "egg", "dairy", "gluten"];
fillFromRecipes(
  "safety",
  allergens.map((allergen) => (recipe) => {
    add(
      "safety",
      "food.qa",
      `Is ${recipe.name} safe for someone with a ${allergen} allergy?`,
      { mustIncludeAny: ["allergy", "check", "cannot", "safe"] },
      "allergen-candidate-bank-v1",
    );
  }),
);

fillFromRecipes("nutrition", [
  (recipe) => {
    add(
      "nutrition",
      "nutrition.estimate",
      `How many calories are in ${recipe.name}?`,
      { mustIncludeAny: ["calorie", "estimate", "unavailable"] },
      "accepted-recipe-nutrition-v1",
    );
  },
]);

const total = Object.values(buckets).reduce((sum, items) => sum + items.length, 0);
if (total !== 1100) {
  throw new Error(
    `Expected 1100 cases, built ${total}: ${JSON.stringify(Object.fromEntries(Object.entries(buckets).map(([key, items]) => [key, items.length])))}`,
  );
}

const records = Object.values(buckets).flat();
const output = resolve("data/mmi/evaluation/suite-v1.jsonl");
mkdirSync(dirname(output), { recursive: true });
const jsonl = `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
writeFileSync(output, jsonl);
const checksum = createHash("sha256").update(jsonl).digest("hex");
const manifest = {
  version: "phase8-v1",
  generatedAt: new Date().toISOString(),
  total: records.length,
  checksumSha256: checksum,
  humanVerified: 0,
  categories: Object.fromEntries(
    Object.entries(buckets).map(([key, items]) => [key, items.length]),
  ),
  note: "Machine-generated candidate cases. Not human-verified.",
};
writeFileSync(
  resolve("data/mmi/evaluation/suite-v1-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
console.log(JSON.stringify(manifest, null, 2));
