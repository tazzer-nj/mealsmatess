import { describe, expect, it } from "vitest";
import { isInternalConfigError, toUserFacingError } from "@/lib/user-facing-errors";

describe("user-facing error copy", () => {
  it("never exposes server configuration details", () => {
    const error = new Error(
      "Firebase Admin is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON as a server-only encrypted Vercel environment variable.",
    );
    expect(isInternalConfigError(error)).toBe(true);
    expect(toUserFacingError(error, "Mia is temporarily unavailable.")).toBe(
      "Mia is temporarily unavailable.",
    );
  });

  it("keeps safe, actionable messages intact", () => {
    expect(toUserFacingError(new Error("Photo is too large."), "Try again.")).toBe(
      "Photo is too large.",
    );
    expect(toUserFacingError(new Error(""), "Try again.")).toBe("Try again.");
  });
});
