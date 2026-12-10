import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { isHardcodedAdminEmail } from "@/lib/admin-emails";
import { getMyUsage } from "@/lib/premium.functions";
import { verifyMyPremium } from "@/lib/billing.functions";
import { useOnlineStatus } from "@/hooks/use-online-status";

type Entitlement = Awaited<ReturnType<typeof verifyMyPremium>>;

const LEASE_WINDOW_MS = 5 * 60_000;
const VERIFY_TIMEOUT_MS = 10_000;
const LEASE_KEY_PREFIX = "mealmate.entitlement-lease.v1:";
const LAST_KNOWN_KEY_PREFIX = "mealmate.entitlement-last-known.v1:";
const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

type CachedLease = {
  entitlement: Entitlement;
  cachedAt: number;
};

function readEntitlementLease(userId: string | undefined): CachedLease | undefined {
  if (!userId || typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(`${LEASE_KEY_PREFIX}${userId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedLease;
    const e = parsed?.entitlement;
    if (!e || !e.isPremium) {
      window.localStorage.removeItem(`${LEASE_KEY_PREFIX}${userId}`);
      return undefined;
    }
    const expiresAt = Math.min(
      Number(e.verifiedUntil || 0),
      Number(parsed.cachedAt || 0) + LEASE_WINDOW_MS,
    );
    if (Date.now() >= expiresAt) {
      window.localStorage.removeItem(`${LEASE_KEY_PREFIX}${userId}`);
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function readOfflineEntitlement(userId: string | undefined): CachedLease | undefined {
  if (!userId || typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(`${LAST_KNOWN_KEY_PREFIX}${userId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedLease;
    if (!parsed?.entitlement?.isPremium) return undefined;
    if (Date.now() - Number(parsed.cachedAt || 0) > OFFLINE_GRACE_MS) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function writeEntitlementLease(userId: string | undefined, entitlement: Entitlement) {
  if (!userId || typeof window === "undefined") return;
  try {
    if (!entitlement.isPremium || entitlement.verifiedUntil <= Date.now()) {
      window.localStorage.removeItem(`${LEASE_KEY_PREFIX}${userId}`);
      return;
    }
    const cachedAt = Date.now();
    const payload = { entitlement, cachedAt } satisfies CachedLease;
    window.localStorage.setItem(`${LEASE_KEY_PREFIX}${userId}`, JSON.stringify(payload));
    window.localStorage.setItem(`${LAST_KNOWN_KEY_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

async function verifyWithTimeout(userId: string | undefined) {
  const result = await Promise.race([
    verifyMyPremium(),
    new Promise<never>((_, reject) =>
      window.setTimeout(
        () => reject(new Error("Subscription verification timed out. Please try again.")),
        VERIFY_TIMEOUT_MS,
      ),
    ),
  ]);
  writeEntitlementLease(userId, result);
  return result;
}

export function usePremium() {
  const { user } = useSession();
  const online = useOnlineStatus();
  const emailAdmin = user?.emailVerified === true && isHardcodedAdminEmail(user?.email);
  const cachedLease = !emailAdmin
    ? (readEntitlementLease(user?.id) ?? (online ? undefined : readOfflineEntitlement(user?.id)))
    : undefined;

  const query = useQuery({
    queryKey: ["entitlement", user?.id ?? "anon"],
    queryFn: () => verifyWithTimeout(user?.id),
    enabled: !!user && !emailAdmin,
    initialData: cachedLease?.entitlement,
    initialDataUpdatedAt: cachedLease?.cachedAt,
    // The entitlement lease is five minutes; polling faster only burns Firestore reads.
    staleTime: LEASE_WINDOW_MS,
    refetchInterval: online ? LEASE_WINDOW_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
  });

  if (user && emailAdmin) {
    return {
      isPremium: true,
      tier: "admin",
      trialActive: false,
      entitlement: {
        isPremium: true,
        tier: "admin",
        status: "active",
        trialActive: false,
        periodEnd: null,
        trialEnd: null,
        store: "admin",
        autoRenew: false,
        isManual: true,
        verifiedUntil: Date.now() + LEASE_WINDOW_MS,
      },
      loading: false,
      error: null,
      retry: query.refetch,
    };
  }

  const offlinePremium = !online && !!cachedLease?.entitlement.isPremium && !!query.data?.isPremium;
  const withinLease =
    !!query.data?.isPremium &&
    (query.dataUpdatedAt > 0
      ? Date.now() - query.dataUpdatedAt < LEASE_WINDOW_MS
      : query.data.verifiedUntil > Date.now());
  const activePremium = !!user && (withinLease || offlinePremium);

  return {
    isPremium: activePremium,
    tier: query.data?.tier ?? "free",
    trialActive: query.data?.trialActive ?? false,
    entitlement: query.data,
    loading: !!user && online && query.isPending,
    // Preserve an active verified lease (or offline grace) across transient poll hiccups.
    error: activePremium || !online ? null : query.error,
    retry: query.refetch,
  };
}

export function useUsage() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["usage", user?.id ?? "anon"],
    queryFn: () => getMyUsage(),
    enabled: !!user,
    staleTime: 30_000,
  });
}
