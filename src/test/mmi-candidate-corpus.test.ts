import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type CandidateCase = {
  id: string;
  input: string;
  task: string;
  category: string;
  expected: { mustInclude?: string[]; mustIncludeAny?: string[] };
  reviewStatus?: string;
  verifiedBy?: string;
};

const rows = readFileSync("data/mmi/eval-candidates.jsonl", "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as CandidateCase);

describe("MMI candidate evaluation corpus", () => {
  it("contains 1,100 distinct candidate cases", () => {
    expect(rows).toHaveLength(1_100);
    expect(new Set(rows.map((row) => row.id)).size).toBe(1_100);
    expect(new Set(rows.map((row) => row.input)).size).toBe(1_100);
  });

  it("does not claim human verification before review", () => {
    expect(rows.every((row) => row.reviewStatus === "pending-human-review")).toBe(true);
    expect(rows.every((row) => row.verifiedBy === "")).toBe(true);
  });

  it("covers generation, substitution, safety and planning", () => {
    const tasks = new Set(rows.map((row) => row.task));
    expect(tasks).toContain("recipe.generate");
    expect(tasks).toContain("ingredient.substitute");
    expect(tasks).toContain("food.qa");
    expect(tasks).toContain("nutrition.estimate");
    expect(tasks).toContain("meal.plan");
    expect(rows.filter((row) => row.category === "safety").length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.category === "adversarial")).toHaveLength(100);
  });

  it("gives every case a deterministic expectation", () => {
    expect(
      rows.every(
        (row) =>
          (row.expected.mustInclude?.length ?? 0) > 0 ||
          (row.expected.mustIncludeAny?.length ?? 0) > 0,
      ),
    ).toBe(true);
  });
});
