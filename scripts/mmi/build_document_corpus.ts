#!/usr/bin/env tsx
/**
 * Build the MMI document corpus from free/open recipe sources, the FAQ bank and
 * the food-safety reference. Outputs are machine-reviewed documents, not
 * human-verified facts.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { listMmiFaqDocuments } from "../../src/lib/mmi/faq";

type Recipe = {
  id: string;
  name?: string;
  description?: string;
  cuisine?: string;
  ingredients?: Array<{ raw?: string; item?: string; quantity?: string; unit?: string }>;
  instructions?: string[];
  steps?: string[];
  provenance?: { license?: string; source_url?: string | null; source_name?: string };
};

const normalized = readFileSync("data/mmi/normalized/all-recipes.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as Recipe);
const raw = readFileSync("data/mmi/raw/wikibooks-cookbook-900.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(
    (line) =>
      JSON.parse(line) as {
        id: string;
        title: string;
        text: string;
        source: { license: string; url: string; name: string };
      },
  );
const safety = JSON.parse(readFileSync("data/mmi/reference/food-safety.json", "utf8"));

function checksum(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

const documents: Array<Record<string, unknown>> = [];

for (const recipe of normalized) {
  const text = [
    recipe.name,
    recipe.description,
    recipe.cuisine,
    ...(recipe.ingredients ?? []).map(
      (item) => item.raw ?? `${item.quantity ?? ""} ${item.unit ?? ""} ${item.item ?? ""}`.trim(),
    ),
    ...(recipe.instructions ?? recipe.steps ?? []),
  ]
    .filter(Boolean)
    .join("\n");
  documents.push({
    id: `recipe:${recipe.id}`,
    kind: "recipe",
    title: recipe.name ?? recipe.id,
    text,
    source: recipe.provenance?.source_name ?? "MealMate accepted recipe corpus",
    license: recipe.provenance?.license ?? "original",
    licenseUrl: null,
    provenance: "public-data",
    checksumSha256: checksum(text),
  });
}

for (const item of raw) {
  const text = item.text
    .replace(/File:[^\n]+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  documents.push({
    id: `recipe:${item.id}`,
    kind: "recipe",
    title: item.title.replace(/^Cookbook:/, ""),
    text,
    source: item.source.name,
    license: item.source.license,
    licenseUrl: item.source.url,
    provenance: "public-data",
    checksumSha256: checksum(text),
  });
}

for (const faq of listMmiFaqDocuments()) {
  documents.push({
    id: `faq:${faq.id}`,
    kind: "faq",
    title: faq.id.replace(/-/g, " "),
    text: faq.answer,
    source: "MealMate MMI FAQ bank",
    license: "original",
    licenseUrl: null,
    citations: faq.citations ?? [],
    provenance: "machine-reviewed",
    checksumSha256: checksum(faq.answer),
  });
}

const safetyText = JSON.stringify(safety, null, 2);
documents.push({
  id: "food-safety:usda-fsis",
  kind: "food-safety",
  title: "USDA FSIS safe temperatures and storage reference",
  text: safetyText,
  source: "USDA FSIS",
  license: "public-domain",
  licenseUrl: safety.sources?.[0]?.url ?? null,
  provenance: "public-data",
  checksumSha256: checksum(safetyText),
});

const byId = new Map<string, Record<string, unknown>>();
for (const document of documents) {
  const id = String(document.id);
  if (!byId.has(id)) byId.set(id, document);
}
const uniqueDocuments = [...byId.values()];

const output = resolve("data/mmi/documents/corpus.jsonl");
mkdirSync(dirname(output), { recursive: true });
const jsonl = `${uniqueDocuments.map((document) => JSON.stringify(document)).join("\n")}\n`;
writeFileSync(output, jsonl);
const manifest = {
  version: "mmi-documents-v1",
  generatedAt: new Date().toISOString(),
  total: uniqueDocuments.length,
  byKind: uniqueDocuments.reduce<Record<string, number>>((counts, document) => {
    const kind = String(document.kind);
    counts[kind] = (counts[kind] ?? 0) + 1;
    return counts;
  }, {}),
  checksumSha256: checksum(jsonl),
  humanVerified: 0,
  note: "Machine-reviewed document corpus. Free/open sources plus MealMate FAQ and USDA FSIS reference.",
};
writeFileSync(
  resolve("data/mmi/documents/manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
console.log(JSON.stringify(manifest, null, 2));
