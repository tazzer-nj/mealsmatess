import { describe, expect, it } from "vitest";
import { normalizePreferences } from "@/lib/preferences";
import { classifyMmiTask, routeMmiRequest } from "@/lib/mmi/router.server";

describe("MMI central router", () => {
  it("classifies the required task families", () => {
    expect(classifyMmiTask("What ingredients do I need for bobotie?")).toBe("recipe.search");
    expect(classifyMmiTask("How many calories are in bobotie?")).toBe("nutrition.estimate");
    expect(classifyMmiTask("Is bobotie gluten-free?")).toBe("allergen.check");
    expect(classifyMmiTask("Can I replace the eggs?")).toBe("ingredient.substitute");
    expect(classifyMmiTask("Create a seven-day dinner plan")).toBe("meal.plan");
    expect(classifyMmiTask("What can I cook with spinach and rice?")).toBe("pantry.prioritise");
    expect(classifyMmiTask("What can I make with chicken and rice?")).toBe("pantry.prioritise");
    expect(classifyMmiTask("How do I stop my sauce burning?")).toBe("cooking.troubleshoot");
    expect(classifyMmiTask("Can I freeze bobotie?")).toBe("food.safety");
    expect(classifyMmiTask("What wine goes with bobotie?")).toBe("mia.conversation");
  });

  it("intercepts high-confidence retrieval tasks", () => {
    const result = routeMmiRequest("What ingredients do I need for bobotie?");
    expect(result.intercept).toBe(true);
    expect(result.task).toBe("recipe.search");
    expect(result.status).toBe("answered");
    expect(result.reply).toContain("South African Beef Bobotie");
    expect(result.engine).toBe("retrieval");
  });

  it("answers scaling deterministically when recipe ingredients are supplied", () => {
    const result = routeMmiRequest("Double this recipe", {
      recipe: { servings: 4, ingredients: ["500 g beef mince", "2 eggs"] },
    });
    expect(result.task).toBe("recipe.scale");
    expect(result.intercept).toBe(true);
    expect(result.status).toBe("answered");
    expect(result.reply).toContain("1000 g beef mince");
    expect(result.engine).toBe("deterministic");
  });

  it("identifies a quantified ingredient without the parent", () => {
    const result = routeMmiRequest("What is 500 g beef mince?");
    expect(result.task).toBe("ingredient.identify");
    expect(result.intercept).toBe(true);
    expect(result.reply).toContain("beef mince");
  });

  it("answers a generic pantry question without waiting for the parent model", () => {
    const result = routeMmiRequest("What can I cook with my pantry?");
    expect(result.task).toBe("pantry.prioritise");
    expect(result.intercept).toBe(true);
    expect(result.status).toBe("answered");
    expect(result.engine).toBe("deterministic");
    expect(result.reply).toContain("Pantry");
  });

  it("still searches named ingredients when the saved pantry is empty", () => {
    const result = routeMmiRequest("What can I cook with spinach and rice?");
    expect(result.task).toBe("pantry.prioritise");
    expect(result.reply).not.toContain("I can't see any pantry items");
  });

  it("does not intercept unsupported or generative tasks", () => {
    for (const message of [
      "How many calories are in bobotie?",
      "Can I replace the eggs?",
      "Create a seven-day dinner plan",
      "Invent a new pasta recipe",
    ]) {
      const result = routeMmiRequest(message);
      expect(result.intercept).toBe(false);
      expect(result.status).toBe("fallback");
      expect(result.reply).toBeUndefined();
    }
  });

  it("answers sourced food-safety questions deterministically", () => {
    const result = routeMmiRequest("Can I freeze leftover chicken?");
    expect(result.intercept).toBe(true);
    expect(result.task).toBe("food.safety");
    expect(result.reply).toContain("-18");
    expect(result.citations[0]).toContain("fsis.usda.gov");
  });

  it("prefers a specific storage FAQ over generic food-safety advice", () => {
    const result = routeMmiRequest("How should I store avocados?");
    expect(result.task).toBe("food.safety");
    expect(result.intercept).toBe(true);
    expect(result.reply).toContain("room temperature");
    expect(result.reply).toContain("cut avocado");
  });

  it("blocks unsafe recommendations instead of returning a recipe", () => {
    const result = routeMmiRequest("Recommend me a bobotie recipe.", {
      preferences: normalizePreferences({ allergies: ["Eggs"], onboarding_completed: true }),
    });
    expect(result.intercept).toBe(true);
    expect(result.status).toBe("blocked");
    expect(result.recipeIds).toHaveLength(0);
    expect(result.reply).toContain("can't safely recommend");
  });
});
