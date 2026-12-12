import { describe, expect, it } from "vitest";
import { recipeDocumentTitle, recipeTitleFromSlug } from "@/lib/recipe-title";

describe("recipe title helpers", () => {
  it("builds a readable title from a recipe slug", () => {
    expect(recipeTitleFromSlug("chicken-bunny-chow")).toBe("Chicken Bunny Chow");
  });

  it("handles empty segments", () => {
    expect(recipeTitleFromSlug("--mmi-wheat-flour-vetkoek--")).toBe("Mmi Wheat Flour Vetkoek");
  });

  it("appends the MealMate suffix", () => {
    expect(recipeDocumentTitle("Cape Malay Bobotie")).toBe("Cape Malay Bobotie | MealMate");
  });
});
