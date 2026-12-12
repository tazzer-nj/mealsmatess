import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readJsonl = (path: string) =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe("MMI free-source document corpus", () => {
  const raw = readFileSync("data/mmi/documents/corpus.jsonl", "utf8");
  const documents = readJsonl("data/mmi/documents/corpus.jsonl");
  const manifest = JSON.parse(readFileSync("data/mmi/documents/manifest.json", "utf8")) as {
    total: number;
    byKind: Record<string, number>;
    checksumSha256: string;
    humanVerified: number;
  };

  it("contains recipes, FAQ answers and food-safety reference documents", () => {
    expect(manifest.total).toBe(documents.length);
    expect(manifest.byKind["recipe"]).toBeGreaterThan(900);
    expect(manifest.byKind["faq"]).toBeGreaterThan(100);
    expect(manifest.byKind["food-safety"]).toBe(1);
    expect(manifest.humanVerified).toBe(0);
  });

  it("uses unique document ids", () => {
    const ids = documents.map((document) => document["id"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("records provenance and a checksum for every document", () => {
    for (const document of documents) {
      expect(document["id"]).toBeTruthy();
      expect(document["kind"]).toBeTruthy();
      expect(document["text"]).toBeTruthy();
      expect(document["source"]).toBeTruthy();
      expect(document["license"]).toBeTruthy();
      expect(document["checksumSha256"]).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("matches the recorded corpus checksum", () => {
    expect(createHash("sha256").update(raw).digest("hex")).toBe(manifest.checksumSha256);
  });
});

describe("MMI document SFT set", () => {
  const raw = readFileSync("data/mmi/training/documents-sft.jsonl", "utf8");
  const examples = readJsonl("data/mmi/training/documents-sft.jsonl");
  const manifest = JSON.parse(
    readFileSync("data/mmi/training/documents-manifest.json", "utf8"),
  ) as {
    examples: number;
    splits: Record<string, number>;
    checksumSha256: string;
    trainingEligible: boolean;
    humanVerified: boolean;
  };

  it("keeps document splits disjoint and marked experimental", () => {
    const trainIds = new Set(
      examples.filter((item) => item["split"] === "train").map((item) => item["recordId"]),
    );
    const testIds = examples
      .filter((item) => item["split"] === "test")
      .map((item) => item["recordId"]);
    for (const id of testIds) expect(trainIds.has(id)).toBe(false);
    expect(manifest.trainingEligible).toBe(false);
    expect(manifest.humanVerified).toBe(false);
    expect(examples.every((item) => item["experimental_only"] === true)).toBe(true);
  });

  it("matches the recorded SFT counts and checksum", () => {
    expect(manifest.examples).toBe(examples.length);
    expect(manifest.splits["train"]).toBeGreaterThan(500);
    expect(manifest.splits["test"]).toBeGreaterThan(20);
    expect(createHash("sha256").update(raw).digest("hex")).toBe(manifest.checksumSha256);
  });
});
