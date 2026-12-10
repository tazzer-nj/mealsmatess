import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  getIdToken: vi.fn().mockResolvedValue("test-token"),
}));

vi.mock("@/lib/firebase", () => ({
  waitForFirebaseAuth: vi.fn().mockResolvedValue({ getIdToken: authMocks.getIdToken }),
}));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { pathname: "/chat" } }),
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: { id: "mia-user" }, loading: false, firebaseUser: null }),
}));

vi.mock("@/hooks/use-premium", () => ({
  usePremium: () => ({ isPremium: true, loading: false }),
}));

vi.mock("@/components/upgrade-modal", () => ({
  useOptionalUpgradeModal: () => null,
}));

describe("Mia long conversations", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("keeps a bounded 16-turn context after a long back-and-forth", async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ reply: "A useful answer." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    globalThis.fetch = fetchMock;

    const { MiaProvider } = await import("@/components/mia-provider");
    const { useMia } = await import("@/hooks/use-mia");

    let api: ReturnType<typeof useMia> | null = null;
    function Capture() {
      api = useMia();
      return null;
    }

    render(
      <MiaProvider>
        <Capture />
      </MiaProvider>,
    );

    for (let index = 1; index <= 18; index += 1) {
      await act(async () => {
        await api!.ask(`Question ${index}`);
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(18);
    const body = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body ?? "{}"));
    expect(body.messages).toHaveLength(33);
    expect(body.messages[0].content).toBe("Question 2");
    expect(body.messages.at(-1).content).toBe("Question 18");
  });
});
