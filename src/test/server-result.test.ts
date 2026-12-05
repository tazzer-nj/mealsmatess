import { describe, expect, it } from "vitest";
import { assertServerObject } from "@/lib/server-result";

describe("assertServerObject", () => {
  it("returns object responses unchanged", () => {
    const value = { meals: 3, groceries: 8 };
    expect(assertServerObject(value, "fallback")).toBe(value);
  });

  it("surfaces plain-text server errors", () => {
    expect(() => assertServerObject("Premium required", "fallback")).toThrow("Premium required");
  });

  it("uses the fallback for empty responses", () => {
    expect(() => assertServerObject(undefined, "fallback")).toThrow("fallback");
    expect(() => assertServerObject("   ", "fallback")).toThrow("fallback");
  });
});
