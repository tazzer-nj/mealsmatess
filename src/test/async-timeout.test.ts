import { describe, expect, it } from "vitest";
import { withTimeout } from "@/lib/async-timeout";

describe("withTimeout", () => {
  it("resolves with the original value when the promise settles in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50, "Too slow")).resolves.toBe("ok");
  });

  it("rejects with the supplied message when the promise never settles", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "Too slow")).rejects.toThrow("Too slow");
  });

  it("preserves the original rejection", async () => {
    await expect(
      withTimeout(Promise.reject(new Error("Original failure")), 50, "Too slow"),
    ).rejects.toThrow("Original failure");
  });
});
