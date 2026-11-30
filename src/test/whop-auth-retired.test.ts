import { describe, expect, it } from "vitest";
import { retiredWhopSignIn } from "@/server/whop-auth-retired";

describe("retired Whop authentication", () => {
  it("rejects new Whop sign-ins without a redirect or cookie", async () => {
    const response = retiredWhopSignIn();
    expect(response.status).toBe(410);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error).toContain("Google or email");
  });
});
