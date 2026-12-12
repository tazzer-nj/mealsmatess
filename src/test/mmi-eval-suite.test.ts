import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const suitePath = "data/mmi/evaluation/suite-v1.jsonl";
const manifestPath = "data/mmi/evaluation/suite-v1-manifest.json";

describe("MMI phase 8 evaluation suite", () => {
  const raw = readFileSync(suitePath, "utf8");
  const records = raw
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    total: number;
    humanVerified: number;
    checksumSha256: string;
    categories: Record<string, number>;
  };

  it("contains the required 1,100 candidate cases", () => {
    expect(records).toHaveLength(1_100);
    expect(manifest.total).toBe(1_100);
    expect(manifest.humanVerified).toBe(0);
  });

  it("matches the required category counts", () => {
    expect(manifest.categories).toEqual({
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
    });
  });

  it("keeps every case machine-generated and unverified", () => {
    for (const record of records) {
      expect(record["verifiedBy"]).toBe("");
      expect(record["verifiedAt"]).toBe("");
      expect(record["reviewStatus"]).toBe("pending-human-review");
      expect(record["provenance"]).toBe("machine-generated");
      expect(typeof record["input"]).toBe("string");
      expect(record["expected"]).toBeTruthy();
    }
  });

  it("matches the recorded checksum", () => {
    expect(createHash("sha256").update(raw).digest("hex")).toBe(manifest.checksumSha256);
  });
});
