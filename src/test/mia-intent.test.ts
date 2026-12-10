import { describe, expect, it } from "vitest";
import { detectMiaIntent, miaIntentGuidance } from "@/lib/mia/intent";

describe("Mia intent detection", () => {
  it.each([
    ["What can I substitute for buttermilk?", "substitution"],
    ["Is leftover rice safe to reheat?", "food_safety"],
    ["Plan a cheap week of dinners for four", "meal_plan"],
    ["What can I cook with eggs and rice?", "pantry"],
    ["How do I get crispy skin on chicken?", "technique"],
    ["How much protein is in lentils?", "nutrition"],
    ["Give me a malva pudding recipe", "recipe"],
    ["Hello Mia", "general"],
  ])("classifies %s as %s", (question, expected) => {
    expect(detectMiaIntent(question)).toBe(expected);
  });

  it("returns targeted guidance for every intent", () => {
    for (const intent of [
      "substitution",
      "food_safety",
      "meal_plan",
      "pantry",
      "technique",
      "nutrition",
      "recipe",
      "general",
    ] as const) {
      expect(miaIntentGuidance(intent)).toMatch(/Intent:|Answer the actual question/);
    }
  });
});
