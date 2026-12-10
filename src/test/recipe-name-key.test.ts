import { describe, expect, it } from "vitest";
import { recipeNameKey } from "@/lib/recipe-name-key";

describe("recipeNameKey", () => {
  it("normalises case, punctuation and spacing for exact duplicate lookups", () => {
    expect(recipeNameKey("  Cape Malay Bobotie  ")).toBe("cape malay bobotie");
    expect(recipeNameKey("Cape-Malay, Bobotie!")).toBe("cape malay bobotie");
    expect(recipeNameKey("Café Crème Brûlée")).toBe("cafe creme brulee");
  });
});
