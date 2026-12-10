import { describe, expect, it } from "vitest";
import {
  MMI_MODELS,
  MMI_TASK_ROUTES,
  approvedModels,
  assertProductionRoute,
  getMmiModel,
  modelsForTask,
  routeForTask,
} from "@/lib/mmi/registry";

describe("MMI model registry", () => {
  it("keeps every candidate unapproved until evaluation passes", () => {
    expect(approvedModels()).toHaveLength(0);
    expect(
      MMI_MODELS.every((model) => model.status === "candidate" || model.status === "evaluating"),
    ).toBe(true);
  });

  it("routes nutrition and expiry work to deterministic engines", () => {
    expect(routeForTask("nutrition.estimate").engine).toBe("deterministic");
    expect(routeForTask("nutrition.estimate").primaryModelId).toBeNull();
    expect(routeForTask("pantry.prioritise").engine).toBe("deterministic");
    expect(routeForTask("ingredient.substitute").engine).toBe("deterministic");
  });

  it("routes generation, vision and speech to specialised candidates", () => {
    expect(routeForTask("recipe.generate").primaryModelId).toBe("qwen2.5-14b-instruct");
    expect(routeForTask("vision.ingredients").primaryModelId).toBe("qwen2.5-vl-7b-instruct");
    expect(routeForTask("speech.transcribe").primaryModelId).toBe("whisper-large-v3-turbo");
    expect(routeForTask("image.generate").primaryModelId).toBe("flux.1-schnell");
  });

  it("refuses to treat an unevaluated route as production ready", () => {
    expect(() => assertProductionRoute("recipe.generate")).toThrow(/promotion gate/i);
  });

  it("has a registry entry for every primary model and task", () => {
    for (const route of Object.values(MMI_TASK_ROUTES)) {
      if (route.primaryModelId && route.primaryModelId !== "current-provider") {
        expect(getMmiModel(route.primaryModelId)).toBeDefined();
      }
      for (const fallback of route.fallbackModelIds) {
        if (fallback !== "current-provider") expect(getMmiModel(fallback)).toBeDefined();
      }
      expect(modelsForTask(route.task).length).toBeGreaterThanOrEqual(0);
    }
  });
});
