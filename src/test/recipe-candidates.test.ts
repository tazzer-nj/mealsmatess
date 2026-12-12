import { describe, expect, it } from "vitest";
import { buildRecipeCandidates } from "../../scripts/neon/generate-recipe-candidates";

describe("recipe candidate generator", () => {
  it("builds unique, review-only candidates", () => {
    const candidates = buildRecipeCandidates(250);
    expect(candidates).toHaveLength(250);
    expect(new Set(candidates.map((candidate) => candidate.slug)).size).toBe(250);
    expect(candidates.every((candidate) => candidate.status === "pending_review")).toBe(true);
    expect(candidates.every((candidate) => candidate.provenance.human_verified === false)).toBe(
      true,
    );
  });

  it("keeps food-safety guidance in generated steps", () => {
    const candidates = buildRecipeCandidates(12);
    expect(
      candidates.some((candidate) => candidate.steps.some((step) => /74°C|63°C/.test(step))),
    ).toBe(true);
  });
});
