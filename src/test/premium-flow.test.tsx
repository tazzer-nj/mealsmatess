import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PremiumPaywall } from "@/components/premium-paywall";
import { ConsumerAccessGate } from "@/components/consumer-access-gate";
import { Route } from "@/routes/welcome";
import { planKind, sevenDayTrial } from "@/lib/billing-client";
import type { ComponentType, ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  session: { user: null as null | { id: string }, loading: false },
  access: { isPremium: false, loading: false, error: null as Error | null, retry: vi.fn() },
  path: "/planner",
  create: vi.fn(),
  load: vi.fn(),
  verify: vi.fn(),
  purchase: vi.fn(),
  restore: vi.fn(),
  intro: vi.fn(),
  complete: vi.fn(),
  prefs: vi.fn(),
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
vi.mock("@/lib/billing.functions", () => ({
  createPurchaseSession: mocks.create,
  verifyMyPremium: mocks.verify,
  verifyCheckout: mocks.verify,
  getIntroCompletion: mocks.intro,
  completeIntro: mocks.complete,
}));
vi.mock("@/lib/preferences.functions", () => ({
  getMyPreferences: () => mocks.prefs(),
  enterFreeMode: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/billing-client", async (original) => ({
  ...(await original<typeof import("@/lib/billing-client")>()),
  loadBillingStore: mocks.load,
}));
vi.mock("@/components/recipe-image", () => ({ RecipeImage: () => <div>Food photograph</div> }));

const Welcome = Route.options.component as ComponentType;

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
  mocks.session.user = null;
  mocks.path = "/planner";
  mocks.access = { isPremium: false, loading: false, error: null, retry: vi.fn() };
  mocks.create.mockResolvedValue({ appUserId: "synthetic" });
  mocks.verify.mockResolvedValue({ isPremium: true });
  mocks.purchase.mockResolvedValue({});
  mocks.restore.mockResolvedValue({});
  mocks.intro.mockResolvedValue(false);
  mocks.complete.mockResolvedValue(true);
  mocks.prefs.mockResolvedValue(null);
  mocks.load.mockResolvedValue({
    plans: [
      {
        id: "yearly",
        kind: "yearly",
        price: "R399.00",
        period: "year",
        trialDays: 7,
        purchase: mocks.purchase,
      },
    ],
    restore: mocks.restore,
  });
});

afterEach(cleanup);

describe("onboarding and mandatory paywall", () => {
  it("finishes 6 app tour sections and marks tour complete", async () => {
    mocks.session.user = { id: "subscriber" };
    mount(<Welcome />);
    for (let step = 1; step <= 5; step++) {
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(step));
      fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    }
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "6");
    fireEvent.click(screen.getByRole("button", { name: /Get Started/i }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
    expect(mocks.complete).toHaveBeenCalled();
  });

  it("supports keyboard arrow navigation on the app tour", () => {
    mocks.session.user = { id: "subscriber" };
    mount(<Welcome />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  });

  it("keeps tour progress scoped to the signed-in account", () => {
    localStorage.setItem("mealmate.tour-step.v3:user-a", "3");
    mocks.session.user = { id: "user-b" };
    mount(<Welcome />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  });

  it("resumes the signed-in account's saved tour step", () => {
    localStorage.setItem("mealmate.tour-step.v3:user-b", "3");
    mocks.session.user = { id: "user-b" };
    mount(<Welcome />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
  });

  it("renders the Simple & Premium paywall copy and two-plan layout", async () => {
    mount(<PremiumPaywall />);

    expect(
      await screen.findByRole("heading", { name: /Simple plans\. Serious cooking\./i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Pick the plan that fits your kitchen. 7-day free trial. Cancel anytime."),
    ).toBeInTheDocument();
    for (const title of [
      "Smart meal planning",
      "Mia AI assistant",
      "Discover more",
      "Kitchen management",
    ]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText("Choose your plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(
      screen.getByText("Cancel anytime. Terms and subscription details apply."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start 7-day free trial" })).toBeInTheDocument();
  });

  it("shows a retryable error when the store returns no plans", async () => {
    mocks.load.mockResolvedValueOnce({ plans: [], restore: mocks.restore });
    mount(<PremiumPaywall />);

    expect(await screen.findByText("Subscription plans unavailable")).toBeInTheDocument();
    expect(screen.getByText(/No subscription plans are available right now/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry loading plans/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Start 7-day free trial|Subscribe/i }),
    ).toBeDisabled();
  });

  it("resumes a confirmed purchase without offering another checkout", async () => {
    mocks.create.mockResolvedValueOnce({ appUserId: "existing", isActive: true });
    mount(<PremiumPaywall />);
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/auth", replace: true }),
      ),
    );
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.purchase).not.toHaveBeenCalled();
  });

  it("keeps cancelled checkout on the paywall with no free exit", async () => {
    mocks.purchase.mockRejectedValue({ userCancelled: true });
    mount(<PremiumPaywall />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Start 7-day free trial|Subscribe/ }),
    );
    await screen.findByText(/Checkout cancelled/);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(screen.queryByText(/Continue Free|Skip|Close paywall/)).not.toBeInTheDocument();
    expect(screen.getByText(/7-day free trial, then R399\.00\/year/)).toBeInTheDocument();
  });

  it("handles pending store payments without opening the app", async () => {
    mocks.purchase.mockRejectedValue({ errorCode: 20, name: "PaymentPendingError" });
    mount(<PremiumPaywall />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Start 7-day free trial|Subscribe/ }),
    );
    await screen.findByText(/pending confirmation/);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Check subscription access" })).toBeEnabled();
  });

  it("waits for server verification after payment before opening app tour or sign-in", async () => {
    let resolve!: (value: unknown) => void;
    mocks.verify.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    mount(<PremiumPaywall />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Start 7-day free trial|Subscribe/ }),
    );
    await waitFor(() => expect(mocks.verify).toHaveBeenCalled());
    expect(mocks.navigate).not.toHaveBeenCalled();
    resolve({ isPremium: true });
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/auth", replace: true }),
      ),
    );
  });

  it("restores an existing account without another purchase", async () => {
    mocks.session.user = { id: "subscriber" };
    mount(<PremiumPaywall />);
    const restore = (await screen.findAllByRole("button", { name: "Restore Purchases" }))[0]!;
    await waitFor(() => expect(restore).not.toBeDisabled());
    fireEvent.click(restore);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
    expect(mocks.restore).toHaveBeenCalledOnce();
    expect(mocks.purchase).not.toHaveBeenCalled();
  });

  it("keeps failed verification retryable without opening the app", async () => {
    mocks.verify.mockRejectedValue(new Error("offline"));
    mount(<PremiumPaywall />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Start 7-day free trial|Subscribe/ }),
    );
    await screen.findByText(/couldn’t confirm/);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Check subscription access" })).toBeEnabled();
  });

  it("keeps an inactive restored purchase on the paywall", async () => {
    mocks.verify.mockResolvedValue({ isPremium: false });
    mount(<PremiumPaywall />);
    const restore = (await screen.findAllByRole("button", { name: "Restore Purchases" }))[0]!;
    await waitFor(() => expect(restore).not.toBeDisabled());
    fireEvent.click(restore);
    await screen.findByText(/No active subscription was found/, {}, { timeout: 4000 });
    expect(screen.getByRole("button", { name: /Start 7-day free trial|Subscribe/ })).toBeEnabled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.purchase).not.toHaveBeenCalled();
  });

  it("blocks checkout while offline", async () => {
    mount(<PremiumPaywall />);
    const purchase = await screen.findByRole("button", {
      name: /Start 7-day free trial|Subscribe/,
    });
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    fireEvent(window, new Event("offline"));
    expect(purchase).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("You’re offline");
    expect(mocks.purchase).not.toHaveBeenCalled();
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    fireEvent(window, new Event("online"));
  });

  it("shows a useful retryable error instead of inventing fallback prices", async () => {
    mocks.load.mockRejectedValue(new Error("unconfigured"));
    mount(<PremiumPaywall />);
    await screen.findByText(/Choose your plan/);
    await screen.findByText(/Subscription plans unavailable/);
    expect(screen.getByRole("button", { name: "Retry loading plans" })).toBeEnabled();
    expect(screen.queryByText("7 days free")).not.toBeInTheDocument();
  });

  it("applies a free trial across yearly, monthly, and family plans", async () => {
    mocks.load.mockResolvedValueOnce({
      plans: [
        {
          id: "yearly",
          kind: "yearly",
          price: "R399.00",
          period: "year",
          trialDays: 7,
          purchase: mocks.purchase,
        },
        {
          id: "monthly",
          kind: "monthly",
          price: "R189.00",
          period: "month",
          trialDays: 0,
          purchase: mocks.purchase,
        },
        {
          id: "family",
          kind: "family",
          price: "R249.00",
          period: "month",
          trialDays: 0,
          purchase: mocks.purchase,
        },
      ],
      restore: mocks.restore,
    });
    mount(<PremiumPaywall />);
    await screen.findAllByText("R399.00");
    expect(screen.getByText(/Start your 7-day free trial/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Monthly"));
    expect(screen.getByRole("button", { name: "Subscribe" })).toBeEnabled();
    expect(screen.getByText(/due today/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Compare plans"));
    fireEvent.click(await screen.findByText("Family Premium"));
    expect(screen.getByRole("button", { name: "Subscribe" })).toBeEnabled();
    expect(screen.getByText(/due today/)).toBeInTheDocument();
  });

  it("does not invent trial eligibility or map unrelated package names", () => {
    expect(sevenDayTrial("P7D", false)).toBe(7);
    expect(sevenDayTrial("P1W", false)).toBe(7);
    expect(sevenDayTrial("P3D", false)).toBe(0);
    expect(sevenDayTrial("P7D", true)).toBe(0);
    expect(planKind("family", "household", "P1M")).toBe("family");
    expect(planKind("a", "product", "P1Y")).toBe("yearly");
    expect(planKind("a", "product", "P3M")).toBeNull();
  });
});

describe("Consumer route enforcement", () => {
  it("redirects an unauthenticated user to /auth without mounting protected content", async () => {
    mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/auth", replace: true }),
      ),
    );
    expect(screen.queryByText("Protected app")).not.toBeInTheDocument();
  });

  it("redirects authenticated user without onboarding to /onboarding", async () => {
    mocks.session.user = { id: "new-user" };
    mocks.prefs.mockResolvedValue(null);
    mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/onboarding", replace: true }),
    );
    expect(screen.queryByText("Protected app")).not.toBeInTheDocument();
  });

  it("never shows a paywall before onboarding on /premium", async () => {
    mocks.session.user = { id: "new-user-on-premium" };
    mocks.prefs.mockResolvedValue(null);
    mocks.path = "/premium";
    mount(
      <ConsumerAccessGate>
        <div>Paywall Screen</div>
      </ConsumerAccessGate>,
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/onboarding", replace: true }),
    );
    expect(screen.queryByText("Paywall Screen")).not.toBeInTheDocument();
  });

  it("redirects completed onboarding without premium to /premium", async () => {
    mocks.session.user = { id: "onboarded-unpaid" };
    mocks.prefs.mockResolvedValue({ onboarding_completed: true });
    mocks.access.isPremium = false;
    mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
    expect(screen.queryByText("Protected app")).not.toBeInTheDocument();
  });

  it("admits a verified premium subscriber directly to Home without forcing the tour", async () => {
    mocks.session.user = { id: "paid-notour" };
    mocks.prefs.mockResolvedValue({ onboarding_completed: true });
    mocks.access.isPremium = true;
    mocks.intro.mockResolvedValue(false);
    mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    expect(await screen.findByText("Protected app")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalledWith({ to: "/welcome", replace: true });
  });

  it("admits users immediately while pending or refreshing subscription status", async () => {
    mocks.session.user = { id: "subscriber" };
    mocks.prefs.mockResolvedValue({ onboarding_completed: true });
    mocks.intro.mockResolvedValue(true);
    mocks.access.loading = true;
    const page = mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    expect(screen.getByText("Protected app")).toBeInTheDocument();
    page.unmount();

    mocks.access.loading = false;
    mocks.access.error = new Error("offline");
    const failure = mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    expect(screen.getByText("Protected app")).toBeInTheDocument();
    failure.unmount();

    mocks.access.error = null;
    mocks.access.isPremium = true;
    mount(
      <ConsumerAccessGate>
        <div>Protected app</div>
      </ConsumerAccessGate>,
    );
    expect(await screen.findByText("Protected app")).toBeInTheDocument();
  });

  it("keeps legal and sign-in recovery available without exposing the app", () => {
    mocks.path = "/legal/terms";
    mount(
      <ConsumerAccessGate>
        <div>Legal terms</div>
      </ConsumerAccessGate>,
    );
    expect(screen.getByText("Legal terms")).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("never traps /premium behind subscription-error or checking-access screens", () => {
    mocks.session.user = { id: "user-on-paywall" };
    mocks.path = "/premium";
    mocks.access.error = new Error("offline");
    const errored = mount(
      <ConsumerAccessGate>
        <div>Paywall Screen</div>
      </ConsumerAccessGate>,
    );
    expect(screen.getByText("Paywall Screen")).toBeInTheDocument();
    expect(screen.queryByText(/Let’s check your subscription/)).not.toBeInTheDocument();
    errored.unmount();

    mocks.access.error = null;
    mocks.access.loading = true;
    mount(
      <ConsumerAccessGate>
        <div>Paywall Screen</div>
      </ConsumerAccessGate>,
    );
    expect(screen.getByText("Paywall Screen")).toBeInTheDocument();
    expect(screen.queryByText(/Checking your access/)).not.toBeInTheDocument();
  });

  it("renders Manage MealMate Premium view instead of redirecting when a signed-in active subscriber opens Premium", async () => {
    mocks.session.user = { id: "subscriber-1" };
    mocks.path = "/premium";
    mocks.access = {
      isPremium: true,
      loading: false,
      error: null,
      retry: vi.fn(),
      tier: "annual",
      entitlement: {
        isPremium: true,
        tier: "annual",
        status: "active",
        trialActive: false,
        periodEnd: "2027-01-15T00:00:00.000Z",
        trialEnd: null,
        store: "whop",
        autoRenew: true,
        isManual: false,
        verifiedUntil: Date.now() + 60_000,
      },
    } as typeof mocks.access;

    mount(<PremiumPaywall />);

    expect(await screen.findByRole("heading", { name: /Yearly Premium/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Restore Purchases/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Refresh status/i })).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("displays localized ZAR pricing and checkout note when loading Whop store in ZAR", async () => {
    const { loadBillingStore } =
      await vi.importActual<typeof import("@/lib/billing-client")>("@/lib/billing-client");
    const store = await loadBillingStore(
      {
        appUserId: "user-za",
        offering: "default",
        isActive: false,
        webApiKey: null,
        androidApiKey: null,
        iosApiKey: null,
        whopEnabled: true,
        provider: "whop",
      },
      "ZAR",
    );

    const monthly = store.plans.find((p) => p.kind === "monthly");
    const yearly = store.plans.find((p) => p.kind === "yearly");
    expect(monthly?.currencyCode).toBe("ZAR");
    expect(monthly?.price).toContain("189");
    expect(monthly?.billingNote).toMatch(/Charged at \$9\.99 USD at Whop checkout/i);
    expect(yearly?.currencyCode).toBe("ZAR");
    expect(yearly?.price).toContain("1,399");
  });
});

describe("onboarding Pro paywall", () => {
  it("shows the Pro versus Free comparison and lets the user continue free", async () => {
    mocks.create.mockResolvedValue({ appUserId: "synthetic", webApiKey: "rc_web_key" });
    mocks.load.mockResolvedValue({
      plans: [
        {
          id: "monthly",
          kind: "monthly",
          price: "R189",
          period: "month",
          trialDays: 7,
          purchase: mocks.purchase,
        },
        {
          id: "yearly",
          kind: "yearly",
          price: "R1,399",
          period: "year",
          trialDays: 7,
          purchase: mocks.purchase,
        },
      ],
      restore: mocks.restore,
    });
    mount(<PremiumPaywall variant="onboarding" />);

    expect(
      await screen.findByRole("heading", { name: /Make every meal count/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pro" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByText(/Unlimited Mia AI recipe creation/i)).toBeInTheDocument();
    expect(screen.getByText(/2 AI recipe generations a day/i)).toBeInTheDocument();
    expect(await screen.findByText("R1,399")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start your 7-day free trial/i })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /Continue with MealMate Free/i }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true }));
  });
});
