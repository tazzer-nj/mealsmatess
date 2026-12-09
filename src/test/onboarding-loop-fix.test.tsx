import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import { ConsumerAccessGate } from "@/components/consumer-access-gate";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import { Route as WelcomeRoute } from "@/routes/welcome";
import {
  readFlowProgressCache,
  resetFlowProgressCache,
  setHoldingOnboardingResults,
  writeFlowProgressCache,
} from "@/lib/flow-controller";
import {
  EMPTY_PREFERENCES,
  clearLocalPreferences,
  hasSeenTour,
  readLocalPreferences,
  resolveOnboardingStatus,
  writeLocalPreferences,
} from "@/lib/preferences";
import { saveOnboardingDraft } from "@/lib/onboarding-progress";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  session: {
    user: { id: "user-1", email: "user1@example.com", displayName: "Thabo" } as null | {
      id: string;
      email?: string | null;
      displayName?: string | null;
    },
    loading: false,
  },
  access: { isPremium: false, loading: false, error: null as Error | null, retry: vi.fn() },
  path: "/",
  getPrefs: vi.fn(),
  savePrefs: vi.fn(),
  getIntro: vi.fn(),
  completeIntro: vi.fn(),
  verifyPremium: vi.fn(),
  isAdmin: vi.fn(),
  saveStructured: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: mocks.path } }),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/hooks/use-session", () => ({ useSession: () => mocks.session }));
vi.mock("@/hooks/use-premium", () => ({ usePremium: () => mocks.access }));
vi.mock("@/lib/preferences.functions", () => ({
  getMyPreferences: mocks.getPrefs,
  saveMyPreferences: mocks.savePrefs,
}));
vi.mock("@/lib/billing.functions", () => ({
  getIntroCompletion: mocks.getIntro,
  completeIntro: mocks.completeIntro,
  verifyMyPremium: mocks.verifyPremium,
}));
vi.mock("@/lib/premium.functions", () => ({
  adminIsAdmin: mocks.isAdmin,
}));
vi.mock("@/lib/analytics-events.functions", () => ({
  saveStructuredOnboardingState: mocks.saveStructured,
  trackUserAnalyticsEvent: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/components/mealmate-logo", () => ({ MealMateLogo: () => <span>MealMate</span> }));
vi.mock("@/components/recipe-image", () => ({ RecipeImage: () => <div>Food photograph</div> }));
vi.mock("@/components/onboarding-reward-card", () => ({
  OnboardingRewardCard: () => <div>Reward Card</div>,
}));

const WelcomePage = WelcomeRoute.options.component as ComponentType;

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function mount(children: ReactNode, client = makeClient()) {
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  onlineManager.setOnline(true);
  localStorage.clear();
  setHoldingOnboardingResults("user-1", false);
  setHoldingOnboardingResults("user-2", false);
  mocks.session = {
    user: { id: "user-1", email: "user1@example.com", displayName: "Thabo" },
    loading: false,
  };
  mocks.access = { isPremium: false, loading: false, error: null, retry: vi.fn() };
  mocks.path = "/";
  mocks.getPrefs.mockResolvedValue(null);
  mocks.savePrefs.mockResolvedValue({ ok: true });
  mocks.getIntro.mockResolvedValue(false);
  mocks.completeIntro.mockResolvedValue(true);
  mocks.verifyPremium.mockResolvedValue({ isPremium: false });
  mocks.isAdmin.mockResolvedValue({ isAdmin: false });
  mocks.saveStructured.mockResolvedValue({ ok: true });
  mocks.navigate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("Onboarding non-repeating lifecycle (All 9 critical scenarios + state invariants)", () => {
  it("Scenario 1: New user completes onboarding, saves onboarding_completed=true before navigating, and reaches /premium", async () => {
    mocks.path = "/onboarding";
    saveOnboardingDraft("user-1", 7, {
      ...EMPTY_PREFERENCES,
      preferred_name: "Thabo",
      goal: "Save time",
    });

    const client = makeClient();
    mount(
      <ConsumerAccessGate>
        <OnboardingWizard userId="user-1" userDisplayName="Thabo" />
      </ConsumerAccessGate>,
      client,
    );

    const buildBtn = await screen.findByRole("button", { name: /Build My MealMate Experience/i });
    fireEvent.click(buildBtn);

    // Persistence happens before showing results screen
    await waitFor(() =>
      expect(mocks.savePrefs).toHaveBeenCalledWith({
        data: expect.objectContaining({
          onboarding_completed: true,
          onboarding_status: "completed",
        }),
      }),
    );

    // Results screen stays mounted inside ConsumerAccessGate instead of prematurely jumping away
    await screen.findByRole("heading", { name: "Your MealMate experience is ready." });
    expect(mocks.navigate).not.toHaveBeenCalled();

    // User starts their journey -> reaches /premium
    fireEvent.click(screen.getByRole("button", { name: /Start my journey/i }));
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
    expect(readFlowProgressCache("user-1")?.onboardingCompleted).toBe(true);
  });

  it("Scenario 2 & 3: Refreshing or reopening app with clean React Query / storage never returns completed user to onboarding", async () => {
    // Even if user refreshes on /onboarding or /, DB says onboarding_completed=true
    mocks.path = "/onboarding";
    mocks.getPrefs.mockResolvedValue({
      ...EMPTY_PREFERENCES,
      onboarding_completed: true,
      onboarding_status: "completed",
    });

    mount(
      <ConsumerAccessGate>
        <div>Onboarding Step 0</div>
      </ConsumerAccessGate>,
    );

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );

    // Close & reopen on fresh QueryClient and cleared localStorage -> premium + tour done goes straight to /
    cleanup();
    localStorage.clear();
    mocks.navigate.mockClear();
    mocks.path = "/";
    mocks.access = { isPremium: true, loading: false, error: null, retry: vi.fn() };
    mocks.getPrefs.mockResolvedValue({
      ...EMPTY_PREFERENCES,
      onboarding_completed: true,
      onboarding_status: "completed",
    });
    mocks.getIntro.mockResolvedValue(true);

    mount(
      <ConsumerAccessGate>
        <div>Main MealMate Dashboard</div>
      </ConsumerAccessGate>,
    );

    expect(await screen.findByText("Main MealMate Dashboard")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalledWith({ to: "/onboarding", replace: true });
  });

  it("Scenario 4 & 5: Existing premium user bypasses the paywall and is not forced through the tour", async () => {
    mocks.path = "/premium";
    mocks.access = { isPremium: true, loading: false, error: null, retry: vi.fn() };
    mocks.getPrefs.mockResolvedValue({
      ...EMPTY_PREFERENCES,
      onboarding_completed: true,
      onboarding_status: "completed",
    });
    mocks.getIntro.mockResolvedValue(false);

    mount(
      <ConsumerAccessGate>
        <div>Paywall</div>
      </ConsumerAccessGate>,
    );

    expect(await screen.findByText("Paywall")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalledWith({ to: "/welcome", replace: true });
  });

  it("Scenario 6: Non-premium completed user is routed to /premium paywall (never back to onboarding)", async () => {
    mocks.path = "/";
    mocks.access = { isPremium: false, loading: false, error: null, retry: vi.fn() };
    mocks.getPrefs.mockResolvedValue({
      ...EMPTY_PREFERENCES,
      onboarding_completed: true,
      onboarding_status: "completed",
      free_mode_entered: false,
    });

    mount(
      <ConsumerAccessGate>
        <div>Dashboard</div>
      </ConsumerAccessGate>,
    );

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
  });

  it("Scenario 6b: Completed Free plan user bypasses both paywalls and reaches the app", async () => {
    mocks.path = "/";
    mocks.access = { isPremium: false, loading: false, error: null, retry: vi.fn() };
    mocks.getPrefs.mockResolvedValue({
      ...EMPTY_PREFERENCES,
      onboarding_completed: true,
      onboarding_status: "completed",
      free_mode_entered: true,
    });

    mount(
      <ConsumerAccessGate>
        <div>Free Dashboard</div>
      </ConsumerAccessGate>,
    );

    expect(await screen.findByText("Free Dashboard")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalledWith({ to: "/premium", replace: true });
  });

  it("Scenario 7: Completing the app tour persists intro completion and unlocks dashboard without looping", async () => {
    mocks.path = "/welcome";
    const client = makeClient();
    mount(<WelcomePage />, client);

    const skipBtn = await screen.findByRole("button", { name: /Skip/i });
    fireEvent.click(skipBtn);

    await waitFor(() => expect(mocks.completeIntro).toHaveBeenCalledOnce());
    expect(hasSeenTour("user-1")).toBe(true);
    expect(readFlowProgressCache("user-1")?.tourCompleted).toBe(true);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
  });

  it("Scenario 8: Slow or failing DB response never temporarily redirects or forces user into onboarding", async () => {
    // Slow DB while loading on "/": must NOT redirect to /onboarding
    mocks.path = "/";
    let resolveSlowPrefs!: (value: unknown) => void;
    mocks.getPrefs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSlowPrefs = resolve;
        }),
    );
    mocks.access = { isPremium: true, loading: false, error: null, retry: vi.fn() };
    mocks.getIntro.mockResolvedValue(true);

    mount(
      <ConsumerAccessGate>
        <div>Dashboard Content</div>
      </ConsumerAccessGate>,
    );

    expect(screen.getByText("Dashboard Content")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();

    await act(async () => {
      resolveSlowPrefs({ ...EMPTY_PREFERENCES, onboarding_completed: true });
    });
    expect(screen.getByText("Dashboard Content")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();

    // Failing DB with no cache -> shows recovery UI instead of redirecting to /onboarding
    cleanup();
    localStorage.clear();
    mocks.navigate.mockClear();
    mocks.getPrefs.mockRejectedValue(new Error("Network timeout"));

    mount(
      <ConsumerAccessGate>
        <div>Dashboard Content</div>
      </ConsumerAccessGate>,
    );

    expect(
      await screen.findByRole("heading", { name: "Could not verify your account setup" }),
    ).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalledWith({ to: "/onboarding", replace: true });

    // Recovery Try again recovers cleanly when DB comes back online
    mocks.getPrefs.mockResolvedValue({ ...EMPTY_PREFERENCES, onboarding_completed: true });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(await screen.findByText("Dashboard Content")).toBeInTheDocument();
  });

  it("Scenario 9: DB save failure on final onboarding submission shows clear retry UI and never sets completed state", async () => {
    saveOnboardingDraft("user-1", 7, { ...EMPTY_PREFERENCES, preferred_name: "Thabo" });
    mocks.savePrefs.mockRejectedValueOnce(new Error("Firestore offline"));

    mount(<OnboardingWizard userId="user-1" userDisplayName="Thabo" />);

    fireEvent.click(await screen.findByRole("button", { name: /Build My MealMate Experience/i }));

    expect(
      await screen.findByText(/Could not save your preferences right now/i),
    ).toBeInTheDocument();
    expect(readFlowProgressCache("user-1")?.onboardingCompleted).not.toBe(true);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("Shows results after preferences save even if the background preference refresh fails", async () => {
    mocks.path = "/onboarding";
    saveOnboardingDraft("user-1", 7, {
      ...EMPTY_PREFERENCES,
      preferred_name: "Thabo",
      goal: "Save time",
    });
    const client = makeClient();
    vi.spyOn(client, "invalidateQueries").mockRejectedValueOnce(
      new Error("Preference refresh unavailable"),
    );

    mount(<OnboardingWizard userId="user-1" userDisplayName="Thabo" />, client);
    fireEvent.click(await screen.findByRole("button", { name: /Build My MealMate Experience/i }));

    expect(await screen.findByText("Your MealMate experience is ready.")).toBeInTheDocument();
    expect(readFlowProgressCache("user-1")?.onboardingCompleted).toBe(true);
  });

  it("Prevents cache/preferences downgrade and supports explicit reset only via resetFlowProgressCache", () => {
    writeFlowProgressCache("user-1", {
      onboardingCompleted: true,
      onboardingStatus: "completed",
      tourCompleted: true,
      freeModeEntered: false,
    });

    // Accidental non-forced false write cannot downgrade completed user
    writeFlowProgressCache("user-1", {
      onboardingCompleted: false,
      onboardingStatus: "not_started",
      tourCompleted: false,
    });
    expect(readFlowProgressCache("user-1")?.onboardingCompleted).toBe(true);
    expect(readFlowProgressCache("user-1")?.tourCompleted).toBe(true);

    // Explicit reset (from Settings "Restart onboarding") clears it
    resetFlowProgressCache("user-1");
    expect(readFlowProgressCache("user-1")).toBeUndefined();

    // Cross-account local preference isolation
    writeLocalPreferences({ ...EMPTY_PREFERENCES, onboarding_completed: true }, "user-1");
    clearLocalPreferences();
    expect(readLocalPreferences("user-1")?.onboarding_completed).toBe(true);
    expect(readLocalPreferences("user-2")).toBeNull();

    // Restarted timestamp overrides older completed timestamp only until re-completed
    expect(
      resolveOnboardingStatus({
        onboarding_completed: false,
        onboarding_completed_at: "2026-11-28T10:00:00.000Z",
        onboarding_restarted_at: "2026-11-29T10:00:00.000Z",
        onboarding_step: 0,
      }),
    ).toBe("not_started");
  });
});
