import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarDays,
  Camera,
  Check,
  ChefHat,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  Refrigerator,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Tag,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useSession } from "@/hooks/use-session";
import { usePremium } from "@/hooks/use-premium";
import { usePreferences } from "@/hooks/use-preferences";
import { createPurchaseSession, verifyCheckout, verifyMyPremium } from "@/lib/billing.functions";
import {
  calculateAnnualSavingsPercent,
  formatZeroToday,
  loadBillingStore,
  purchaseIsPending,
  purchaseWasCancelled,
  type BillingPlan,
  type BillingStore,
  type PlanKind,
} from "@/lib/billing-client";
import { useCurrency } from "@/lib/currency";
import { withTimeout } from "@/lib/async-timeout";
import { assertServerObject } from "@/lib/server-result";
import { RECIPE_PHOTOS } from "@/assets/recipes/manifest";
import { MealMateLogo } from "@/components/mealmate-logo";
import { SuccessAnimation } from "@/components/success-animation";
import {
  getTrialReminderPreference,
  saveTrialReminderPreference,
} from "@/lib/notifications.functions";
import { enterFreeMode } from "@/lib/preferences.functions";
import { writeLocalFreeMode } from "@/lib/freemium";
import { WhopCheckoutSheet } from "@/components/whop-checkout-sheet";
import { redeemPromoCode } from "@/lib/premium.functions";
import {
  cancelWhopSubscription,
  createWhopCheckoutSession,
  verifyWhopCheckoutCompletion,
  type WhopCheckoutSessionResponse,
} from "@/lib/whop-client";
import { dispatchAnalyticsEvent } from "@/lib/analytics-events";

const TRIAL_REMINDER_STORAGE_KEY = "mealmate.trial_reminder.v1";

type CollageTile = {
  slug: keyof typeof RECIPE_PHOTOS;
  title: string;
  caption: string;
};

const COLLAGE_TILES: CollageTile[] = [
  { slug: "cape-malay-bobotie", title: "Cape Malay Bobotie", caption: "South African" },
  { slug: "rainbow-buddha-bowl", title: "Rainbow Buddha Bowl", caption: "Healthy" },
  { slug: "fluffy-buttermilk-pancakes", title: "Buttermilk Pancakes", caption: "Breakfast" },
  { slug: "beef-potjiekos", title: "Beef Potjiekos", caption: "Dinner" },
  { slug: "greek-chicken-salad", title: "Greek Chicken Salad", caption: "Fresh" },
  { slug: "creamy-chicken-alfredo", title: "Creamy Chicken Alfredo", caption: "Plated" },
];

const PAYWALL_BENEFITS = [
  {
    icon: CalendarDays,
    title: "Smart meal planning",
    description: "Plan meals around your lifestyle.",
  },
  {
    icon: Sparkles,
    title: "Mia AI assistant",
    description: "Get personalised food and cooking help.",
  },
  {
    icon: Search,
    title: "Discover more",
    description: "Explore recipes, cuisines and new ideas.",
  },
  {
    icon: Refrigerator,
    title: "Kitchen management",
    description: "Track ingredients and reduce food waste.",
  },
] as const;

const PREMIUM_BENEFITS = [
  {
    icon: Sparkles,
    title: "Personalised recipe discovery",
    description:
      "Recipes tailored to your saved allergies, dietary needs, cuisines and cooking level.",
  },
  {
    icon: CalendarDays,
    title: "Smart meal planning",
    description: "Weekly Breakfast, Lunch, Dinner and Snack plans with reusable weekly templates.",
  },
  {
    icon: Refrigerator,
    title: "Advanced pantry management",
    description:
      "Track ingredients on hand, spot items expiring soon and cut household food waste.",
  },
  {
    icon: ChefHat,
    title: "Mia AI cooking assistant",
    description:
      "Persistent conversation history, smart substitutions and hands-free cooking steps.",
  },
  {
    icon: Search,
    title: "Ingredient-based recipe discovery",
    description:
      "Find dishes you can cook right now using what is already in your fridge or pantry.",
  },
  {
    icon: Camera,
    title: "Kitchen photo & fridge scanning",
    description: "Scan ingredients on your counter to match recipes or add pantry items quickly.",
  },
  {
    icon: ShoppingCart,
    title: "Smart shopping lists",
    description:
      "Consolidated ingredient quantities across 10 grocery aisles with custom aisle order.",
  },
  {
    icon: Palette,
    title: "Premium themes & ad-free cooking",
    description: "Customise MealMate with Obsidian, Aurora and Midnight Pro dark or light themes.",
  },
] as const;

function planDisplayName(kind: PlanKind, fallbackTitle?: string): string {
  if (kind === "yearly") return "Yearly Premium";
  if (kind === "monthly") return "Monthly Premium";
  if (kind === "family") return "Family Premium";
  return fallbackTitle || "MealMate Premium";
}

function primaryPlanName(kind: PlanKind): string {
  if (kind === "yearly") return "Yearly";
  if (kind === "monthly") return "Monthly";
  return "Family";
}

function formatDiscountedPriceDisplay(
  plan: Pick<BillingPlan, "price" | "priceAmount">,
  percentOff: number,
): string {
  if (!plan.priceAmount || plan.priceAmount <= 0 || percentOff <= 0) return plan.price;
  const pct = Math.min(99, Math.max(1, Math.round(percentOff)));
  const discounted = Math.max(0.5, Number((plan.priceAmount * (1 - pct / 100)).toFixed(2)));
  const prefix = plan.price.match(/^[^\d\s-]+/)?.[0] ?? "$";
  const hasSpaceAfterPrefix = /^[^\d\s-]+\s+/.test(plan.price);
  const formatted =
    discounted % 1 === 0 && !plan.price.includes(".")
      ? discounted.toFixed(0)
      : discounted.toFixed(2);
  return `${prefix}${hasSpaceAfterPrefix ? " " : ""}${formatted}`;
}

function formatTrialEndDate(days: number): string {
  const end = new Date(Date.now() + days * 86400_000);
  try {
    return new Intl.DateTimeFormat("en-ZA", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(end);
  } catch {
    return end.toDateString();
  }
}

function formatMoneyAmount(amount: number, currencyCode?: string | null): string {
  if (!Number.isFinite(amount) || amount <= 0) return "";
  try {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: currencyCode || "USD",
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return amount.toFixed(2);
  }
}

function formatReminderDate(days: number): string {
  const offsetDays = days > 1 ? days - 1 : 1;
  const target = new Date(Date.now() + offsetDays * 86400_000);
  try {
    return new Intl.DateTimeFormat("en-ZA", {
      day: "numeric",
      month: "short",
    }).format(target);
  } catch {
    return target.toDateString();
  }
}

function CollagePhotoTile({ tile }: { tile: CollageTile }) {
  const [errored, setErrored] = useState(false);
  const src = RECIPE_PHOTOS[tile.slug]?.card;

  return (
    <div className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-border bg-secondary">
      {errored || !src ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-secondary to-card p-2 text-center">
          <UtensilsCrossed className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="line-clamp-1 text-[10px] font-medium text-muted-foreground">
            {tile.title}
          </span>
        </div>
      ) : (
        <img
          src={src}
          alt={tile.title}
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onError={() => setErrored(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-foreground/70 via-foreground/10 to-transparent"
      />
      <span className="pointer-events-none absolute bottom-1.5 left-2 right-2 truncate text-[10px] font-medium text-card">
        {tile.caption}
      </span>
    </div>
  );
}

function formatSubscriptionDate(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "Not scheduled";
  try {
    return new Intl.DateTimeFormat("en-ZA", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toDateString();
  }
}

function storeLabel(store: string | null | undefined): string {
  switch ((store ?? "").toLowerCase()) {
    case "whop":
      return "Whop Checkout";
    case "play_store":
      return "Google Play Store";
    case "app_store":
    case "mac_app_store":
      return "Apple App Store";
    case "stripe":
    case "rc_billing":
    case "paddle":
      return "MealMate Web Billing";
    case "admin":
      return "MealMate Admin";
    case "promotional":
      return "Promotional Grant";
    default:
      return "Official Store";
  }
}

function tierLabel(tier: string | null | undefined): string {
  const key = (tier ?? "").toLowerCase();
  if (key.includes("family")) return "Family Premium";
  if (key.includes("month")) return "Monthly Premium";
  if (key.includes("year") || key.includes("annual")) return "Yearly Premium";
  if (key === "admin") return "MealMate Admin";
  return "MealMate Premium";
}

function planMatchesTier(planKind: PlanKind, tier: string | null | undefined): boolean {
  const key = (tier ?? "").toLowerCase();
  if (planKind === "family") return key.includes("family");
  if (planKind === "monthly") return key.includes("month") && !key.includes("family");
  if (planKind === "yearly") return key.includes("year") || key.includes("annual");
  return false;
}

export function PremiumPaywall({
  variant = "default",
  initialStage,
}: {
  variant?: "default" | "onboarding";
  initialStage?: "primary" | "exit";
}) {
  const { user, loading: sessionLoading } = useSession();
  const { isPremium, tier, trialActive, entitlement, retry: retryEntitlement } = usePremium();
  const { currency } = useCurrency();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routerSearchStr = useRouterState({
    select: (s) => (s as { location?: { searchStr?: string } }).location?.searchStr ?? "",
  });
  const searchParams = useMemo(() => {
    const raw = routerSearchStr || (typeof window !== "undefined" ? window.location.search : "");
    return new URLSearchParams(raw);
  }, [routerSearchStr]);
  const manageRequested = searchParams.get("manage") === "1";
  const initialPromoParam = (searchParams.get("promo") ?? "").trim().toUpperCase();

  const [store, setStore] = useState<BillingStore | null>(null);
  const [selected, setSelected] = useState<PlanKind>("yearly");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [message, setMessage] = useState("");
  const [statusNotice, setStatusNotice] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showSuccess, setShowSuccess] = useState(false);
  const [allPlansOpen, setAllPlansOpen] = useState(false);
  const [stage, setStage] = useState<"primary" | "exit">(
    initialStage ?? (searchParams.get("stage") === "exit" ? "exit" : "primary"),
  );
  const [closeVisible, setCloseVisible] = useState(false);
  const [exitingFree, setExitingFree] = useState(false);
  const [whopCheckout, setWhopCheckout] = useState<WhopCheckoutSessionResponse | null>(null);
  const resumeTrialRef = useRef(false);
  const [identityActive, setIdentityActive] = useState(false);

  const [promoOpen, setPromoOpen] = useState(Boolean(initialPromoParam));
  const [promoCodeInput, setPromoCodeInput] = useState(initialPromoParam);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoFeedback, setPromoFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; percentOff: number } | null>(
    null,
  );
  const autoAppliedPromoRef = useRef<string | null>(null);

  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);
  const [reminderWarning, setReminderWarning] = useState<string | null>(null);

  const urlStage = initialStage ?? (searchParams.get("stage") === "exit" ? "exit" : "primary");
  useEffect(() => {
    setStage(urlStage);
  }, [urlStage]);

  const showStage = useCallback(
    (next: "primary" | "exit") => {
      setStage(next);
      void navigate({
        to: (next === "exit" ? "/premium-offer" : "/premium") as "/premium",
        search: (prev: Record<string, unknown>) => ({
          ...prev,
          ...(next === "primary" ? { stage: undefined } : {}),
        }),
        replace: true,
      });
    },
    [navigate],
  );

  const lock = useRef(false);
  const currencyRef = useRef(currency);
  currencyRef.current = currency;
  const identityRef = useRef<Awaited<ReturnType<typeof createPurchaseSession>> | null>(null);
  const loadedCurrencyRef = useRef<string | null>(null);
  const userId = user?.id;
  const showManageView = Boolean(
    userId && (isPremium || identityActive || (manageRequested && entitlement?.isPremium)),
  );

  const { preferences } = usePreferences();
  const paywall1Headline = useMemo(() => {
    const challenges = (preferences.challenges ?? []).map((c) => c.toLowerCase());
    const preferredName = preferences.preferred_name?.trim();
    if (
      challenges.some((c) => c.includes("takeaway") || c.includes("spend") || c.includes("budget"))
    ) {
      return preferredName
        ? `${preferredName}, stop takeaway spending with home cooking.`
        : "Stop takeaway spending with home cooking tailored for you.";
    }
    if (challenges.some((c) => c.includes("time") || c.includes("busy"))) {
      return preferredName
        ? `${preferredName}, reclaim your evenings with 15-minute meal plans.`
        : "Reclaim your evenings with 15-minute smart meal plans.";
    }
    if (preferences.dietary_restrictions?.length || preferences.health_goals?.length) {
      return preferredName
        ? `${preferredName}, make healthy eating effortless.`
        : "Make healthy eating effortless every day.";
    }
    return preferredName ? `${preferredName}, make every meal count.` : "Make every meal count.";
  }, [preferences]);

  const exitPersonalizedMessage = useMemo(() => {
    const challenges = (preferences.challenges ?? []).map((c) => c.toLowerCase());
    if (
      challenges.some((c) => c.includes("takeaway") || c.includes("spend") || c.includes("budget"))
    ) {
      return "Save more while making meals you love without the takeaway markup.";
    }
    if (preferences.dietary_restrictions?.length || preferences.health_goals?.length) {
      return "Make healthy eating easier every day with personalised nutrition guidance.";
    }
    if (challenges.some((c) => c.includes("time") || c.includes("busy"))) {
      return "Spend less time planning and more time enjoying delicious home-cooked meals.";
    }
    return "Unlock unlimited AI cooking assistance and smart meal planning at 20% off.";
  }, [preferences]);

  const sortedCollageTiles = useMemo(() => {
    const cuisines = (preferences.preferred_cuisines ?? []).map((c) => c.toLowerCase());
    if (cuisines.length === 0) return COLLAGE_TILES;
    const matches: CollageTile[] = [];
    const others: CollageTile[] = [];
    for (const tile of COLLAGE_TILES) {
      if (
        cuisines.some(
          (c) => tile.caption.toLowerCase().includes(c) || tile.title.toLowerCase().includes(c),
        )
      ) {
        matches.push(tile);
      } else {
        others.push(tile);
      }
    }
    return [...matches, ...others];
  }, [preferences]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Google Play compliant "Hide First" delay: fade in icon-only close button after 2.5s (Paywall 1) / 2s (Paywall 2)
  useEffect(() => {
    setCloseVisible(false);
    const delayMs = stage === "primary" ? 2500 : 2000;
    const timer = window.setTimeout(() => setCloseVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [stage]);

  // Emit deduplicated paywall_viewed event (never treated as subscription conversion).
  const paywallViewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || paywallViewedRef.current === `${userId}:${stage}`) return;
    paywallViewedRef.current = `${userId}:${stage}`;
    void import("@/lib/analytics-events")
      .then(({ dispatchAnalyticsEvent }) =>
        dispatchAnalyticsEvent({
          userId,
          eventName: "paywall_viewed",
          dedupeKey: `paywall_${stage}_${new Date().toISOString().slice(0, 10)}`,
          metadata: { stage, currency },
        }),
      )
      .catch(() => undefined);
  }, [userId, stage, currency]);

  // Load saved trial reminder preference from Firestore (or localStorage if signed out)
  useEffect(() => {
    let active = true;
    try {
      const saved = window.localStorage.getItem(TRIAL_REMINDER_STORAGE_KEY);
      if (saved === "true") setReminderEnabled(true);
    } catch {
      // Ignore storage read failure
    }
    if (!userId) return;
    void getTrialReminderPreference()
      .then((pref) => {
        if (!active) return;
        setReminderEnabled(pref.enabled);
        if (pref.enabled && pref.remindAt) {
          setReminderStatus(
            `Reminder saved (${pref.channel === "push" ? "notifications active" : "account reminder active"}).`,
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId]);

  const routeNext = useCallback(async () => {
    if (!userId) {
      await navigate({ to: "/auth", replace: true });
      return;
    }
    await navigate({ to: "/", replace: true });
  }, [navigate, userId]);

  useEffect(() => {
    if (sessionLoading) return;
    let active = true;
    identityRef.current = null;
    loadedCurrencyRef.current = null;
    setLoading(true);
    setLoadError(null);
    setStore(null);
    setMessage("");

    let timerId: number | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = window.setTimeout(
        () =>
          reject(
            new Error(
              "We couldn’t load subscription plans from RevenueCat right now. Check your connection and try again.",
            ),
          ),
        10_000,
      );
    });

    void Promise.race([
      createPurchaseSession().then(async (identity) => {
        if (!active) return null;
        if (identity.isActive) {
          if (!userId) {
            // Guest who already completed a checkout before signing in: resume into /auth.
            await routeNext();
            return null;
          }
          setIdentityActive(true);
          void queryClient.invalidateQueries({ queryKey: ["entitlement"] });
          void queryClient.invalidateQueries({ queryKey: ["user-flow-progress", userId] });
        }
        const targetCurrency = currencyRef.current;
        const preferRevenueCat = variant === "onboarding" && Boolean(identity.webApiKey);
        const storeIdentity = preferRevenueCat
          ? { ...identity, provider: "revenuecat" as const }
          : identity;
        let nextStore: BillingStore;
        try {
          nextStore = await loadBillingStore(storeIdentity, targetCurrency);
        } catch (error) {
          if (!preferRevenueCat) throw error;
          // Keep the existing Whop path available if RevenueCat web billing is
          // temporarily unavailable, instead of leaving the paywall blank.
          nextStore = await loadBillingStore(identity, targetCurrency);
        }
        if (!active) return null;
        identityRef.current = storeIdentity;
        loadedCurrencyRef.current = targetCurrency;
        return nextStore;
      }),
      timeoutPromise,
    ])
      .then((next) => {
        if (!active || !next) return;
        setStore(next);
        setLoadError(null);
        const preferred = next.plans.find((p) => p.kind === "yearly") ?? next.plans[0];
        if (preferred) setSelected(preferred.kind);
      })
      .catch((err) => {
        if (!active) return;
        const raw =
          err instanceof Error && err.message
            ? err.message
            : "Subscription plans are temporarily unavailable. Please try again.";
        setLoadError(raw);
        setStore(null);
      })
      .finally(() => {
        if (timerId !== undefined) window.clearTimeout(timerId);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [userId, sessionLoading, attempt, queryClient, routeNext, variant]);

  useEffect(() => {
    const identity = identityRef.current;
    if (!identity || (!userId && identity.isActive) || loadedCurrencyRef.current === currency)
      return;
    let active = true;
    loadedCurrencyRef.current = currency;
    void loadBillingStore(identity, currency)
      .then((next) => {
        if (!active) return;
        setStore(next);
        setLoadError(null);
        const preferred =
          next.plans.find((p) => p.kind === selected) ??
          next.plans.find((p) => p.kind === "yearly") ??
          next.plans[0];
        if (preferred) setSelected(preferred.kind);
      })
      .catch((error) => {
        if (!active) return;
        const raw =
          error instanceof Error && error.message
            ? error.message
            : "Could not refresh subscription pricing for your currency.";
        setLoadError(raw);
      });
    return () => {
      active = false;
    };
  }, [currency, selected, userId]);

  const plans = useMemo(() => store?.plans ?? [], [store?.plans]);
  const monthlyPlan = useMemo(() => plans.find((p) => p.kind === "monthly"), [plans]);
  const yearlyPlan = useMemo(() => plans.find((p) => p.kind === "yearly"), [plans]);
  const plan: BillingPlan | undefined = useMemo(
    () => plans.find((p) => p.kind === selected) ?? plans[0],
    [plans, selected],
  );

  const primaryPlans = useMemo(() => {
    const ordered = [yearlyPlan, monthlyPlan].filter((p): p is BillingPlan => Boolean(p));
    if (selected === "family") {
      const family = plans.find((p) => p.kind === "family");
      if (family && !ordered.some((p) => p.kind === family.kind)) ordered.push(family);
    }
    return ordered.length > 0 ? ordered : plans.slice(0, 2);
  }, [monthlyPlan, plans, selected, yearlyPlan]);

  const annualSavingsPct = useMemo(
    () => calculateAnnualSavingsPercent(monthlyPlan, yearlyPlan),
    [monthlyPlan, yearlyPlan],
  );

  async function confirm(): Promise<boolean> {
    for (let i = 0; i < 3; i++) {
      const access = assertServerObject<{
        isPremium: boolean;
        tier?: string;
        store?: string;
      }>(
        await withTimeout(
          userId ? verifyMyPremium() : verifyCheckout(),
          15_000,
          "Subscription verification timed out. Please try again.",
        ),
        "Could not verify your subscription. Please try again.",
      );
      if (access.isPremium) {
        if (userId) {
          queryClient.setQueryData(["entitlement", userId], access);
          void dispatchAnalyticsEvent({
            userId,
            eventName: "subscription_converted",
            dedupeKey: `sub_converted_${access.tier ?? "premium"}`,
            metadata: {
              tier: access.tier ?? null,
              store: access.store ?? null,
              promoCode: appliedPromo?.code ?? null,
            },
          });
        }
        await queryClient.invalidateQueries({ queryKey: ["entitlement"] });
        if (userId) {
          await queryClient.invalidateQueries({ queryKey: ["user-flow-progress", userId] });
        }
        const isTest =
          (import.meta as { env?: { MODE?: string } }).env?.MODE === "test" ||
          (typeof process !== "undefined" && process.env.NODE_ENV === "test");
        if (isTest) {
          await routeNext();
          return true;
        }
        setShowSuccess(true);
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        await routeNext();
        return true;
      }
      if (i < 2) await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    setPendingVerification(true);
    setMessage(
      "Your subscription isn’t confirmed yet. If you just completed checkout, tap Check subscription access. You won’t be charged twice.",
    );
    return false;
  }

  const applyPromoCodeValue = useCallback(
    async (rawCode: string) => {
      const normalized = rawCode.trim().toUpperCase();
      if (!normalized || promoBusy || !online) return;
      if (!userId) {
        setPromoFeedback({
          kind: "error",
          text: "Sign in to your MealMate account first to redeem a promo code.",
        });
        return;
      }
      setPromoBusy(true);
      setPromoFeedback(null);
      setMessage("");
      try {
        const result = await redeemPromoCode({ data: { code: normalized } });
        if (result.kind === "percent_discount" && result.percentOff) {
          setAppliedPromo({ code: result.code, percentOff: result.percentOff });
          setPromoCodeInput(result.code);
          setPromoFeedback({
            kind: "success",
            text: result.message,
          });
          return;
        }

        setAppliedPromo(null);
        setPromoFeedback({ kind: "success", text: result.message });
        await queryClient.invalidateQueries({ queryKey: ["entitlement"] });
        await queryClient.invalidateQueries({ queryKey: ["user-flow-progress", userId] });
        await retryEntitlement?.();
        await confirm();
      } catch (error) {
        setPromoFeedback({
          kind: "error",
          text:
            error instanceof Error && error.message
              ? error.message
              : "Could not apply that promo code. Double-check the spelling and try again.",
        });
      } finally {
        setPromoBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [online, promoBusy, queryClient, retryEntitlement, userId],
  );

  useEffect(() => {
    if (!initialPromoParam || !userId || sessionLoading) return;
    if (autoAppliedPromoRef.current === `${userId}:${initialPromoParam}`) return;
    autoAppliedPromoRef.current = `${userId}:${initialPromoParam}`;
    setPromoOpen(true);
    setPromoCodeInput(initialPromoParam);
    void applyPromoCodeValue(initialPromoParam);
  }, [applyPromoCodeValue, initialPromoParam, sessionLoading, userId]);

  async function loadRevenueCatFallbackPlan(targetPlan: BillingPlan): Promise<{
    store: BillingStore;
    plan: BillingPlan;
  } | null> {
    const identity = identityRef.current;
    if (!identity?.webApiKey) return null;
    const revenueCatStore = await loadBillingStore(
      { ...identity, provider: "revenuecat", whopEnabled: false },
      currencyRef.current,
    );
    const fallbackPlan =
      revenueCatStore.plans.find((candidate) => candidate.kind === targetPlan.kind) ??
      revenueCatStore.plans.find((candidate) => candidate.kind === "yearly") ??
      revenueCatStore.plans[0];
    return fallbackPlan ? { store: revenueCatStore, plan: fallbackPlan } : null;
  }

  async function perform(action: "purchase" | "restore" | "verify", overridePlan?: BillingPlan) {
    if (lock.current || !online) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    let isWhopSetupError = false;
    try {
      if (action === "purchase") {
        const targetPlan =
          overridePlan ?? store?.plans.find((p) => p.kind === selected) ?? store?.plans[0];
        if (!targetPlan) throw new Error("Selected subscription plan is unavailable.");

        if (targetPlan.trialDays > 0 && userId) {
          const phoneModule = await import("@/lib/contact-phone.functions").catch(() => null);
          const getPhone = phoneModule?.getMyPhoneNumber;
          if (typeof getPhone === "function") {
            const contact = await getPhone().catch(() => null);
            // If the lookup itself fails, don't block a paying customer. Only
            // redirect when the server positively confirms no phone is stored.
            if (contact && !contact.phoneNumber) {
              const returnTo =
                typeof window !== "undefined"
                  ? `${window.location.pathname}${window.location.search}`
                  : "/premium";
              await navigate({ to: "/phone", search: { returnTo, trial: "1" } });
              return;
            }
          }
        }

        if (userId) {
          void dispatchAnalyticsEvent({
            userId,
            eventName: "subscription_started",
            entityId: targetPlan.id,
            metadata: {
              kind: targetPlan.kind,
              provider: targetPlan.provider ?? store?.provider ?? "revenuecat",
              promoCode: appliedPromo?.code ?? null,
            },
          });
        }

        if (targetPlan.provider === "whop" || store?.provider === "whop") {
          if (!userId) {
            await navigate({ to: "/auth", replace: false });
            return;
          }
          const planKind =
            targetPlan.whopPlanKind ?? (stage === "exit" ? "yearly_exit" : targetPlan.kind);
          isWhopSetupError = true;
          try {
            const session = await withTimeout(
              createWhopCheckoutSession(
                planKind,
                stage === "exit" ? null : (appliedPromo?.code ?? null),
              ),
              20_000,
              "Checkout setup is taking too long. Please try again.",
            );
            isWhopSetupError = false;
            setWhopCheckout(session);
            return;
          } catch (whopError) {
            // Whop can be configured for OAuth while its billing key is invalid
            // or unavailable. If RevenueCat Billing is configured, let the buyer
            // finish with card checkout instead of dead-ending the paywall.
            const fallback = await loadRevenueCatFallbackPlan(targetPlan).catch(() => null);
            if (!fallback) throw whopError;
            setStore(fallback.store);
            setSelected(fallback.plan.kind);
            setMessage(
              "Whop checkout is unavailable right now. Continuing with secure card checkout.",
            );
            isWhopSetupError = false;
            await fallback.plan.purchase();
            setPendingVerification(true);
            await confirm();
            return;
          }
        }

        await targetPlan.purchase();
        setPendingVerification(true);
      } else if (action === "restore") {
        if (!store) {
          setMessage("Connect to load store offerings before restoring purchases.");
          return;
        }
        await store.restore();
        const restored = await confirm();
        if (!restored) {
          setPendingVerification(false);
          setMessage(
            "No active subscription was found for this account. You can start a free trial below.",
          );
        }
        return;
      }
      await confirm();
    } catch (error) {
      if (purchaseWasCancelled(error)) {
        setMessage("Checkout cancelled. Choose a plan whenever you’re ready.");
      } else if (purchaseIsPending(error)) {
        setPendingVerification(true);
        setMessage(
          "Your payment is pending confirmation from the store. Once completed, tap Check subscription access below.",
        );
      } else {
        setMessage(
          isWhopSetupError && error instanceof Error && error.message
            ? error.message
            : "We couldn’t confirm your subscription. Please try again or restore purchases. If you were charged, check access before purchasing again.",
        );
        if (action === "purchase" && !isWhopSetupError) setPendingVerification(true);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const resumeTrialRequested = searchParams.get("trial") === "1";
  useEffect(() => {
    if (!resumeTrialRequested || resumeTrialRef.current || !store || busy || sessionLoading) return;
    const trialPlan = store.plans.find((p) => p.trialDays > 0);
    if (!trialPlan) return;
    resumeTrialRef.current = true;
    void perform("purchase", trialPlan);
    // perform is intentionally read once when the store is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeTrialRequested, store, busy, sessionLoading]);

  async function handleWhopCheckoutComplete(paymentId: string, receiptStatus?: string) {
    if (receiptStatus === "canceled") {
      setWhopCheckout(null);
      setMessage("Checkout cancelled. Choose a plan whenever you’re ready.");
      return;
    }
    if (receiptStatus === "failed") {
      setWhopCheckout(null);
      setMessage("Payment failed. Check your card details and try again.");
      return;
    }
    try {
      const access = await withTimeout(
        verifyWhopCheckoutCompletion(paymentId),
        20_000,
        "Subscription verification is taking too long. Please try again.",
      );
      setWhopCheckout(null);
      if (access.isPremium) {
        if (userId) {
          queryClient.setQueryData(["entitlement", userId], access);
          void dispatchAnalyticsEvent({
            userId,
            eventName: "subscription_converted",
            dedupeKey: `sub_converted_${access.tier ?? "premium"}`,
            metadata: {
              tier: access.tier ?? null,
              store: access.store ?? "whop",
              promoCode: appliedPromo?.code ?? null,
            },
          });
        }
        await queryClient.invalidateQueries({ queryKey: ["entitlement"] });
        if (userId) {
          await queryClient.invalidateQueries({ queryKey: ["user-flow-progress", userId] });
        }
        setShowSuccess(true);
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        await routeNext();
        return;
      }
      await confirm();
    } catch {
      setWhopCheckout(null);
      await confirm();
    }
  }

  async function dismissToFreeMode() {
    if (exitingFree || busy) return;
    setExitingFree(true);
    try {
      if (userId) {
        writeLocalFreeMode(userId, true);
        queryClient.setQueryData(
          ["user-flow-progress", userId],
          (
            prev: { onboardingCompleted?: boolean; tourCompleted?: boolean } | null | undefined,
          ) => ({
            onboardingCompleted: prev?.onboardingCompleted ?? true,
            tourCompleted: prev?.tourCompleted ?? false,
            freeModeEntered: true,
          }),
        );
        void enterFreeMode()
          .then(() => queryClient.invalidateQueries({ queryKey: ["user-flow-progress", userId] }))
          .catch(() => undefined);
      }
      await navigate({ to: "/", replace: true });
    } finally {
      setExitingFree(false);
    }
  }

  async function handleToggleReminder() {
    if (reminderBusy) return;
    const next = !reminderEnabled;
    setReminderBusy(true);
    setReminderWarning(null);
    setReminderStatus(null);

    const activeTrialDays = plan?.trialDays ?? 0;

    if (!next) {
      try {
        window.localStorage.setItem(TRIAL_REMINDER_STORAGE_KEY, "false");
      } catch {
        // Ignore storage error
      }
      if (userId) {
        try {
          await saveTrialReminderPreference({
            data: { enabled: false, planId: plan?.id ?? null, trialDays: 0, channel: "none" },
          });
        } catch {
          setReminderWarning("Could not update your reminder setting on the server.");
          setReminderBusy(false);
          return;
        }
      }
      setReminderEnabled(false);
      setReminderStatus("Trial reminder turned off.");
      setReminderBusy(false);
      return;
    }

    // Turning reminder ON: check real notification capability/permission before promising push delivery
    let channel: "push" | "in_app" = "in_app";
    if (typeof window !== "undefined" && "Notification" in window) {
      if (window.Notification.permission === "denied") {
        setReminderEnabled(false);
        setReminderWarning(
          "Notifications are blocked in your browser or device settings. Enable notifications first to receive a reminder before your trial ends.",
        );
        setReminderBusy(false);
        return;
      }
      if (window.Notification.permission === "default") {
        try {
          const permission = await window.Notification.requestPermission();
          if (permission !== "granted") {
            setReminderEnabled(false);
            setReminderWarning(
              "Notification permission was not granted, so we couldn’t schedule a push reminder.",
            );
            setReminderBusy(false);
            return;
          }
          channel = "push";
        } catch {
          // Non-browser environment without prompt support
        }
      } else if (window.Notification.permission === "granted") {
        channel = "push";
      }
    }

    // Best-effort browser push token registration if VAPID is configured
    if (channel === "push" && userId && import.meta.env.VITE_FIREBASE_VAPID_KEY) {
      try {
        const { requestBrowserPushToken } = await import("@/lib/push-client");
        const { registerMyPushToken } = await import("@/lib/notifications.functions");
        const token = await requestBrowserPushToken();
        await registerMyPushToken({ data: { token } });
      } catch {
        // Keep saving account reminder record if web push registration isn't available in current context
      }
    }

    if (userId) {
      try {
        await saveTrialReminderPreference({
          data: {
            enabled: true,
            planId: plan?.id ?? null,
            trialDays: activeTrialDays,
            channel,
          },
        });
      } catch {
        setReminderEnabled(false);
        setReminderWarning(
          "We couldn’t save your reminder preference right now. Please try again.",
        );
        setReminderBusy(false);
        return;
      }
    }

    try {
      window.localStorage.setItem(TRIAL_REMINDER_STORAGE_KEY, "true");
    } catch {
      // Ignore storage error
    }

    setReminderEnabled(true);
    setReminderStatus(
      activeTrialDays > 0
        ? `Reminder saved for ${formatReminderDate(activeTrialDays)} (before your ${activeTrialDays}-day trial ends).`
        : "Reminder preference saved for your account.",
    );
    setReminderBusy(false);
  }

  async function handleCancelWhopSubscription() {
    if (cancelling || !online || !userId) return;
    setCancelling(true);
    setMessage("");
    setStatusNotice("");
    try {
      const result = await cancelWhopSubscription();
      queryClient.setQueryData(["entitlement", userId], result.access);
      await queryClient.invalidateQueries({ queryKey: ["entitlement"] });
      setCancelConfirmOpen(false);
      setStatusNotice(
        result.periodEnd
          ? `Auto-renewal turned off. You keep MealMate Premium until ${formatSubscriptionDate(result.periodEnd)}.`
          : "Auto-renewal turned off for your Whop subscription.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not cancel your subscription right now. Please try again.",
      );
    } finally {
      setCancelling(false);
    }
  }

  async function handleRefreshStatus() {
    if (busy || !online) return;
    setBusy(true);
    setMessage("");
    setStatusNotice("");
    try {
      const access = assertServerObject<{ isPremium: boolean }>(
        await withTimeout(
          userId ? verifyMyPremium() : verifyCheckout(),
          15_000,
          "Subscription verification timed out. Please try again.",
        ),
        "Could not refresh subscription status right now.",
      );
      if (userId) {
        queryClient.setQueryData(["entitlement", userId], access);
      }
      await queryClient.invalidateQueries({ queryKey: ["entitlement"] });
      await retryEntitlement?.();
      setStatusNotice(
        access.isPremium
          ? "Subscription status verified with your billing provider."
          : "No active paid subscription was found on this account.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : "Could not refresh subscription status right now.",
      );
    } finally {
      setBusy(false);
    }
  }

  const getMonthlyEquivalent = (target: BillingPlan): string | null => {
    if (target.kind !== "yearly" || !target.priceAmount || target.priceAmount <= 0) return null;
    const monthly = target.priceAmount / 12;
    const prefix = target.price.match(/^[^\d\s-]+/)?.[0] ?? "R";
    return `${prefix} ${monthly.toFixed(0)}/mo`;
  };

  // Only show the 20% offer when the store returns a real discounted product.
  // Falling back to a computed price here would advertise a discount the
  // checkout cannot honour.
  const exitCheckoutPlan = store?.exitOfferPlan ?? null;
  const exitSavingsPct = useMemo(() => {
    if (
      !exitCheckoutPlan?.priceAmount ||
      !yearlyPlan?.priceAmount ||
      exitCheckoutPlan.priceAmount >= yearlyPlan.priceAmount
    ) {
      return null;
    }
    return Math.round((1 - exitCheckoutPlan.priceAmount / yearlyPlan.priceAmount) * 100);
  }, [exitCheckoutPlan, yearlyPlan]);
  const exitOfferAvailable = Boolean(exitCheckoutPlan && yearlyPlan && exitSavingsPct === 20);
  const exitSavingsAmount = useMemo(() => {
    if (!exitOfferAvailable || !exitCheckoutPlan?.priceAmount || !yearlyPlan?.priceAmount) {
      return "";
    }
    return formatMoneyAmount(
      yearlyPlan.priceAmount - exitCheckoutPlan.priceAmount,
      exitCheckoutPlan.currencyCode ?? yearlyPlan.currencyCode,
    );
  }, [exitOfferAvailable, exitCheckoutPlan, yearlyPlan]);
  const promoPricingSupported = (plan?.provider ?? store?.provider) === "whop";
  const effectivePlanPrice = useMemo(() => {
    if (!plan) return "";
    if (!appliedPromo || !promoPricingSupported) return plan.price;
    return formatDiscountedPriceDisplay(plan, appliedPromo.percentOff);
  }, [appliedPromo, plan, promoPricingSupported]);
  const exitRenewalPrice = exitCheckoutPlan?.renewalPrice ?? exitCheckoutPlan?.price ?? "";
  const storeCancelLabel =
    (plan?.provider ?? store?.provider) === "whop" ? "Whop" : "your store account";

  if (showManageView) {
    const activeTier = entitlement?.tier ?? tier ?? "active";
    const activeStore = entitlement?.store ?? store?.provider ?? null;
    const isWhopSub = (activeStore ?? "").toLowerCase() === "whop";
    const isPlaySub = (activeStore ?? "").toLowerCase() === "play_store";
    const isAppleSub =
      (activeStore ?? "").toLowerCase() === "app_store" ||
      (activeStore ?? "").toLowerCase() === "mac_app_store";
    const isManualGrant = Boolean(entitlement?.isManual);
    const autoRenew = entitlement?.autoRenew !== false;
    const renewalIso = entitlement?.trialActive
      ? (entitlement?.trialEnd ?? entitlement?.periodEnd)
      : entitlement?.periodEnd;
    const statusLabel = entitlement?.trialActive
      ? "Free Trial Active"
      : !autoRenew && entitlement?.periodEnd
        ? "Cancelled · Active until period end"
        : isManualGrant
          ? "Admin / Promotional Access"
          : "Active";

    return (
      <main className="premium-flow paywall paywall-redesign pb-28 sm:pb-20">
        {whopCheckout && (
          <WhopCheckoutSheet
            checkoutConfigId={whopCheckout.checkoutConfigId}
            returnUrl={whopCheckout.returnUrl}
            planTitle={whopCheckout.plan.title}
            priceLabel={`${whopCheckout.plan.price} / ${whopCheckout.plan.period}`}
            trialDays={whopCheckout.plan.trialDays}
            buyerEmail={user?.email}
            onClose={() => setWhopCheckout(null)}
            onComplete={handleWhopCheckoutComplete}
          />
        )}

        <div className="mx-auto w-full max-w-4xl px-4 pt-[max(14px,env(safe-area-inset-top))] sm:px-6 sm:pt-6">
          <header className="flex flex-wrap items-center justify-between gap-3 py-2">
            <Link
              to="/settings"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Settings
            </Link>
            <MealMateLogo
              imageClassName="size-8 rounded-xl border border-border bg-primary/5"
              showName
              className="text-foreground"
            />
            <button
              type="button"
              onClick={() => void handleRefreshStatus()}
              disabled={busy || !online}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              Refresh status
            </button>
          </header>

          {!online && (
            <div
              role="alert"
              className="mt-3 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              You’re offline. Connect to the internet to switch plans, restore purchases, or update
              your subscription.
            </div>
          )}

          {/* Current Subscription Overview */}
          <section
            aria-labelledby="manage-premium-heading"
            className="mt-4 rounded-3xl border border-primary/30 bg-card p-6 shadow-xl"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 py-1 text-xs font-semibold text-primary">
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  {statusLabel}
                </div>
                <h1
                  id="manage-premium-heading"
                  className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground"
                >
                  {tierLabel(activeTier)}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Manage your MealMate Premium membership, billing schedule, and plan tier.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void perform("restore")}
                disabled={busy || loading || !online || !store}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/80 disabled:opacity-40"
              >
                Restore Purchases
              </button>
            </div>

            <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-border bg-secondary p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Current Plan
                </dt>
                <dd className="mt-1 text-sm font-semibold text-foreground">
                  {tierLabel(activeTier)}
                </dd>
              </div>
              <div className="rounded-2xl border border-border bg-secondary p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {autoRenew ? "Next Renewal / End" : "Access Ends"}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                  {isManualGrant
                    ? "Ongoing access"
                    : renewalIso
                      ? formatSubscriptionDate(renewalIso)
                      : "Verified active"}
                </dd>
              </div>
              <div className="rounded-2xl border border-border bg-secondary p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Payment Method &amp; Store
                </dt>
                <dd className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <CreditCard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {storeLabel(activeStore)}
                </dd>
              </div>
              <div className="rounded-2xl border border-border bg-secondary p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Trial &amp; Payment Status
                </dt>
                <dd className="mt-1 text-sm font-semibold text-primary">
                  {entitlement?.trialActive || trialActive
                    ? plan?.trialDays
                      ? `${plan.trialDays}-day free trial active`
                      : "Free trial active"
                    : isManualGrant
                      ? "Complimentary access"
                      : autoRenew
                        ? "Paid · Auto-renew on"
                        : "Paid · Auto-renew off"}
                </dd>
              </div>
            </dl>

            {statusNotice && (
              <p
                role="status"
                className="mt-4 rounded-2xl border border-primary/30 bg-secondary px-4 py-3 text-sm text-primary"
              >
                {statusNotice}
              </p>
            )}
            {message && (
              <p
                role="alert"
                className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {message}
              </p>
            )}
          </section>

          {/* Upgrade / Downgrade / Plan Pricing in User Currency (ZAR default) */}
          <section aria-labelledby="switch-plan-heading" className="mt-7">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2
                  id="switch-plan-heading"
                  className="text-lg font-semibold tracking-tight text-foreground"
                >
                  Available plans ({currency})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Compare Monthly, Yearly, and Family plans or switch your subscription tier.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-20 animate-pulse rounded-2xl border border-border bg-card"
                  />
                ))}
              </div>
            ) : loadError || !store ? (
              <div className="rounded-2xl border border-border bg-card p-5 text-center">
                <p className="text-sm text-muted-foreground">
                  {loadError ?? "Couldn't load store pricing right now."}
                </p>
                <button
                  type="button"
                  disabled={!online}
                  onClick={() => setAttempt((n) => n + 1)}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry loading plans
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {plans.map((option) => {
                  const isCurrent = planMatchesTier(option.kind, activeTier);
                  const monthlyEq = getMonthlyEquivalent(option);
                  const isUpgrade =
                    (activeTier.toLowerCase().includes("month") &&
                      (option.kind === "yearly" || option.kind === "family")) ||
                    (activeTier.toLowerCase().includes("year") && option.kind === "family");

                  return (
                    <div
                      key={option.id}
                      className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 ${
                        isCurrent ? "border-primary bg-secondary" : "border-border bg-card"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-foreground">
                            {planDisplayName(option.kind, option.title)}
                          </span>
                          {isCurrent && (
                            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                              Current plan
                            </span>
                          )}
                          {option.kind === "yearly" && annualSavingsPct !== null && !isCurrent && (
                            <span className="text-xs font-semibold text-primary">
                              Save {annualSavingsPct}%
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {option.price} / {option.period}
                          {monthlyEq ? ` (${monthlyEq})` : ""} ·{" "}
                          {option.trialDays > 0
                            ? `${option.trialDays}-day free trial for eligible new subscribers`
                            : "Auto-renewing"}
                        </p>
                        {option.billingNote && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {option.billingNote}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {isCurrent ? (
                          <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-primary/30 bg-secondary px-3.5 text-xs font-semibold text-primary">
                            <Check className="h-3.5 w-3.5" />
                            Active
                          </span>
                        ) : isManualGrant ? (
                          <span className="text-xs text-muted-foreground">Managed by admin</span>
                        ) : (
                          <button
                            type="button"
                            disabled={!online || busy}
                            onClick={() => void perform("purchase", option)}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                          >
                            {isUpgrade ? "Upgrade" : "Switch plan"}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Cancel / Store Management Controls */}
          <section
            aria-labelledby="cancel-sub-heading"
            className="mt-7 rounded-3xl border border-border bg-card p-5 sm:p-6"
          >
            <h2 id="cancel-sub-heading" className="text-base font-semibold text-foreground">
              Manage or cancel subscription
            </h2>
            {isManualGrant ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                Your account has MealMate admin or promotional access, so there is no recurring
                store charge to cancel.
              </p>
            ) : isWhopSub ? (
              <div className="mt-2 space-y-3">
                <p className="text-sm text-muted-foreground">
                  {autoRenew
                    ? "Cancel anytime. Stopping auto-renewal keeps your Premium access until the end of your current billing period or trial."
                    : `Auto-renewal is already turned off. Your access remains active until ${formatSubscriptionDate(renewalIso)}.`}
                </p>
                {autoRenew &&
                  (!cancelConfirmOpen ? (
                    <button
                      type="button"
                      disabled={!online || cancelling}
                      onClick={() => setCancelConfirmOpen(true)}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-destructive/35 bg-destructive/10 px-4 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20 disabled:opacity-40"
                    >
                      Cancel subscription
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 p-3.5">
                      <span className="flex-1 text-xs text-destructive">
                        Stop future renewals for your Whop subscription? You keep access through{" "}
                        {formatSubscriptionDate(renewalIso)}.
                      </span>
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => setCancelConfirmOpen(false)}
                        className="inline-flex min-h-[38px] items-center rounded-xl border border-border px-3 text-xs font-medium text-foreground"
                      >
                        Keep plan
                      </button>
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => void handleCancelWhopSubscription()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-destructive px-3.5 text-xs font-semibold text-foreground hover:bg-destructive/90 disabled:opacity-50"
                      >
                        {cancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Confirm cancel
                      </button>
                    </div>
                  ))}
              </div>
            ) : isPlaySub ? (
              <div className="mt-2 space-y-3">
                <p className="text-sm text-muted-foreground">
                  Google Play manages billing and cancellations for this subscription. Opening
                  Google Play lets you cancel or change renewal settings directly.
                </p>
                <a
                  href="https://play.google.com/store/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-semibold text-foreground hover:bg-secondary/80"
                >
                  Open Google Play Subscriptions
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : isAppleSub ? (
              <div className="mt-2 space-y-3">
                <p className="text-sm text-muted-foreground">
                  Apple App Store manages billing and cancellations for this subscription.
                </p>
                <a
                  href="https://apps.apple.com/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-semibold text-foreground hover:bg-secondary/80"
                >
                  Open Apple Subscriptions
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2.5">
                <a
                  href="https://play.google.com/store/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-semibold text-foreground hover:bg-secondary/80"
                >
                  Google Play Subscriptions
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href="https://apps.apple.com/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-semibold text-foreground hover:bg-secondary/80"
                >
                  Apple Subscriptions
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <Link
                  to="/support"
                  className="inline-flex min-h-[42px] items-center rounded-xl border border-border px-4 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Billing support
                </Link>
              </div>
            )}
          </section>

          {/* Benefits Included */}
          <section aria-labelledby="manage-benefits-heading" className="mt-8">
            <h2
              id="manage-benefits-heading"
              className="font-display text-2xl font-semibold tracking-tight text-foreground"
            >
              Included with your subscription
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PREMIUM_BENEFITS.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <div
                    key={benefit.title}
                    className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4"
                  >
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--periwinkle-soft)] text-primary">
                      <Icon size={17} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground">{benefit.title}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {benefit.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    );
  }

  const hasTrial = Boolean(plan && plan.trialDays > 0);
  const zeroToday = formatZeroToday(plan?.currencyCode, plan?.price);
  const ctaLabel = pendingVerification
    ? "Check subscription access"
    : hasTrial
      ? "Start 7-day free trial"
      : "Subscribe";

  if (stage === "exit") {
    const exitHasTrial = Boolean(exitCheckoutPlan && exitCheckoutPlan.trialDays > 0);
    const exitZeroToday = formatZeroToday(exitCheckoutPlan?.currencyCode, exitCheckoutPlan?.price);
    const firstName = user?.displayName?.trim().split(/\s+/)[0] || "there";
    return (
      <main className="premium-flow paywall paywall-redesign paywall-exit">
        {showSuccess && <SuccessAnimation onComplete={() => void routeNext()} />}
        {whopCheckout && (
          <WhopCheckoutSheet
            checkoutConfigId={whopCheckout.checkoutConfigId}
            returnUrl={whopCheckout.returnUrl}
            planTitle={whopCheckout.plan.title}
            priceLabel={`${whopCheckout.plan.price} / ${whopCheckout.plan.period}`}
            trialDays={whopCheckout.plan.trialDays}
            buyerEmail={user?.email}
            appliedPromo={whopCheckout.appliedPromo}
            onClose={() => setWhopCheckout(null)}
            onComplete={handleWhopCheckoutComplete}
          />
        )}

        <div className="paywall-screen">
          <header className="paywall-topbar paywall-topbar-exit">
            <MealMateLogo
              imageClassName="size-9 rounded-xl border border-border bg-card"
              showName
              className="text-foreground"
            />
            {closeVisible && (
              <button
                type="button"
                aria-label="Continue with limited free mode"
                disabled={exitingFree || busy}
                onClick={() => void dismissToFreeMode()}
                className="paywall-close paywall-close-fade"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </header>

          <div className="paywall-scroll">
            <section aria-labelledby="exit-offer-heading" className="paywall-exit-hero">
              <div className="paywall-exit-photo">
                <CollagePhotoTile tile={COLLAGE_TILES[0]} />
              </div>
              <span className="paywall-exit-badge">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                20% OFF
              </span>
              <h1 id="exit-offer-heading" className="paywall-exit-headline">
                Wait! Make every meal count.
              </h1>
              <p className="paywall-exit-copy">
                Hi {firstName}, get more from your kitchen with the complete MealMate experience.
                Here&apos;s 20% OFF just for you on your first year of MealMate Premium.
              </p>
            </section>

            {exitOfferAvailable && exitCheckoutPlan && yearlyPlan ? (
              <section
                className="paywall-exit-card paywall-exit-slide"
                aria-label="Your discounted offer"
              >
                <div className="paywall-exit-price-row">
                  <div>
                    <p className="paywall-exit-plan-name">
                      {planDisplayName(exitCheckoutPlan.kind, exitCheckoutPlan.title)}
                    </p>
                    <p className="paywall-exit-plan-meta">
                      {exitHasTrial ? `${exitCheckoutPlan.trialDays}-day free trial · ` : ""}
                      {exitCheckoutPlan.period === "year"
                        ? "12 months"
                        : `1 ${exitCheckoutPlan.period}`}
                    </p>
                  </div>
                  <div className="paywall-exit-price">
                    <p className="paywall-exit-discounted">{exitCheckoutPlan.price}</p>
                    <p className="paywall-exit-original">{yearlyPlan.price}</p>
                  </div>
                </div>

                <div className="paywall-savings">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>
                    You save {exitSavingsAmount || `${exitSavingsPct}%`} ({exitSavingsPct}% off)
                  </span>
                </div>

                <p className="paywall-exit-renewal">
                  {exitHasTrial ? (
                    <>
                      Pay <strong>{exitZeroToday}</strong> today. Your {exitCheckoutPlan.trialDays}
                      -day trial ends{" "}
                      <strong>{formatTrialEndDate(exitCheckoutPlan.trialDays)}</strong>, then{" "}
                      <strong>{exitCheckoutPlan.price}</strong> for your first{" "}
                      {exitCheckoutPlan.period}
                      {exitCheckoutPlan.introductory && exitRenewalPrice !== exitCheckoutPlan.price
                        ? `, renewing at ${exitRenewalPrice} per ${exitCheckoutPlan.period}`
                        : ""}{" "}
                      unless cancelled.
                    </>
                  ) : (
                    <>
                      Billed <strong>{exitCheckoutPlan.price}</strong> for your first{" "}
                      {exitCheckoutPlan.period}
                      {exitCheckoutPlan.introductory && exitRenewalPrice !== exitCheckoutPlan.price
                        ? `, then renews at ${exitRenewalPrice} per ${exitCheckoutPlan.period}`
                        : ", renewing automatically"}{" "}
                      unless cancelled.
                    </>
                  )}
                </p>
              </section>
            ) : (
              <section className="paywall-exit-card paywall-exit-slide" aria-label="Standard plans">
                <p className="paywall-exit-copy">
                  Your personalised 20% offer isn&apos;t available right now. We won&apos;t show a
                  price that checkout can&apos;t honour.
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => showStage("primary")}
                    className="paywall-secondary-cta"
                  >
                    Review standard plans
                  </button>
                  <button
                    type="button"
                    disabled={exitingFree}
                    onClick={() => void dismissToFreeMode()}
                    className="paywall-text-cta"
                  >
                    Continue with Free
                  </button>
                </div>
              </section>
            )}

            <ul className="paywall-benefit-list">
              <li>
                <Check className="h-4 w-4" aria-hidden="true" /> Unlimited Mia and voice cooking
                guidance
              </li>
              <li>
                <Check className="h-4 w-4" aria-hidden="true" /> Automated weekly meal plans and
                aisle-sorted grocery lists
              </li>
              <li>
                <Check className="h-4 w-4" aria-hidden="true" /> Kitchen fridge scanning and full
                pantry tracking
              </li>
            </ul>

            {message && (
              <p role="status" className="paywall-message">
                {message}
              </p>
            )}

            <p className="paywall-fine-print">
              One genuine 20% discount on your first year. Subscription renews at{" "}
              {exitRenewalPrice || "the standard yearly rate"} unless cancelled at least 24 hours
              before renewal. Manage or cancel anytime in your store account.
            </p>
          </div>

          <div className="paywall-sticky-dock">
            <div className="paywall-dock-inner">
              {exitOfferAvailable && exitCheckoutPlan ? (
                <>
                  <button
                    type="button"
                    className="paywall-cta"
                    disabled={!online || busy}
                    onClick={() =>
                      void perform(pendingVerification ? "verify" : "purchase", exitCheckoutPlan)
                    }
                  >
                    {busy ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <>
                        <span>
                          {pendingVerification
                            ? "Check subscription access"
                            : exitHasTrial
                              ? "Claim 20% off Year 1 + Free Trial"
                              : "Claim 20% off Year 1"}
                        </span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="paywall-text-cta mt-2 w-full"
                    disabled={exitingFree || busy}
                    onClick={() => void dismissToFreeMode()}
                  >
                    {exitingFree ? "Opening Free MealMate…" : "Continue with Free MealMate"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="paywall-cta"
                  disabled={exitingFree}
                  onClick={() => void dismissToFreeMode()}
                >
                  {exitingFree ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      <span>Continue with Free MealMate</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (variant === "onboarding") {
    const onboardingProFeatures = [
      "Unlimited Mia AI recipe creation",
      "Weekly smart meal planner",
      "Kitchen photo & pantry scanning",
      "Smart shopping lists",
      "Unlimited recipe saves & collections",
      "Premium themes and ad-free cooking",
    ];
    const onboardingFreeFeatures = [
      "Browse selected recipes",
      "2 AI recipe generations a day",
      "3 Mia messages a day",
    ];

    return (
      <main className="onboarding-pro-paywall">
        {showSuccess && <SuccessAnimation onComplete={() => void routeNext()} />}
        {whopCheckout && (
          <WhopCheckoutSheet
            checkoutConfigId={whopCheckout.checkoutConfigId}
            returnUrl={whopCheckout.returnUrl}
            planTitle={whopCheckout.plan.title}
            priceLabel={`${whopCheckout.plan.price} / ${whopCheckout.plan.period}`}
            trialDays={whopCheckout.plan.trialDays}
            buyerEmail={user?.email}
            appliedPromo={whopCheckout.appliedPromo}
            onClose={() => setWhopCheckout(null)}
            onComplete={handleWhopCheckoutComplete}
          />
        )}

        <div className="opp-screen">
          <header className="opp-header">
            <MealMateLogo
              imageClassName="size-8 rounded-xl border border-white/15 bg-white/10"
              showName
              className="text-white"
            />
            <button
              type="button"
              aria-label="Continue with MealMate Free"
              disabled={exitingFree || busy}
              onClick={() => void dismissToFreeMode()}
              className="opp-close"
            >
              {exitingFree ? <Loader2 size={18} className="animate-spin" /> : <X size={19} />}
            </button>
          </header>

          <div className="opp-scroll">
            <p className="opp-step">Step 4 of 4 · Last step</p>
            <span className="opp-badge">
              <Sparkles size={13} /> MealMate Pro
            </span>
            <h1>Make every meal count.</h1>
            <p className="opp-lead">
              Get more out of your kitchen with MealMate Pro. Keep Mia by your side, plan the week
              in minutes and waste less food.
            </p>

            <div className="opp-compare">
              <section className="opp-plan-card opp-plan-pro">
                <div className="opp-plan-heading">
                  <h2>Pro</h2>
                  <span>Everything you need</span>
                </div>
                <ul>
                  {onboardingProFeatures.map((feature) => (
                    <li key={feature}>
                      <Check size={14} strokeWidth={3} /> {feature}
                    </li>
                  ))}
                </ul>
              </section>
              <section className="opp-plan-card opp-plan-free">
                <div className="opp-plan-heading">
                  <h2>Free</h2>
                  <span>Keep exploring</span>
                </div>
                <ul>
                  {onboardingFreeFeatures.map((feature) => (
                    <li key={feature}>
                      <Check size={14} strokeWidth={3} /> {feature}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className="opp-plans" aria-labelledby="opp-plans-heading">
              <div className="opp-plans-heading">
                <h2 id="opp-plans-heading">Choose your plan</h2>
                {annualSavingsPct !== null && annualSavingsPct > 0 ? (
                  <span>Save {annualSavingsPct}% yearly</span>
                ) : null}
              </div>

              {!online ? (
                <div role="alert" className="opp-alert">
                  You&apos;re offline. Connect to load live pricing and start a subscription.
                </div>
              ) : null}

              {loading ? (
                <div
                  className="opp-plan-skeletons"
                  aria-busy="true"
                  aria-label="Loading subscription plans"
                >
                  <span />
                  <span />
                </div>
              ) : loadError || !store || primaryPlans.length === 0 ? (
                <div role="alert" className="opp-alert opp-alert-error">
                  <Crown size={20} />
                  <div>
                    <strong>Plans are temporarily unavailable</strong>
                    <p>{loadError ?? "Please try again in a moment."}</p>
                    <button
                      type="button"
                      disabled={!online}
                      onClick={() => setAttempt((n) => n + 1)}
                    >
                      <RefreshCw size={14} /> Retry
                    </button>
                  </div>
                </div>
              ) : (
                <fieldset className="opp-plan-list" disabled={busy}>
                  <legend className="sr-only">Choose a MealMate Pro plan</legend>
                  {primaryPlans.map((option) => {
                    const isSelected = plan?.kind === option.kind;
                    const monthlyEq = getMonthlyEquivalent(option);
                    return (
                      <label
                        key={option.id}
                        className={`opp-plan-option ${isSelected ? "is-selected" : ""}`}
                        onClick={() => setSelected(option.kind)}
                      >
                        <input
                          type="radio"
                          name="onboarding-subscription"
                          value={option.kind}
                          checked={isSelected}
                          onChange={() => setSelected(option.kind)}
                        />
                        <span className={`opp-radio ${isSelected ? "is-selected" : ""}`}>
                          {isSelected ? <Check size={12} strokeWidth={3} /> : null}
                        </span>
                        <span className="opp-plan-copy">
                          <strong>
                            {primaryPlanName(option.kind)}
                            {option.kind === "yearly" && annualSavingsPct ? (
                              <em>Save {annualSavingsPct}%</em>
                            ) : null}
                          </strong>
                          <small>
                            {option.kind === "yearly" && monthlyEq
                              ? `${monthlyEq} · billed yearly`
                              : `Billed every ${option.period}`}
                          </small>
                          {option.trialDays > 0 ? (
                            <small className="opp-trial">{option.trialDays}-day free trial</small>
                          ) : null}
                        </span>
                        <span className="opp-plan-price">
                          {option.price}
                          <small>/{option.period}</small>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
            </section>

            {plan ? (
              <div className="opp-summary">
                <div>
                  <span>{plan.title ?? planDisplayName(plan.kind)}</span>
                  <strong>
                    {plan.trialDays > 0
                      ? `${plan.trialDays}-day free trial, then ${plan.price}/${plan.period}`
                      : `${plan.price} / ${plan.period}`}
                  </strong>
                  {plan.billingNote ? <small>{plan.billingNote}</small> : null}
                </div>
                <ShieldCheck size={19} aria-hidden="true" />
              </div>
            ) : null}

            {message ? (
              <p className="opp-message" role="alert">
                {message}
              </p>
            ) : null}

            <button
              type="button"
              className="opp-cta"
              disabled={!online || busy || !plan}
              onClick={() => void perform(pendingVerification ? "verify" : "purchase")}
            >
              {busy ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <>
                  <span>
                    {pendingVerification
                      ? "Check subscription access"
                      : plan?.trialDays
                        ? `Start your ${plan.trialDays}-day free trial`
                        : "Continue with MealMate Pro"}
                  </span>
                  <ArrowRight size={17} />
                </>
              )}
            </button>

            <button
              type="button"
              className="opp-restore"
              disabled={!online || busy || !store}
              onClick={() => void perform("restore")}
            >
              Restore purchases
            </button>

            <p className="opp-legal">
              Cancel anytime. By continuing you agree to our <Link to="/legal/terms">Terms</Link>{" "}
              and <Link to="/legal/privacy">Privacy Policy</Link>.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="premium-flow paywall paywall-redesign paywall-primary">
      {showSuccess && <SuccessAnimation onComplete={() => void routeNext()} />}
      {whopCheckout && (
        <WhopCheckoutSheet
          checkoutConfigId={whopCheckout.checkoutConfigId}
          returnUrl={whopCheckout.returnUrl}
          planTitle={whopCheckout.plan.title}
          priceLabel={`${whopCheckout.plan.price} / ${whopCheckout.plan.period}`}
          trialDays={whopCheckout.plan.trialDays}
          buyerEmail={user?.email}
          appliedPromo={whopCheckout.appliedPromo}
          onClose={() => setWhopCheckout(null)}
          onComplete={handleWhopCheckoutComplete}
        />
      )}

      <div className="paywall-screen">
        <header className="paywall-topbar paywall-topbar-primary">
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={() => showStage("exit")}
            className="paywall-close paywall-close-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="paywall-topbar-spacer" aria-hidden="true" />
        </header>

        <div className="paywall-scroll paywall-scroll-primary">
          <section className="paywall-hero paywall-hero-primary">
            <h1 className="paywall-headline paywall-headline-primary">
              Simple plans.
              <br />
              Serious cooking.
            </h1>
            <p className="paywall-subtitle">
              Pick the plan that fits your kitchen. 7-day free trial. Cancel anytime.
            </p>
          </section>

          <section className="paywall-benefits-primary" aria-label="Premium benefits">
            {PAYWALL_BENEFITS.map((benefit) => {
              const Icon = benefit.icon;
              return (
                <div key={benefit.title} className="paywall-benefit-row">
                  <span className="paywall-benefit-icon">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3>{benefit.title}</h3>
                    <p>{benefit.description}</p>
                  </div>
                </div>
              );
            })}
          </section>

          <section
            aria-labelledby="paywall-plans-heading"
            className="paywall-section paywall-plans-primary"
          >
            <div className="paywall-section-heading">
              <h2 id="paywall-plans-heading">Choose your plan</h2>
              {plans.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAllPlansOpen(true)}
                  className="paywall-inline-link"
                >
                  Compare plans
                </button>
              )}
            </div>

            {!online && (
              <div role="alert" className="paywall-alert">
                You’re offline. Connect to load live pricing and start a subscription.
              </div>
            )}

            {loading ? (
              <div className="space-y-3" aria-busy="true" aria-label="Loading subscription plans">
                {[0, 1].map((idx) => (
                  <div key={idx} className="paywall-plan-skeleton" />
                ))}
              </div>
            ) : loadError || !store || plans.length === 0 ? (
              <div role="alert" className="paywall-plan-error">
                <Crown className="mx-auto h-7 w-7 text-primary" aria-hidden="true" />
                <h3>Subscription plans unavailable</h3>
                <p>
                  {loadError ??
                    (plans.length === 0
                      ? "No subscription plans are available right now. Please try again in a moment."
                      : "We couldn't retrieve live subscription offerings right now. Please try again.")}
                </p>
                <button
                  type="button"
                  disabled={!online}
                  onClick={() => setAttempt((n) => n + 1)}
                  className="paywall-secondary-cta mt-4"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> Retry loading plans
                </button>
                <button
                  type="button"
                  disabled={exitingFree}
                  onClick={() => void dismissToFreeMode()}
                  className="paywall-text-cta mt-3 inline-flex min-h-11 items-center justify-center"
                >
                  Continue with MealMate Free
                </button>
              </div>
            ) : (
              <fieldset className="paywall-plan-list" disabled={busy}>
                <legend className="sr-only">Choose a MealMate Premium subscription plan</legend>
                {primaryPlans.map((option) => {
                  const isSelected = plan?.kind === option.kind;
                  const monthlyEq = getMonthlyEquivalent(option);
                  const showYearlyBadge = option.kind === "yearly" && annualSavingsPct !== null;
                  const planMeta =
                    option.kind === "yearly" && monthlyEq
                      ? `Just ${monthlyEq.replace("/mo", " per month")}`
                      : `Billed every ${option.period}`;
                  return (
                    <label
                      key={option.id}
                      className={`paywall-plan-card ${isSelected ? "selected" : ""}`}
                      onClick={() => setSelected(option.kind)}
                    >
                      <input
                        type="radio"
                        name="subscription"
                        value={option.kind}
                        checked={isSelected}
                        onChange={() => setSelected(option.kind)}
                      />
                      <span className={`paywall-plan-radio ${isSelected ? "selected" : ""}`}>
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="paywall-plan-name">{primaryPlanName(option.kind)}</span>
                          {showYearlyBadge && (
                            <span className="paywall-plan-badge">Save {annualSavingsPct}%</span>
                          )}
                        </div>
                        <p className="paywall-plan-meta">{planMeta}</p>
                        {option.billingNote && (
                          <p className="paywall-plan-note">{option.billingNote}</p>
                        )}
                      </div>
                      <div className="paywall-plan-price">
                        <div>
                          {appliedPromo && (option.provider ?? store?.provider) === "whop" ? (
                            <>
                              {formatDiscountedPriceDisplay(option, appliedPromo.percentOff)}
                              <span className="paywall-plan-original">{option.price}</span>
                            </>
                          ) : (
                            option.price
                          )}
                          <span className="paywall-plan-period"> / {option.period}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </fieldset>
            )}

            {exitOfferAvailable && exitCheckoutPlan && (
              <button
                type="button"
                onClick={() => showStage("exit")}
                className="paywall-intro-offer"
              >
                <span>First-year offer · {exitSavingsPct}% off</span>
                <span>{exitCheckoutPlan.price} · View offer →</span>
              </button>
            )}

            {plan && (
              <div className="paywall-billing">
                <h3>{plan.trialDays > 0 ? "How your free trial works" : "Billing summary"}</h3>
                {plan.trialDays > 0 ? (
                  <>
                    <div className="paywall-timeline">
                      <div className="paywall-timeline-step">
                        <span className="paywall-timeline-date">Today</span>
                        <p>
                          Start your {plan.trialDays}-day free trial. Pay{" "}
                          <strong>{zeroToday}</strong> today. No charge during the trial.
                        </p>
                      </div>
                      <div className="paywall-timeline-step">
                        <span className="paywall-timeline-date">
                          {formatTrialEndDate(plan.trialDays)}
                        </span>
                        <p>
                          Billing starts at <strong>{effectivePlanPrice}</strong> per {plan.period}{" "}
                          {plan.introductory && plan.renewalPrice
                            ? `, then renews at ${plan.renewalPrice} per ${plan.period} `
                            : ""}
                          unless you cancel before.
                        </p>
                      </div>
                    </div>
                    <p className="paywall-renewal">
                      Subscription renews automatically. Cancel anytime in {storeCancelLabel}.
                    </p>
                  </>
                ) : (
                  <p className="paywall-billing-copy">
                    <strong>{effectivePlanPrice}</strong> due today, then renews automatically at{" "}
                    <strong>{effectivePlanPrice}</strong> per {plan.period} unless cancelled.
                  </p>
                )}
              </div>
            )}

            <div className="paywall-promo">
              <button
                type="button"
                onClick={() => {
                  setPromoOpen((prev) => !prev);
                  setPromoFeedback(null);
                }}
                className="paywall-inline-link"
              >
                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{promoOpen ? "Hide promo code" : "Have a promo code?"}</span>
              </button>

              {appliedPromo && (
                <div className="paywall-promo-applied">
                  <span>
                    {appliedPromo.code} · {appliedPromo.percentOff}% off applied
                  </span>
                  <button
                    type="button"
                    aria-label="Remove promo code"
                    onClick={() => {
                      setAppliedPromo(null);
                      setPromoFeedback(null);
                      setPromoCodeInput("");
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {promoOpen && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void applyPromoCodeValue(promoCodeInput);
                  }}
                  className="paywall-promo-form"
                >
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter promo code"
                    aria-label="Promo code"
                    maxLength={40}
                    disabled={promoBusy || !online}
                  />
                  <button
                    type="submit"
                    disabled={promoBusy || !online || promoCodeInput.trim().length < 2}
                    className="paywall-promo-submit"
                  >
                    {promoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply code"}
                  </button>
                </form>
              )}

              {promoFeedback && (
                <p
                  role={promoFeedback.kind === "error" ? "alert" : "status"}
                  className={`paywall-promo-feedback ${promoFeedback.kind}`}
                >
                  {promoFeedback.text}{" "}
                  {promoFeedback.kind === "error" && !userId && (
                    <Link to="/auth" className="underline underline-offset-2">
                      Sign in
                    </Link>
                  )}
                </p>
              )}
            </div>

            {message && (
              <p role="status" className="paywall-message">
                {message}
              </p>
            )}

            <details className="paywall-more-options">
              <summary>More options</summary>
              {plan && plan.trialDays > 0 && (
                <div className="paywall-reminder">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Bell className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <div>
                      <label htmlFor="trial-reminder-toggle" className="paywall-reminder-label">
                        Remind me before my trial ends.
                      </label>
                      <p className="paywall-plan-note">
                        We&apos;ll send a reminder before renewal when notifications are enabled.
                      </p>
                    </div>
                  </div>
                  <button
                    id="trial-reminder-toggle"
                    type="button"
                    role="switch"
                    aria-checked={reminderEnabled}
                    aria-label="Remind me before my trial ends."
                    disabled={reminderBusy}
                    onClick={() => void handleToggleReminder()}
                    className={`paywall-switch ${reminderEnabled ? "on" : ""}`}
                  >
                    <span />
                  </button>
                </div>
              )}
              {reminderStatus && <p className="paywall-reminder-ok">{reminderStatus}</p>}
              {reminderWarning && (
                <p role="alert" className="paywall-reminder-warn">
                  {reminderWarning}
                </p>
              )}
              {exitOfferAvailable && (
                <button
                  type="button"
                  onClick={() => showStage("exit")}
                  className="paywall-more-link"
                >
                  View limited 20% offer
                </button>
              )}
              {userId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void import("@/hooks/use-session")
                      .then((m) => m.signOutUnified())
                      .catch(() => undefined)
                      .finally(() => {
                        queryClient.clear();
                        void navigate({ to: "/auth", replace: true });
                      });
                  }}
                  className="paywall-more-link"
                >
                  Switch account
                </button>
              ) : (
                <Link to="/auth" search={{ mode: "signin" }} className="paywall-more-link">
                  Sign in
                </Link>
              )}
            </details>
          </section>
        </div>

        <div className="paywall-sticky-dock paywall-sticky-dock-primary">
          <div className="paywall-dock-inner">
            <button
              type="button"
              className="paywall-cta"
              disabled={
                !online ||
                busy ||
                (!pendingVerification && (loading || !plan || Boolean(loadError)))
              }
              onClick={() => void perform(pendingVerification ? "verify" : "purchase")}
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <span>{ctaLabel}</span>}
            </button>
            <p className="paywall-reassurance">
              Cancel anytime. Terms and subscription details apply.
            </p>
            <div className="paywall-dock-links">
              <button
                type="button"
                onClick={() => void perform("restore")}
                disabled={busy || loading || !online || !store}
              >
                Restore Purchases
              </button>
              <Link to="/legal/terms">Terms</Link>
              <Link to="/legal/privacy">Privacy</Link>
            </div>
            {plan && (
              <p className="paywall-dock-terms">
                {hasTrial
                  ? `${plan.trialDays}-day free trial, then ${effectivePlanPrice}/${plan.period}. Auto-renews unless cancelled.`
                  : `Billed ${effectivePlanPrice} per ${plan.period}. Auto-renews unless cancelled.`}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* View All Plans Comparison Modal */}
      {allPlansOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-plans-title"
          onClick={() => setAllPlansOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl border border-border bg-card p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-card-foreground shadow-2xl sm:rounded-3xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 id="all-plans-title" className="text-lg font-semibold text-foreground">
                  All MealMate Premium plans
                </h2>
                <p className="text-xs text-muted-foreground">
                  Live pricing from {store?.provider === "whop" ? "Whop" : "RevenueCat"} offering (
                  {store?.offeringId ?? "default"})
                </p>
              </div>
              <button
                type="button"
                aria-label="Close all plans"
                onClick={() => setAllPlansOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-secondary text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {plans.map((option) => {
                const isSelected = plan?.kind === option.kind;
                const monthlyEq = getMonthlyEquivalent(option);
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      setSelected(option.kind);
                      setAllPlansOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-colors ${
                      isSelected
                        ? "border-primary bg-secondary"
                        : "border-border bg-background hover:border-primary/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {planDisplayName(option.kind, option.title)}
                        </span>
                        {isSelected && (
                          <span className="text-xs font-semibold text-primary">· Selected</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {option.trialDays > 0
                          ? `${option.trialDays}-day free trial · Then ${option.price}/${option.period}`
                          : `Billed every ${option.period} · No trial`}
                      </p>
                      {option.productId && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground/70">
                          Product ID: {option.productId}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-base font-bold text-foreground tabular-nums">
                        {option.price}
                      </div>
                      <div className="text-[11px] text-muted-foreground">per {option.period}</div>
                      {monthlyEq && (
                        <div className="text-[11px] font-medium text-primary tabular-nums">
                          {monthlyEq}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
