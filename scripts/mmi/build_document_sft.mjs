#!/usr/bin/env node
/**
 * Build instruction-tuning examples from the free/open recipe document corpus.
 * Splits are assigned by source document id so one recipe cannot leak across
 * train, validation and test. The output is experimental, not human-verified.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SYSTEM =
  "You are Mia, MealMate's practical food assistant. Be concise, accurate and explicit when a value is an estimate. Respect allergies and dietary restrictions. Do not invent ingredients.";

const recipes = readFileSync("data/mmi/normalized/all-recipes.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

function splitFor(id) {
  const bucket =
    Number.parseInt(createHash("sha256").update(id).digest("hex").slice(0, 8), 16) % 10;
  return bucket < 8 ? "train" : bucket < 9 ? "validation" : "test";
}

function ingredientLine(item) {
  if (typeof item === "string") return item;
  return [item.quantity, item.unit, item.item ?? item.raw].filter(Boolean).join(" ").trim();
}

function recipeBody(recipe) {
  const ingredients = (recipe.ingredients ?? []).map(ingredientLine).filter(Boolean);
  const steps = recipe.instructions ?? recipe.steps ?? [];
  return [
    recipe.name,
    "",
    "Ingredients:",
    ...ingredients.map((item) => `- ${item}`),
    "",
    "Method:",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2200);
}

const examples = [];
function add(recipe, task, question, answer) {
  examples.push({
    id: `${recipe.id}-${task}`,
    task,
    split: splitFor(recipe.id),
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: question },
      { role: "assistant", content: answer },
    ],
    recordId: recipe.id,
    dataset_version: recipe.dataset_version ?? "mmi-documents-v1",
    license: recipe.provenance?.license ?? "unknown",
    provenance: recipe.provenance?.source_type ?? "public-data",
    training_eligible: false,
    experimental_only: true,
    human_verified: false,
    note: "Experimental only: generated from machine-reviewed free/open recipe documents. Do not promote.",
  });
}

for (const recipe of recipes) {
  const ingredients = (recipe.ingredients ?? []).map(ingredientLine).filter(Boolean);
  const steps = recipe.instructions ?? recipe.steps ?? [];
  if (!recipe.name || ingredients.length === 0 || steps.length === 0) continue;
  add(recipe, "recipe.generate", `Create a concise recipe for ${recipe.name}.`, recipeBody(recipe));
  add(
    recipe,
    "recipe.ingredients",
    `What ingredients do I need for ${recipe.name}?`,
    `${recipe.name} uses:\n${ingredients.map((item) => `- ${item}`).join("\n")}`,
  );
  add(
    recipe,
    "cooking.instructions",
    `How do I cook ${recipe.name}?`,
    steps.map((step, index) => `${index + 1}. ${step}`).join("\n"),
  );
  add(
    recipe,
    "cuisine.identify",
    `Which cuisine is ${recipe.name} from?`,
    `${recipe.name} is from ${recipe.cuisine ?? "International"} cuisine.`,
  );
}

const output = resolve("data/mmi/training/documents-sft.jsonl");
mkdirSync(dirname(output), { recursive: true });
const jsonl = `${examples.map((example) => JSON.stringify(example)).join("\n")}\n`;
writeFileSync(output, jsonl);
const counts = examples.reduce((acc, example) => {
  acc[example.split] = (acc[example.split] ?? 0) + 1;
  return acc;
}, {});
const manifest = {
  version: "mmi-documents-sft-v1",
  generatedAt: new Date().toISOString(),
  source: "data/mmi/normalized/all-recipes.jsonl",
  examples: examples.length,
  splits: counts,
  checksumSha256: createHash("sha256").update(jsonl).digest("hex"),
  trainingEligible: false,
  experimentalOnly: true,
  humanVerified: false,
  note: "Machine-generated SFT from free/open recipe documents. Experimental only.",
};
writeFileSync(
  resolve("data/mmi/training/documents-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
console.log(JSON.stringify(manifest, null, 2));
