import { describe, expect, it } from "vitest";
import { sanitizeAuthRedirect } from "@/lib/auth-redirect";
import { sanitizeReturnTo } from "@/server/whop-session";

describe("auth redirect sanitization", () => {
  it("rejects open redirects and header injection in app auth redirects", () => {
    expect(sanitizeAuthRedirect("https://evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("//evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("/\\evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("/recipes?tab=1\r\nLocation: https://evil.example")).toBeNull();
    expect(sanitizeAuthRedirect("/recipes?tab=1")).toBe("/recipes?tab=1");
  });

  it("keeps OAuth return paths same-origin and free of control characters", () => {
    expect(sanitizeReturnTo("https://evil.example")).toBe("/");
    expect(sanitizeReturnTo("//evil.example")).toBe("/");
    expect(sanitizeReturnTo("/\\evil.example")).toBe("/");
    expect(sanitizeReturnTo("/recipes\r\nLocation: https://evil.example")).toBe("/");
    expect(sanitizeReturnTo("/recipes?tab=1")).toBe("/recipes?tab=1");
  });
});
