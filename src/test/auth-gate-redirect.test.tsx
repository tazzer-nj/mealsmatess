import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate } from "@/components/auth-gate";

const mocks = vi.hoisted(() => ({
  pathname: "/settings",
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: mocks.pathname } }),
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: null, loading: false }),
  signOutUnified: vi.fn(),
}));

vi.mock("@/lib/firebase", () => ({ auth: {} }));

vi.mock("@/lib/auth-errors", () => ({
  getAuthErrorMessage: () => "Sign in required",
}));

describe("AuthGate redirect preservation", () => {
  beforeEach(() => {
    mocks.navigate.mockClear();
    window.history.replaceState(null, "", "/settings?tab=themes");
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
  });

  it("sends unauthenticated users to /auth with the current path as redirect", async () => {
    render(
      <AuthGate>
        <div>Private page</div>
      </AuthGate>,
    );

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: "/auth",
        search: { redirect: "/settings?tab=themes" },
        replace: true,
      }),
    );
  });
});
