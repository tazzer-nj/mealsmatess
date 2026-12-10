import { randomBytes, createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdminFirestore } from "@/server/firebase-admin";

/** Primary entitlement identifier in the app and new RC config. */
export const ENTITLEMENT = "premium";
/** Legacy identifier still attached on older MealMate RC products. */
export const ENTITLEMENT_ALIASES = ["premium", "MealMate Pro"] as const;
export const OFFERING = "default";

export type PremiumAccess = {
  isPremium: boolean;
  tier: string;
  status: string;
  trialActive: boolean;
  periodEnd: string | null;
  trialEnd: string | null;
  store: string | null;
  autoRenew: boolean;
  isManual: boolean;
  verifiedUntil: number;
};
const denied = (): PremiumAccess => ({
  isPremium: false,
  tier: "free",
  status: "expired",
  trialActive: false,
  periodEnd: null,
  trialEnd: null,
  store: null,
  autoRenew: false,
  isManual: false,
  verifiedUntil: 0,
});

const SESSION_DAYS = 90;
const LEASE_MS = 5 * 60_000;
type Subscriber = {
  entitlements?: Record<
    string,
    {
      expires_date?: string | null;
      purchase_date?: string;
      product_identifier?: string;
      grace_period_expires_date?: string | null;
    }
  >;
  subscriptions?: Record<
    string,
    {
      period_type?: string;
      store?: string;
      is_sandbox?: boolean;
      expires_date?: string | null;
      refunded_at?: string | null;
      unsubscribe_detected_at?: string | null;
      grace_period_expires_date?: string | null;
    }
  >;
  non_subscriptions?: Record<
    string,
    { is_sandbox?: boolean; store?: string; purchase_date?: string; refunded_at?: string | null }[]
  >;
};

function pickEntitlement(subscriber: Subscriber) {
  const map = subscriber.entitlements ?? {};
  for (const key of ENTITLEMENT_ALIASES) {
    if (map[key]?.product_identifier) return map[key]!;
  }
  return undefined;
}

/** Only the server's authenticated RevenueCat response is accepted as purchase evidence. */
export function parseRevenueCatAccess(
  subscriber: Subscriber,
  now = Date.now(),
  allowSandbox = false,
): PremiumAccess {
  const entitlement = pickEntitlement(subscriber);
  if (
    !entitlement?.product_identifier ||
    typeof entitlement.purchase_date !== "string" ||
    Date.parse(entitlement.purchase_date) > now ||
    !Number.isFinite(Date.parse(entitlement.purchase_date))
  )
    return denied();
  const product = entitlement.product_identifier;
  const subscription = subscriber.subscriptions?.[product];
  const supportedStores = new Set([
    "play_store",
    "app_store",
    "mac_app_store",
    "stripe",
    "rc_billing",
    "paddle",
    "promotional",
    ...(allowSandbox ? ["test_store"] : []),
  ]);
  if (!subscription && entitlement.expires_date === null) {
    const purchase = subscriber.non_subscriptions?.[product]?.find((transaction) => {
      const purchasedAt = Date.parse(transaction.purchase_date ?? "");
      return (
        typeof transaction.store === "string" &&
        supportedStores.has(transaction.store.toLowerCase()) &&
        typeof transaction.is_sandbox === "boolean" &&
        (allowSandbox || !transaction.is_sandbox) &&
        transaction.refunded_at == null &&
        Number.isFinite(purchasedAt) &&
        purchasedAt <= now
      );
    });
    if (!purchase) return denied();
    return {
      isPremium: true,
      tier: product,
      status: "active",
      trialActive: false,
      periodEnd: null,
      trialEnd: null,
      store: purchase.store ?? null,
      autoRenew: false,
      isManual: false,
      verifiedUntil: now + LEASE_MS,
    };
  }
  if (
    !subscription ||
    typeof subscription.store !== "string" ||
    !supportedStores.has(subscription.store.toLowerCase()) ||
    typeof subscription.is_sandbox !== "boolean" ||
    (!allowSandbox && subscription.is_sandbox) ||
    subscription.refunded_at != null
  )
    return denied();

  const expiry = (value: string | null | undefined) =>
    value === null ? Infinity : typeof value === "string" ? Date.parse(value) : NaN;
  const entitlementEnd = expiry(entitlement.expires_date);
  const subscriptionEnd = expiry(subscription.expires_date);
  if (Number.isNaN(entitlementEnd) || Number.isNaN(subscriptionEnd)) return denied();
  const regularEnd = Math.min(entitlementEnd, subscriptionEnd);
  const entitlementGrace = Date.parse(entitlement.grace_period_expires_date ?? "");
  const subscriptionGrace = Date.parse(subscription.grace_period_expires_date ?? "");
  const grace =
    Number.isFinite(entitlementGrace) && Number.isFinite(subscriptionGrace)
      ? Math.min(entitlementGrace, subscriptionGrace)
      : 0;
  const effectiveEnd = Math.max(regularEnd, grace);
  if (!(effectiveEnd > now)) return denied();
  const trial = subscription?.period_type?.toLowerCase() === "trial";
  return {
    isPremium: true,
    tier: product,
    status: trial ? "trialing" : "active",
    trialActive: trial,
    periodEnd: Number.isFinite(effectiveEnd) ? new Date(effectiveEnd).toISOString() : null,
    trialEnd: trial && Number.isFinite(effectiveEnd) ? new Date(effectiveEnd).toISOString() : null,
    store: subscription?.store ?? null,
    autoRenew: !subscription?.unsubscribe_detected_at,
    isManual: false,
    verifiedUntil: Math.min(now + LEASE_MS, effectiveEnd),
  };
}

const inFlightRcLookups = new Map<string, Promise<PremiumAccess>>();

function resolveRevenueCatApiConfig() {
  const key = (process.env["REVENUECAT_SECRET_API_KEY"] ?? "").trim();
  const production =
    process.env["VERCEL_ENV"] === "production" ||
    (process.env["NODE_ENV"] === "production" &&
      !["preview", "development"].includes(process.env["VERCEL_ENV"] ?? ""));
  const base =
    (!production && process.env["REVENUECAT_API_BASE_URL"]) || "https://api.revenuecat.com/v1";
  const allowSandbox = !production && process.env["REVENUECAT_ALLOW_SANDBOX"] === "true";
  return { key, base, allowSandbox };
}

export async function verifyRevenueCatCustomer(customerId: string): Promise<PremiumAccess> {
  const { key, base, allowSandbox } = resolveRevenueCatApiConfig();
  if (!key)
    throw new Error("Subscription verification is temporarily unavailable. Please try again.");
  const cacheKey = `${base}:${allowSandbox ? "1" : "0"}:${customerId}`;
  const existing = inFlightRcLookups.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    const response = await fetch(`${base}/subscribers/${encodeURIComponent(customerId)}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 404) return denied();
    if (!response.ok)
      throw new Error("Subscription verification is temporarily unavailable. Please try again.");
    const data = (await response.json()) as { subscriber?: Subscriber };
    if (!data.subscriber) throw new Error("The subscription service returned an invalid response.");
    return parseRevenueCatAccess(data.subscriber, Date.now(), allowSandbox);
  })().finally(() => {
    if (inFlightRcLookups.get(cacheKey) === task) inFlightRcLookups.delete(cacheKey);
  });

  inFlightRcLookups.set(cacheKey, task);
  return task;
}

async function resolveRevenueCatCustomerIdForUser(userId: string): Promise<string> {
  try {
    const db = getFirebaseAdminFirestore();
    const link = await db.collection("billing_links").doc(userId).get();
    const linked = link.data()?.["customerId"];
    if (typeof linked === "string" && linked.trim()) return linked.trim();
  } catch {
    // Fall back to the MealMate userId when billing_links lookup is unavailable
  }
  return userId;
}

export async function syncPromotionalEntitlementToRevenueCat(params: {
  userId: string;
  periodEnd?: string | null;
  lifetime?: boolean;
}): Promise<{ synced: boolean }> {
  const { key, base } = resolveRevenueCatApiConfig();
  if (!key || !params.userId) return { synced: false };

  const endMs = params.periodEnd ? Date.parse(params.periodEnd) : NaN;
  if (!params.lifetime && params.periodEnd && (!Number.isFinite(endMs) || endMs <= Date.now())) {
    await revokePromotionalEntitlementInRevenueCat(params.userId);
    return { synced: false };
  }

  try {
    const customerId = await resolveRevenueCatCustomerIdForUser(params.userId);
    const body =
      params.lifetime || !params.periodEnd
        ? { duration: "lifetime" }
        : { end_time_ms: Math.round(endMs) };
    const response = await fetch(
      `${base}/subscribers/${encodeURIComponent(customerId)}/entitlements/${encodeURIComponent(ENTITLEMENT)}/promotional`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok) {
      console.warn(
        `[RevenueCat Sync] Failed to grant promotional entitlement (${response.status}) for user ${params.userId}`,
      );
      return { synced: false };
    }
    return { synced: true };
  } catch (err) {
    console.warn("[RevenueCat Sync] Error syncing promotional entitlement:", err);
    return { synced: false };
  }
}

export async function revokePromotionalEntitlementInRevenueCat(
  userId: string,
): Promise<{ synced: boolean }> {
  const { key, base } = resolveRevenueCatApiConfig();
  if (!key || !userId) return { synced: false };
  try {
    const customerId = await resolveRevenueCatCustomerIdForUser(userId);
    const response = await fetch(
      `${base}/subscribers/${encodeURIComponent(customerId)}/entitlements/${encodeURIComponent(ENTITLEMENT)}/revoke_promotionals`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok && response.status !== 404) {
      console.warn(
        `[RevenueCat Sync] Failed to revoke promotional entitlement (${response.status}) for user ${userId}`,
      );
      return { synced: false };
    }
    return { synced: true };
  } catch (err) {
    console.warn("[RevenueCat Sync] Error revoking promotional entitlement:", err);
    return { synced: false };
  }
}

function resolveAllowedOrigins(request: Request): Set<string> {
  const url = new URL(request.url);
  const allowed = new Set<string>([url.origin]);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  for (const host of [forwardedHost, hostHeader]) {
    if (!host || /[\s/\\]/.test(host)) continue;
    const isLocalHost = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host);
    const proto =
      forwardedProto || (isLocalHost ? "http" : url.protocol.replace(":", "") || "https");
    if (proto === "http" || proto === "https") {
      allowed.add(`${proto}://${host}`);
    }
    // Behind TLS proxies, internal request URL may be http while external origin is https.
    if (!isLocalHost) {
      allowed.add(`https://${host}`);
    }
  }
  return allowed;
}

export function assertBillingOrigin(request: Request) {
  const site = (request.headers.get("sec-fetch-site") ?? "").toLowerCase();
  const origin = request.headers.get("origin");
  const allowedOrigins = resolveAllowedOrigins(request);

  if (site === "cross-site") {
    throw new Response("Forbidden", { status: 403 });
  }
  if (site === "same-origin") return;
  if (!origin && !site) {
    throw new Response("Forbidden", { status: 403 });
  }
  if (origin && !allowedOrigins.has(origin)) {
    throw new Response("Forbidden", { status: 403 });
  }
  if (site === "same-site" && (!origin || !allowedOrigins.has(origin))) {
    throw new Response("Forbidden", { status: 403 });
  }
}

const sessionId = (token: string) => createHash("sha256").update(token).digest("hex");
function sessionRef(token: string) {
  return getFirebaseAdminFirestore().collection("billing_sessions").doc(sessionId(token));
}
export async function readPurchaseSession(token?: string) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const snapshot = await sessionRef(token).get();
  const data = snapshot.data();
  if (!data || !Number.isFinite(Number(data.expiresAt)) || Number(data.expiresAt) <= Date.now())
    return null;
  return { customerId: String(data.customerId), owner: data.owner ? String(data.owner) : null };
}
export async function purchaseIdentity(token?: string, userId?: string) {
  const db = getFirebaseAdminFirestore();
  if (userId) {
    const link = await db.collection("billing_links").doc(userId).get();
    return { customerId: String(link.data()?.customerId ?? userId), token: null };
  }
  const current = await readPurchaseSession(token);
  if (current && !current.owner) return { customerId: current.customerId, token: null };
  const next = randomBytes(32).toString("hex");
  const customerId = `mm_${randomBytes(24).toString("hex")}`;
  await sessionRef(next).set({ customerId, expiresAt: Date.now() + SESSION_DAYS * 86400_000 });
  return { customerId, token: next };
}

export async function verifyPurchaseSession(token?: string) {
  const session = await readPurchaseSession(token);
  if (!session || session.owner) return denied();
  return verifyRevenueCatCustomer(session.customerId);
}

export function adminPremiumAccess(now = Date.now()): PremiumAccess {
  return {
    isPremium: true,
    tier: "admin",
    status: "active",
    trialActive: false,
    periodEnd: null,
    trialEnd: null,
    store: "admin",
    autoRenew: false,
    isManual: true,
    verifiedUntil: now + LEASE_MS,
  };
}

async function safeIsAdminAccount(
  userId: string,
  claims?: { email?: string | null; admin?: unknown; isAdmin?: unknown; role?: unknown },
): Promise<boolean> {
  try {
    const mod = await import("@/server/firebase-admin");
    if (typeof mod.isAdminAccount === "function") {
      return await mod.isAdminAccount(userId, claims);
    }
  } catch {
    // Non-admin fallback if firebase-admin is partially mocked in unit tests.
  }
  return false;
}

const ACCOUNT_ACCESS_CACHE_MS = 45_000;
const inFlightAccountAccess = new Map<string, Promise<PremiumAccess>>();
const verifiedAccessCache = new Map<string, { expiresAt: number; access: PremiumAccess }>();

export function invalidateAccountAccessCache(userId: string) {
  verifiedAccessCache.delete(userId);
}

export async function verifyPromoAccountAccess(userId: string): Promise<PremiumAccess | null> {
  try {
    const db = getFirebaseAdminFirestore();
    const snap = await db.collection("promo_access").doc(userId).get();
    const data = snap.data() as Record<string, unknown> | undefined;
    if (!data || data["active"] !== true) return null;
    if (typeof data["code_id"] !== "string" || !data["code_id"].trim()) return null;

    const now = Date.now();
    const lifetime = data["lifetime"] === true;
    const periodEndRaw = typeof data["period_end"] === "string" ? data["period_end"] : null;
    const periodEndMs = periodEndRaw ? Date.parse(periodEndRaw) : NaN;

    if (!lifetime) {
      if (!periodEndRaw || !Number.isFinite(periodEndMs) || periodEndMs <= now) {
        return null;
      }
    }

    return {
      isPremium: true,
      tier: typeof data["tier"] === "string" && data["tier"] ? data["tier"] : "promo",
      status: "active",
      trialActive: false,
      periodEnd: lifetime ? null : new Date(periodEndMs).toISOString(),
      trialEnd: null,
      store: "promotional",
      autoRenew: false,
      isManual: false,
      verifiedUntil: lifetime ? now + LEASE_MS : Math.min(now + LEASE_MS, periodEndMs),
    };
  } catch {
    return null;
  }
}

export async function verifyAccountAccess(
  userId: string,
  token?: string,
  claims?: {
    email?: string | null;
    admin?: unknown;
    isAdmin?: unknown;
    role?: unknown;
    whopUserId?: string | null;
  },
): Promise<PremiumAccess> {
  if (await safeIsAdminAccount(userId, claims)) {
    return adminPremiumAccess();
  }
  const now = Date.now();
  if (!token && !process.env["VITEST"]) {
    const cached = verifiedAccessCache.get(userId);
    if (cached && cached.expiresAt > now && cached.access.verifiedUntil > now) {
      return cached.access;
    }
    const inFlight = inFlightAccountAccess.get(userId);
    if (inFlight) return inFlight;
  }

  const run = (async (): Promise<PremiumAccess> => {
    const db = getFirebaseAdminFirestore();

    // 1. Check server-verified Whop entitlement (Firestore whop_access + live Whop memberships API).
    let whopConfigured = false;
    try {
      const { isWhopBillingConfigured, verifyWhopAccountAccess } = await import("@/server/whop");
      whopConfigured = isWhopBillingConfigured();
      const whopAccess = await verifyWhopAccountAccess(userId, {
        whopUserId: claims?.whopUserId ?? null,
      });
      if (whopAccess?.isPremium) {
        if (!process.env["VITEST"] && whopAccess.verifiedUntil > Date.now()) {
          verifiedAccessCache.set(userId, {
            expiresAt: Math.min(Date.now() + ACCOUNT_ACCESS_CACHE_MS, whopAccess.verifiedUntil),
            access: whopAccess,
          });
        }
        return whopAccess;
      }
    } catch {
      // Fall through to promo and RevenueCat checks if Whop lookup cannot resolve
    }

    // 2. Check verified promo code ledger (promo_access, separate from spoofable subscriptions docs).
    const promoAccess = await verifyPromoAccountAccess(userId);
    if (promoAccess?.isPremium) {
      await db
        .collection("premium_access")
        .doc(userId)
        .set({
          valid_until: Timestamp.fromMillis(promoAccess.verifiedUntil),
          source: "promo",
          entitlement: ENTITLEMENT,
        })
        .catch(() => undefined);
      if (!process.env["VITEST"] && promoAccess.verifiedUntil > Date.now()) {
        verifiedAccessCache.set(userId, {
          expiresAt: Math.min(Date.now() + ACCOUNT_ACCESS_CACHE_MS, promoAccess.verifiedUntil),
          access: promoAccess,
        });
      }
      return promoAccess;
    }

    const hasRevenueCatKey = Boolean((process.env["REVENUECAT_SECRET_API_KEY"] ?? "").trim());
    if (whopConfigured && !hasRevenueCatKey) {
      const none = denied();
      await db
        .collection("premium_access")
        .doc(userId)
        .set({
          valid_until: Timestamp.fromMillis(0),
          source: "whop",
          entitlement: ENTITLEMENT,
        })
        .catch(() => undefined);
      verifiedAccessCache.delete(userId);
      return none;
    }

    // 2. Fallback to RevenueCat customer verification (native Play/App Store or RC Billing).
    // Firestore can be temporarily unavailable (for example, a free-tier quota
    // outage). Verification must still work from the provider API in that case.
    const linkRef = db.collection("billing_links").doc(userId);
    let linkedCustomerId: string | null = null;
    let linkExists = false;
    try {
      const link = await linkRef.get();
      linkExists = link.exists;
      const stored = link.data()?.["customerId"];
      if (typeof stored === "string" && stored.trim()) linkedCustomerId = stored.trim();
    } catch {
      // Verify the account ID directly; the purchase can be linked later.
    }
    let access = await verifyRevenueCatCustomer(linkedCustomerId ?? userId);
    if (!access.isPremium && !linkExists && token) {
      let session: Awaited<ReturnType<typeof readPurchaseSession>> = null;
      try {
        session = await readPurchaseSession(token);
      } catch {
        // Session lookup is best-effort while Firestore is unavailable.
      }
      if (session && (!session.owner || session.owner === userId)) {
        const purchased = await verifyRevenueCatCustomer(session.customerId);
        if (purchased.isPremium) {
          try {
            await db.runTransaction(async (tx) => {
              const [claim, existing] = await Promise.all([
                tx.get(sessionRef(token)),
                tx.get(linkRef),
              ]);
              const data = claim.data();
              if (
                !data ||
                Number(data.expiresAt) <= Date.now() ||
                data.customerId !== session.customerId ||
                (data.owner && data.owner !== userId) ||
                (existing.exists && existing.data()?.customerId !== session.customerId)
              )
                throw new Error(
                  "This purchase is already linked to an account. Sign in with that account to restore it.",
                );
              tx.set(sessionRef(token), { owner: userId }, { merge: true });
              tx.set(linkRef, { customerId: session.customerId });
            });
          } catch {
            // The provider already confirmed the purchase; retry the link on the next verification.
          }
          access = purchased;
        }
      }
    }
    await db
      .collection("premium_access")
      .doc(userId)
      .set({
        valid_until: Timestamp.fromMillis(access.verifiedUntil),
        source: "revenuecat",
        entitlement: ENTITLEMENT,
      })
      .catch(() => undefined);
    if (!process.env["VITEST"] && access.isPremium && access.verifiedUntil > Date.now()) {
      verifiedAccessCache.set(userId, {
        expiresAt: Math.min(Date.now() + ACCOUNT_ACCESS_CACHE_MS, access.verifiedUntil),
        access,
      });
    } else {
      verifiedAccessCache.delete(userId);
    }
    return access;
  })();

  if (!token && !process.env["VITEST"]) {
    const tracked = run.finally(() => {
      if (inFlightAccountAccess.get(userId) === tracked) inFlightAccountAccess.delete(userId);
    });
    inFlightAccountAccess.set(userId, tracked);
    return tracked;
  }
  return run;
}
export async function requireActivePremium(
  userId: string,
  claims?: {
    email?: string | null;
    admin?: unknown;
    isAdmin?: unknown;
    role?: unknown;
    whopUserId?: string | null;
  },
) {
  const access = await verifyAccountAccess(userId, undefined, claims);
  if (!access.isPremium)
    throw new Response("An active MealMate Premium subscription is required.", { status: 402 });
  return access;
}
