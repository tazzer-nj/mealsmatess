import { describe, expect, it } from "vitest";
import {
  MMI_CAPABILITIES,
  capabilityForTask,
  validateCapabilityOutput,
} from "@/lib/mmi/capabilities";
import {
  buildShoppingList,
  formatShoppingList,
  parseIngredient,
  scaleIngredientLines,
} from "@/lib/mmi/ingredients";
import {
  dedupeTeacherCandidates,
  exportTrainingJsonl,
  teacherExampleChecksum,
  validateTeacherCandidate,
  type TeacherExample,
} from "@/lib/mmi/parent/teacher-pipeline.server";
import {
  parentTelemetrySnapshot,
  recordParentEvent,
  resetParentTelemetryForTests,
} from "@/lib/mmi/parent/parent-telemetry.server";
import { safeFallbackReply } from "@/lib/mmi/parent/fallback-manager.server";
import { reviewParentResponse } from "@/lib/mmi/parent/response-reviewer.server";
import { runSpecialistCapability } from "@/lib/mmi/specialists.server";

describe("MMI capability registry", () => {
  it("defines 15 unique capabilities with modes and tasks", () => {
    expect(MMI_CAPABILITIES).toHaveLength(15);
    expect(new Set(MMI_CAPABILITIES.map((capability) => capability.id)).size).toBe(15);
    expect(capabilityForTask("food.safety").mode).toBe("deterministic");
    expect(capabilityForTask("nutrition.estimate").mode).toBe("parent");
    expect(capabilityForTask("recipe.search").mode).toBe("retrieval");
    expect(capabilityForTask("ingredient.substitute").safetyCritical).toBe(true);
  });

  it("returns capability-specific safe fallbacks", () => {
    expect(safeFallbackReply(capabilityForTask("recipe.search"))).toContain("saved recipes");
    expect(safeFallbackReply(capabilityForTask("nutrition.estimate"))).toContain("nutrition");
    expect(safeFallbackReply(capabilityForTask("allergen.check"))).toContain("safely");
    expect(safeFallbackReply(capabilityForTask("meal.plan"))).toContain("meal plan");
  });

  it("validates a capability response schema", () => {
    expect(
      validateCapabilityOutput({
        reply: "Use tamari for a gluten-free option.",
        capability: "ingredient.substitution",
        provider: "lovable",
        fallbackUsed: false,
        confidence: 0.6,
        latencyMs: 12,
      }).reply,
    ).toContain("tamari");
    expect(() =>
      validateCapabilityOutput({
        reply: "",
        capability: "ingredient.substitution",
        provider: "lovable",
        fallbackUsed: false,
        confidence: 2,
        latencyMs: -1,
      }),
    ).toThrow();
  });
});

describe("deterministic ingredient helpers", () => {
  it("parses and scales quantities without inventing values", () => {
    const parsed = parseIngredient("500 g beef mince");
    expect(parsed.quantity).toBe(500);
    expect(parsed.unit).toBe("g");
    expect(parsed.item).toBe("beef mince");
    expect(scaleIngredientLines(["500 g beef mince", "2 eggs"], 2)).toEqual([
      "1000 g beef mince",
      "4 eggs",
    ]);
    expect(parseIngredient("salt to taste").quantity).toBeNull();
  });

  it("consolidates shopping lists without mixing incompatible units", () => {
    const items = buildShoppingList(["1 cup rice", "1 cup rice", "2 g saffron", "salt"]);
    const lines = formatShoppingList(items);
    expect(lines).toContain("2 cup rice");
    expect(lines).toContain("2 g saffron");
    expect(lines).toContain("as needed salt");
  });
});

describe("deterministic specialist capabilities", () => {
  const context = {
    recipe: {
      name: "Test bake",
      servings: 4,
      ingredients: ["500 g beef mince", "2 eggs", "1 cup rice"],
    },
  };

  it("scales a recipe from its supplied ingredient list", () => {
    const result = runSpecialistCapability("recipe.scale", "Double this recipe", context);
    expect(result?.reply).toContain("1000 g beef mince");
    expect(result?.reply).toContain("4 eggs");
    expect(result?.reply).toContain("2 cup rice");
  });

  it("builds a shopping list from validated ingredients", () => {
    const result = runSpecialistCapability("shopping.list", "Shopping list", context);
    expect(result?.reply).toContain("Shopping list");
    expect(result?.reply).toContain("beef mince");
  });

  it("does not invent a scale factor", () => {
    expect(runSpecialistCapability("recipe.scale", "Scale this", context)).toBeNull();
  });
});

describe("parent response review", () => {
  it("rejects empty, oversized and secret-bearing output", () => {
    expect(reviewParentResponse("").ok).toBe(false);
    expect(reviewParentResponse("x".repeat(12_001)).ok).toBe(false);
    expect(reviewParentResponse("LOVABLE_API_KEY=secret-value").ok).toBe(false);
    expect(reviewParentResponse("Use tamari and check the label.").ok).toBe(true);
  });
});

describe("parent telemetry", () => {
  it("counts deterministic, parent and fallback requests without content", () => {
    resetParentTelemetryForTests();
    recordParentEvent({
      capability: "recipe.intelligence",
      provider: "mmi",
      fallback: false,
      ok: true,
      latencyMs: 4,
      at: new Date().toISOString(),
    });
    recordParentEvent({
      capability: "nutrition.intelligence",
      provider: "lovable",
      fallback: true,
      ok: false,
      latencyMs: 20,
      at: new Date().toISOString(),
    });
    const snapshot = parentTelemetrySnapshot();
    expect(snapshot.requests).toBe(2);
    expect(snapshot.deterministic).toBe(1);
    expect(snapshot.parent).toBe(1);
    expect(snapshot.fallback).toBe(1);
    expect(snapshot.errors).toBe(1);
    expect(snapshot.averageLatencyMs).toBe(12);
    expect(JSON.stringify(snapshot)).not.toContain("tamari");
  });
});

describe("teacher pipeline", () => {
  const base = {
    id: "teacher-test-1",
    task: "ingredient.substitute",
    category: "ingredient-substitutions" as const,
    input: "What can I use instead of buttermilk?",
    expectedBehavior: "Offer an acidified milk alternative and explain the ratio.",
    source: { type: "generated" as const, name: "test", license: "candidate-only" },
    generation: {
      provider: "lovable",
      model: "test-model",
      promptVersion: "teacher-v1",
      generatedAt: "2026-12-03T12:00:00.000Z",
    },
    validation: { status: "validated" as const, issues: [] },
    reviewer: { status: "pending" as const },
  };
  const candidate: TeacherExample = {
    ...base,
    checksum: teacherExampleChecksum(base),
  };

  it("validates structure and checksum, and quarantines tampering", () => {
    expect(validateTeacherCandidate(candidate).status).toBe("validated");
    expect(validateTeacherCandidate({ ...candidate, expectedBehavior: "different" }).status).toBe(
      "quarantined",
    );
  });

  it("does not export unverified candidates into a training set", () => {
    expect(exportTrainingJsonl([candidate]).exported).toBe(0);
    expect(exportTrainingJsonl([candidate]).blocked).toBe(1);
    expect(
      exportTrainingJsonl([
        {
          ...candidate,
          reviewer: {
            status: "approved",
            verifiedBy: "Test Reviewer",
            verifiedAt: "2026-12-03T12:00:00.000Z",
          },
        },
      ]).exported,
    ).toBe(1);
  });

  it("deduplicates identical task/input pairs", () => {
    const duplicate = { ...candidate, id: "teacher-test-2" };
    const result = dedupeTeacherCandidates([candidate, duplicate]);
    expect(result.unique).toHaveLength(1);
    expect(result.duplicates).toEqual(["teacher-test-2"]);
  });
});
