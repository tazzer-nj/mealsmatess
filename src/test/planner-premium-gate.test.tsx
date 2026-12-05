import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import { Route } from "@/routes/planner";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  openUpgrade: vi.fn(),
  generatePlan: vi.fn(),
  planAndShop: vi.fn(),
  autoGrocery: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));
const premiumState = vi.hoisted(() => ({ isPremium: false }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: { id: "free-user" }, loading: false }),
}));
vi.mock("@/hooks/use-preferences", () => ({
  usePreferences: () => ({ preferences: { weekly_cooking_goal: 4 } }),
}));
vi.mock("@/hooks/use-premium", () => ({
  usePremium: () => ({ isPremium: premiumState.isPremium, loading: false }),
}));
vi.mock("@/components/upgrade-modal", () => ({
  useUpgradeModal: () => ({ open: mocks.openUpgrade }),
}));
vi.mock("@/hooks/use-mia", () => ({ useOptionalMia: () => undefined }));
vi.mock("@/hooks/use-feature-flag", () => ({ useFeatureFlag: () => true }));
vi.mock("@/lib/queries", () => ({
  myPlannerQuery: () => ({
    queryKey: ["planner"],
    queryFn: async () => [
      {
        id: "plan-1",
        plan_date: new Date().toISOString().slice(0, 10),
        meal_type: "Dinner",
        completed: false,
        recipes: null,
        custom_name: "Test dish",
      },
    ],
  }),
  myFavoritesQuery: () => ({ queryKey: ["favorites"], queryFn: async () => [] }),
}));
vi.mock("@/lib/psychology-storage", () => ({
  myWeeklyGoalQuery: () => ({ queryKey: ["weekly-goal"], queryFn: async () => null }),
  clearWeekMealPlans: vi.fn(),
  togglePlannedMealCompleted: vi.fn(),
  upsertWeeklyGoal: vi.fn(),
}));
vi.mock("@/lib/planner.functions", () => ({
  generatePersonalizedPlan: mocks.generatePlan,
  buildGroceryFromPlan: mocks.autoGrocery,
  aiPlanAndShop: mocks.planAndShop,
}));
vi.mock("@/lib/firebase-data", () => ({
  firebaseData: { from: () => ({ insert: vi.fn(), update: vi.fn(), delete: vi.fn() }) },
}));
vi.mock("@/lib/auth-redirect", () => ({ authRedirectSearch: () => ({}) }));
vi.mock("@/lib/xp.functions", () => ({ awardXp: vi.fn() }));
vi.mock("@/lib/analytics-events", () => ({ dispatchAnalyticsEvent: vi.fn() }));
vi.mock("@/lib/psychology", () => ({ getCurrentWeekKey: () => "2026-W49" }));
vi.mock("@/components/share-card-modal", () => ({
  ShareCardModal: () => <div>Share card</div>,
}));
vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    message: vi.fn(),
  },
}));

const PlannerPage = Route.options.component as ComponentType;

function mount(ui: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  premiumState.isPremium = false;
  mocks.navigate.mockResolvedValue(undefined);
  mocks.generatePlan.mockResolvedValue({ suggestions: [] });
  mocks.planAndShop.mockResolvedValue({ meals: 0, groceries: 0, skipped: 0 });
  mocks.autoGrocery.mockResolvedValue({ inserted: 0 });
});

afterEach(() => {
  cleanup();
});

describe("planner premium gate", () => {
  it("opens the upgrade modal instead of calling AI planning for free users", async () => {
    mount(<PlannerPage />);

    fireEvent.click(await screen.findByRole("button", { name: /AI ideas/i }));

    await waitFor(() => expect(mocks.openUpgrade).toHaveBeenCalledOnce());
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });

  it("blocks plan and shop for free users without starting a request", async () => {
    mount(<PlannerPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Plan & shop/i }));

    await waitFor(() => expect(mocks.openUpgrade).toHaveBeenCalledOnce());
    expect(mocks.planAndShop).not.toHaveBeenCalled();
  });

  it("blocks auto grocery for free users without starting a request", async () => {
    mount(<PlannerPage />);

    const autoGrocery = await screen.findByRole("button", { name: /Auto grocery/i });
    await waitFor(() => expect(autoGrocery).not.toBeDisabled());
    fireEvent.click(autoGrocery);

    await waitFor(() => expect(mocks.openUpgrade).toHaveBeenCalledOnce());
    expect(mocks.autoGrocery).not.toHaveBeenCalled();
  });

  it("shows the server error instead of undefined counts", async () => {
    premiumState.isPremium = true;
    mocks.planAndShop.mockResolvedValue("An active MealMate Premium subscription is required.");
    mount(<PlannerPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Plan & shop/i }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "An active MealMate Premium subscription is required.",
      ),
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("reports the real counts after a successful plan and shop", async () => {
    premiumState.isPremium = true;
    mocks.planAndShop.mockResolvedValue({ meals: 3, groceries: 9, skipped: 2 });
    mount(<PlannerPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Plan & shop/i }));

    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Planned 3 meals, added 9 to your list",
        expect.objectContaining({ description: "Skipped 2 you already have." }),
      ),
    );
  });
});
