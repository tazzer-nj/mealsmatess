import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prefs: vi.fn(),
  access: vi.fn(),
  admin: vi.fn(),
  cache: vi.fn(),
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/premium.functions", () => ({ adminIsAdmin: mocks.admin }));
vi.mock("@/lib/preferences.functions", () => ({ getMyPreferences: mocks.prefs }));
vi.mock("@/lib/client-profile-prefs", () => ({ readClientProfilePreferences: vi.fn() }));
vi.mock("@/lib/flow-controller", () => ({ readFlowProgressCache: mocks.cache }));
vi.mock("@/lib/billing.functions", () => ({ verifyMyPremium: mocks.access }));

import { resolvePostAuthDestination } from "@/lib/auth-destination";

const USER_ID = "flow-user";
const REDIRECT_KEY = "mealmate.auth.redirect";

describe("post-auth destination safety", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    mocks.admin.mockResolvedValue({ isAdmin: false });
    mocks.cache.mockReturnValue(undefined);
    mocks.access.mockResolvedValue({ isPremium: false });
    localStorage.setItem(`${REDIRECT_KEY}`, "/recipes");
  });

  it("does not let a saved deep link bypass onboarding for a new user", async () => {
    mocks.prefs.mockResolvedValue({ onboarding_completed: false });

    await expect(resolvePostAuthDestination(USER_ID, "new@mealmate.test")).resolves.toBe(
      "/onboarding",
    );
  });

  it("does not let a saved deep link bypass the paywall for an onboarded unpaid user", async () => {
    mocks.prefs.mockResolvedValue({ onboarding_completed: true, free_mode_entered: false });

    await expect(resolvePostAuthDestination(USER_ID, "paywall@mealmate.test")).resolves.toBe(
      "/premium",
    );
  });

  it("honours a saved deep link for a returning free user", async () => {
    mocks.prefs.mockResolvedValue({ onboarding_completed: true, free_mode_entered: true });

    await expect(resolvePostAuthDestination(USER_ID, "free@mealmate.test")).resolves.toBe(
      "/recipes",
    );
  });

  it("honours a saved deep link for a verified premium user", async () => {
    mocks.prefs.mockResolvedValue({ onboarding_completed: true, free_mode_entered: false });
    mocks.access.mockResolvedValue({ isPremium: true });

    await expect(resolvePostAuthDestination(USER_ID, "premium@mealmate.test")).resolves.toBe(
      "/recipes",
    );
  });

  it("returns Home for a premium user with no saved deep link", async () => {
    localStorage.removeItem(REDIRECT_KEY);
    mocks.prefs.mockResolvedValue({ onboarding_completed: true, free_mode_entered: false });
    mocks.access.mockResolvedValue({ isPremium: true });

    await expect(resolvePostAuthDestination(USER_ID, "premium@mealmate.test")).resolves.toBe("/");
  });
});
