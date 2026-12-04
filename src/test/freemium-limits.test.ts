import { describe, expect, it } from "vitest";
import {
  FREE_MIA_SEARCH_LIMIT,
  FREE_RECIPE_GENERATION_LIMIT,
  MIA_FREE_LIMIT_MESSAGE,
  RECIPE_FREE_LIMIT_MESSAGE,
} from "@/lib/freemium";

describe("Free plan allowances", () => {
  it("allows 3 Mia messages and 2 recipe generations per day", () => {
    expect(FREE_MIA_SEARCH_LIMIT).toBe(3);
    expect(FREE_RECIPE_GENERATION_LIMIT).toBe(2);
  });

  it("uses the same numbers in user-facing limit messages", () => {
    expect(MIA_FREE_LIMIT_MESSAGE).toContain("3 free Mia messages");
    expect(RECIPE_FREE_LIMIT_MESSAGE).toContain("2 free recipe generations");
  });
});
