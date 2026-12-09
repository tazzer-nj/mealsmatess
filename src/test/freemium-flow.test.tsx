import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { PremiumPaywall } from "@/components/premium-paywall";
import { ConsumerAccessGate } from "@/components/consumer-access-gate";
import { MiaProvider } from "@/components/mia-provider";
import { UpgradeModalProvider } from "@/components/upgrade-modal";
import { useMia, type MiaContextValue } from "@/hooks/use-mia";
import {
  MIA_FREE_LIMIT_ERROR_CODE,
  MIA_FREE_LIMIT_MESSAGE,
  readLocalFreeMode,
} from "@/lib/freemium";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  session: {
    user: { id: "free-user", email: "chef@example.com" } as null | { id: string; email?: string },
    loading: false,
  },
  access: { isPremium: false, loading: false, error: null as Error | null, retry: vi.fn() },
  path: "/premium",
  create: vi.fn(),
  load: vi.fn(),
  verify: vi.fn(),
  purchase: vi.fn(),
  restore: vi.fn(),
  intro: vi.fn(),
  prefs: vi.fn(),
  enterFreeMode: vi.fn(),
  getReminder: vi.fn(),
  saveReminder: vi.fn(),
  aiApi: vi.fn(),
  isAdmin: vi.fn(),
  redeemPromo: vi.fn(),
  createWhopCheckout: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: mocks.path } }),
  Link: ({ children, to, onClick }: { children: ReactNode; to: string; onClick?: () => void }) => (
    <a href={to} onClick={onClick}>
      {children}
    </a>
  ),
}));

vi.mock("@/hooks/use-session", () => ({ useSession: () => mocks.session }));
vi.mock("@/hooks/use-premium", () => ({ usePremium: () => mocks.access }));
vi.mock("@/lib/billing.functions", () => ({
  createPurchaseSession: mocks.create,
  verifyMyPremium: mocks.verify,
  verifyCheckout: mocks.verify,
  getIntroCompletion: mocks.intro,
}));
vi.mock("@/lib/notifications.functions", () => ({
  getTrialReminderPreference: mocks.getReminder,
  saveTrialReminderPreference: mocks.saveReminder,
}));
vi.mock("@/lib/preferences.functions", () => ({
  getMyPreferences: () => mocks.prefs(),
  enterFreeMode: mocks.enterFreeMode,
}));
vi.mock("@/lib/premium.functions", () => ({
  adminIsAdmin: mocks.isAdmin,
  redeemPromoCode: mocks.redeemPromo,
}));
vi.mock("@/lib/whop-client", () => ({
  createWhopCheckoutSession: mocks.createWhopCheckout,
  verifyWhopCheckoutCompletion: mocks.verify,
  cancelWhopSubscription: vi.fn(),
}));
vi.mock("@/lib/billing-client", async (original) => ({
  ...(await original<typeof import("@/lib/billing-client")>()),
  loadBillingStore: mocks.load,
}));
vi.mock("@/lib/ai-api", async (original) => ({
  ...(await original<typeof import("@/lib/ai-api")>()),
  postAuthenticatedAi: mocks.aiApi,
}));
vi.mock("@/components/recipe-image", () => ({ RecipeImage: () => <div>Food photograph</div> }));

function mount(children: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  onlineManager.setOnline(true);
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  localStorage.clear();
  mocks.session = { user: { id: "free-user", email: "chef@example.com" }, loading: false };
  mocks.access = { isPremium: false, loading: false, error: null, retry: vi.fn() };
  mocks.path = "/premium";
  mocks.create.mockResolvedValue({ appUserId: "synthetic" });
  mocks.verify.mockResolvedValue({ isPremium: false });
  mocks.purchase.mockResolvedValue({});
  mocks.restore.mockResolvedValue({});
  mocks.intro.mockResolvedValue(false);
  mocks.prefs.mockResolvedValue({ onboarding_completed: true, free_mode_entered: false });
  mocks.enterFreeMode.mockResolvedValue({ ok: true, freeModeEntered: true });
  mocks.isAdmin.mockResolvedValue({ isAdmin: false });
  mocks.redeemPromo.mockResolvedValue({
    ok: true,
    kind: "free_days",
    code: "FREE7",
    grantedDays: 7,
    grantedLifetime: false,
    periodEnd: new Date(Date.now() + 7 * 86400_000).toISOString(),
    message: "7 days of MealMate Premium added to your account!",
  });
  mocks.createWhopCheckout.mockResolvedValue({
    checkoutConfigId: "ch_mock_1",
    returnUrl: "https://mealsmates.site/premium/complete",
    planKind: "yearly",
    appliedPromo: {
      code: "SAVE25",
      percentOff: 25,
      discountedPriceAmount: 59.99,
      discountedPriceDisplay: "$59.99",
    },
    plan: {
      kind: "yearly",
      title: "Yearly",
      price: "$59.99",
      priceAmount: 59.99,
      period: "year",
      trialDays: 7,
    },
  });
  mocks.getReminder.mockResolvedValue({
    enabled: false,
    planId: null,
    remindAt: null,
    channel: null,
  });
  mocks.load.mockResolvedValue({
    offeringId: "default",
    plans: [
      {
        id: "$rc_annual",
        productId: "premium_yearly",
        kind: "yearly",
        price: "$79.99",
        priceAmount: 79.99,
        currencyCode: "USD",
        period: "year",
        trialDays: 7,
        purchase: mocks.purchase,
      },
      {
        id: "$rc_monthly",
        productId: "premium_monthly",
        kind: "monthly",
        price: "$9.99",
        priceAmount: 9.99,
        currencyCode: "USD",
        period: "month",
        trialDays: 0,
        purchase: mocks.purchase,
      },
    ],
    restore: mocks.restore,
    exitOfferPlan: {
      id: "$rc_exit_annual",
      productId: "premium_exit_yearly",
      kind: "yearly",
      price: "$63.99",
      priceAmount: 63.99,
      currencyCode: "USD",
      period: "year",
      trialDays: 7,
      purchase: mocks.purchase,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("Simple paywall, optional exit offer, and Free Mode entry", () => {
  it("shows the close button immediately, keeps the 20% offer optional, and drops into Free Mode", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(<PremiumPaywall />);

    expect(await screen.findByText(/Eat better\./i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();

    fireEvent.click(screen.getByText("View limited 20% offer"));

    // Paywall 2 (Exit Offer) slides up with X hidden for 2s
    expect(await screen.findByText(/Wait! Here.s 20% OFF just for you/i)).toBeInTheDocument();
    expect(screen.getAllByText(/\$63\.99/).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Continue with limited free mode" }),
    ).not.toBeInTheDocument();

    // After 2 seconds, X fades in on Paywall 2
    act(() => {
      vi.advanceTimersByTime(2050);
    });
    const closeExit = screen.getByRole("button", { name: "Continue with limited free mode" });
    fireEvent.click(closeExit);

    await waitFor(() => expect(mocks.enterFreeMode).toHaveBeenCalledOnce());
    expect(readLocalFreeMode("free-user")).toBe(true);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
  });

  it("sends the primary paywall X to Paywall 2 before Free Mode", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(<PremiumPaywall />);

    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(await screen.findByText(/Wait! Here.s 20% OFF just for you/i)).toBeInTheDocument();
    expect(mocks.enterFreeMode).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2050);
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue with limited free mode" }));

    await waitFor(() => expect(mocks.enterFreeMode).toHaveBeenCalledOnce());
    expect(readLocalFreeMode("free-user")).toBe(true);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
  });

  it("restores Paywall 2 after a refresh when stage=exit is in the URL", async () => {
    window.history.replaceState({}, "", "/premium?stage=exit");
    mount(<PremiumPaywall />);

    expect(await screen.findByText(/Wait! Here.s 20% OFF just for you/i)).toBeInTheDocument();
    expect(screen.queryByText(/Eat better\./i)).not.toBeInTheDocument();
  });

  it("allows Free Mode users into Home & Dining while keeping non-dismissed users on /premium", async () => {
    mocks.path = "/restaurants";
    mocks.prefs.mockResolvedValueOnce({ onboarding_completed: true, free_mode_entered: true });
    mount(
      <ConsumerAccessGate>
        <div>Dining Unlocked</div>
      </ConsumerAccessGate>,
    );
    expect(await screen.findByText("Dining Unlocked")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe("Mia 3 free messages limit and Search #4 paywall popup", () => {
  it("tracks 3 free messages, pops up UpgradeModal on message #4, and handles server 402", async () => {
    mocks.path = "/chat";
    let mia!: MiaContextValue;
    function Capture() {
      mia = useMia();
      return null;
    }

    mocks.aiApi.mockImplementation(
      async (
        _path: string,
        _body: unknown,
        opts?: {
          onQuota?: (q: {
            isPremium: boolean;
            trialActive: boolean;
            freeUsed: number;
            freeLimit: number;
            freeRemaining: number;
          }) => void;
        },
      ) => {
        const callCount = mocks.aiApi.mock.calls.length;
        if (callCount <= 3) {
          opts?.onQuota?.({
            isPremium: false,
            trialActive: false,
            freeUsed: callCount,
            freeLimit: 3,
            freeRemaining: 3 - callCount,
          });
          return { reply: `Suggestion #${callCount}` };
        }
        throw Object.assign(new Error(MIA_FREE_LIMIT_MESSAGE), {
          name: "MiaFreeLimitError",
          code: MIA_FREE_LIMIT_ERROR_CODE,
        });
      },
    );

    mount(
      <UpgradeModalProvider>
        <MiaProvider>
          <Capture />
        </MiaProvider>
      </UpgradeModalProvider>,
    );

    expect(mia.quota?.freeRemaining).toBe(3);

    await act(async () => {
      await mia.ask("Search 1");
    });
    expect(mia.quota?.freeRemaining).toBe(2);

    await act(async () => {
      await mia.ask("Search 2");
    });
    expect(mia.quota?.freeRemaining).toBe(1);

    await act(async () => {
      await mia.ask("Search 3");
    });
    expect(mia.quota?.freeRemaining).toBe(0);

    // Message #4 triggers the paywall modal immediately
    await act(async () => {
      await expect(mia.ask("Search 4")).rejects.toThrow(MIA_FREE_LIMIT_MESSAGE);
    });
    expect(mocks.aiApi).toHaveBeenCalledTimes(3);
    expect(await screen.findByRole("dialog")).toHaveTextContent(MIA_FREE_LIMIT_MESSAGE);
    expect(screen.getByRole("link", { name: "View subscription plans" })).toHaveAttribute(
      "href",
      "/premium",
    );
  });
});

describe("Paywall promo code entry & Whop discount handoff", () => {
  it("applies a percent_discount code to plan pricing and passes it into Whop checkout", async () => {
    mocks.load.mockResolvedValueOnce({
      offeringId: "whop_default",
      provider: "whop",
      plans: [
        {
          id: "whop_yearly",
          productId: "whop_mealmate_yearly",
          kind: "yearly",
          whopPlanKind: "yearly",
          provider: "whop",
          price: "$79.99",
          priceAmount: 79.99,
          currencyCode: "USD",
          period: "year",
          trialDays: 7,
          purchase: mocks.purchase,
        },
      ],
      restore: mocks.restore,
    });
    mocks.redeemPromo.mockResolvedValueOnce({
      ok: true,
      kind: "percent_discount",
      code: "SAVE25",
      grantedDays: 0,
      grantedLifetime: false,
      percentOff: 25,
      periodEnd: null,
      message: "25% discount applied (SAVE25). Choose a plan below to check out.",
    });

    mount(<PremiumPaywall />);
    expect(await screen.findByText(/Eat better\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Have a promo code\?/i }));
    const input = screen.getByLabelText("Promo code");
    fireEvent.change(input, { target: { value: "save25" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply code" }));

    await waitFor(() =>
      expect(mocks.redeemPromo).toHaveBeenCalledWith({ data: { code: "SAVE25" } }),
    );
    expect(await screen.findByText(/SAVE25 · 25% off applied/i)).toBeInTheDocument();
    expect(screen.getAllByText(/\$59\.99/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Start your free trial/i }));
    await waitFor(() => expect(mocks.createWhopCheckout).toHaveBeenCalledWith("yearly", "SAVE25"));
  });
});
