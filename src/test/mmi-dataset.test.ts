import { describe, expect, it } from "vitest";
import {
  assertTrainingSafe,
  canUseForTraining,
  datasetReadiness,
  validateDatasetRecord,
} from "@/lib/mmi/dataset";
import type { MmiDatasetRecord } from "@/lib/mmi/types";

const checksum = "a".repeat(64);

function record(overrides: Partial<MmiDatasetRecord> = {}): MmiDatasetRecord {
  return {
    id: "ingredient-tomato",
    kind: "ingredient",
    provenance: "public-data",
    payload: { name: "tomato", waterGPer100g: 94.5 },
    source: {
      name: "USDA FoodData Central",
      url: "https://fdc.nal.usda.gov/",
      license: "public-domain",
      retrievedAt: "2026-01-01T00:00:00Z",
      checksumSha256: checksum,
    },
    validation: {
      status: "human-verified",
      reviewer: "qa",
      reviewedAt: "2026-01-02T00:00:00Z",
    },
    createdAt: "2026-01-02T00:00:00Z",
    ...overrides,
  };
}

describe("MMI dataset provenance", () => {
  it("accepts a sourced, licensed and human-verified record", () => {
    expect(validateDatasetRecord(record())).toEqual([]);
    expect(canUseForTraining(record())).toBe(true);
  });

  it("rejects records without a checksum or with an unknown licence", () => {
    const errors = validateDatasetRecord(
      record({
        source: {
          ...record().source,
          checksumSha256: "",
          license: "unknown" as never,
        },
      }),
    );
    expect(errors.join(" ")).toMatch(/checksum/i);
    expect(errors.join(" ")).toMatch(/licen[cs]e/i);
  });

  it("does not let unverified AI output become training data", () => {
    const aiRecord = record({
      provenance: "ai-generated",
      validation: { status: "machine-checked" },
    });
    expect(canUseForTraining(aiRecord)).toBe(false);
    expect(() => assertTrainingSafe([aiRecord])).toThrow(/not safe for training/i);
  });

  it("summarises dataset readiness honestly", () => {
    const readiness = datasetReadiness([
      record(),
      record({ id: "machine", validation: { status: "machine-checked" } }),
      record({ id: "rejected", validation: { status: "rejected" } }),
    ]);
    expect(readiness).toMatchObject({
      total: 3,
      humanVerified: 1,
      machineChecked: 1,
      rejected: 1,
      trainable: 1,
    });
  });
});
