import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumeAuthRedirect,
  currentPathWithSearch,
  rememberAuthRedirect,
  sanitizeAuthRedirect,
} from "@/lib/auth-redirect";

describe("auth redirect safety", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("accepts only same-origin application paths", () => {
    expect(sanitizeAuthRedirect("/recipes?q=rice#top")).toBe("/recipes?q=rice#top");
    expect(sanitizeAuthRedirect("/planner")).toBe("/planner");
    expect(sanitizeAuthRedirect("https://evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("//evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("/\\evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("/auth")).toBeNull();
    expect(sanitizeAuthRedirect("/auth?mode=signin")).toBeNull();
    expect(sanitizeAuthRedirect("/recipes\n")).toBe("/recipes");
    expect(sanitizeAuthRedirect("/recipes\u0000")).toBeNull();
    expect(sanitizeAuthRedirect(42)).toBeNull();
  });

  it("remembers and consumes a destination once", () => {
    expect(rememberAuthRedirect("/planner?week=3")).toBe("/planner?week=3");
    expect(consumeAuthRedirect()).toBe("/planner?week=3");
    expect(consumeAuthRedirect()).toBeNull();
  });

  it("falls back to localStorage when sessionStorage is unavailable", () => {
    const originalSetItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === window.sessionStorage) throw new Error("blocked");
      originalSetItem.call(this, key, value);
    });
    try {
      expect(rememberAuthRedirect("/recipes")).toBe("/recipes");
      expect(window.localStorage.getItem("mealmate.auth.redirect")).toBe("/recipes");
    } finally {
      spy.mockRestore();
    }
  });

  it("builds the current path with query and hash", () => {
    window.history.replaceState({}, "", "/planner?week=3#day-2");
    expect(currentPathWithSearch()).toBe("/planner?week=3#day-2");
  });
});
