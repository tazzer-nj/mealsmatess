import { useSession } from "@/hooks/use-session";
import { usePremium } from "@/hooks/use-premium";
import { useQuery } from "@tanstack/react-query";
import { auth } from "@/lib/firebase";
import { getMyPreferences } from "@/lib/preferences.functions";
import { adminIsAdmin } from "@/lib/premium.functions";
import { isHardcodedAdminEmail } from "@/lib/admin-emails";
import { readClientProfilePreferences } from "@/lib/client-profile-prefs";
import {
  hasSeenTour,
  readLocalPreferences,
  resolveOnboardingStatus,
  type FoodPreferences,
  type OnboardingStatus,
} from "@/lib/preferences";
import { readLocalFreeMode, writeLocalFreeMode } from "@/lib/freemium";
import { withTimeout } from "@/lib/async-timeout";
import { useOnlineStatus } from "@/hooks/use-online-status";

export type FlowState =
  | "loading"
  | "unauthenticated"
  | "onboarding_required"
  | "paywall_required"
  | "app_tour_required"
  | "application_ready"
  | "error";

const FLOW_CACHE_PREFIX = "mealmate.flow-progress.v1:";
const ADMIN_HINT_PREFIX = "mealmate.admin-hint.v1:";
const holdingResultsUsers = new Set<string>();
const NEW_ACCOUNT_GRACE_MS = 30 * 60_000;

/** New sign-ups can start onboarding from local state if the first Firestore read fails. */
export function isRecentlyCreatedAccount(): boolean {
  const created = auth.currentUser?.metadata.creationTime;
  if (!created) return false;
  const createdAt = Date.parse(created);
  return Number.isFinite(createdAt) && Date.now() - createdAt < NEW_ACCOUNT_GRACE_MS;
}

export type CachedFlowProgress = {
  onboardingCompleted: boolean;
  onboardingStatus?: OnboardingStatus;
  tourCompleted: boolean;
  freeModeEntered?: boolean;
  cachedAt: number;
};

const FLOW_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function setHoldingOnboardingResults(userId: string | undefined, hold: boolean): void {
  if (!userId) return;
  if (hold) {
    holdingResultsUsers.add(userId);
  } else {
    holdingResultsUsers.delete(userId);
  }
}

export function isHoldingOnboardingResults(userId: string | undefined): boolean {
  return Boolean(userId && holdingResultsUsers.has(userId));
}

export function readFlowProgressCache(
  userId: string | undefined,
  opts?: { ignoreTtl?: boolean },
): CachedFlowProgress | undefined {
  if (!userId || typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(`${FLOW_CACHE_PREFIX}${userId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedFlowProgress;
    if (
      typeof parsed?.onboardingCompleted !== "boolean" ||
      typeof parsed?.tourCompleted !== "boolean"
    ) {
      return undefined;
    }
    if (!opts?.ignoreTtl && Date.now() - Number(parsed.cachedAt || 0) > FLOW_CACHE_TTL_MS) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export function writeFlowProgressCache(
  userId: string | undefined,
  data: {
    onboardingCompleted: boolean;
    onboardingStatus?: OnboardingStatus;
    tourCompleted: boolean;
    freeModeEntered?: boolean;
    forceReset?: boolean;
  },
) {
  if (!userId || typeof window === "undefined") return;
  try {
    const existing = readFlowProgressCache(userId, { ignoreTtl: true });
    // Never silently downgrade a completed onboarding flag unless explicitly reset in Settings.
    const nextCompleted = data.forceReset
      ? data.onboardingCompleted
      : Boolean(data.onboardingCompleted || existing?.onboardingCompleted);
    const nextTour = data.forceReset
      ? data.tourCompleted
      : Boolean(data.tourCompleted || existing?.tourCompleted);
    const nextFreeMode = data.forceReset
      ? Boolean(data.freeModeEntered)
      : Boolean(data.freeModeEntered || existing?.freeModeEntered);
    const nextStatus: OnboardingStatus = nextCompleted
      ? "completed"
      : (data.onboardingStatus ?? "not_started");

    window.localStorage.setItem(
      `${FLOW_CACHE_PREFIX}${userId}`,
      JSON.stringify({
        onboardingCompleted: nextCompleted,
        onboardingStatus: nextStatus,
        tourCompleted: nextTour,
        freeModeEntered: nextFreeMode,
        cachedAt: Date.now(),
      } satisfies CachedFlowProgress),
    );
  } catch {
    // Ignore storage errors
  }
}

export function resetFlowProgressCache(userId: string | undefined): void {
  if (!userId || typeof window === "undefined") return;
  holdingResultsUsers.delete(userId);
  try {
    window.localStorage.removeItem(`${FLOW_CACHE_PREFIX}${userId}`);
  } catch {
    // Ignore storage errors
  }
}

function readAdminHint(userId: string | undefined): boolean {
  if (!userId || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(`${ADMIN_HINT_PREFIX}${userId}`) === "1";
  } catch {
    return false;
  }
}

function writeAdminHint(userId: string | undefined, isAdmin: boolean) {
  if (!userId || typeof window === "undefined") return;
  try {
    if (isAdmin) {
      window.localStorage.setItem(`${ADMIN_HINT_PREFIX}${userId}`, "1");
    } else {
      window.localStorage.removeItem(`${ADMIN_HINT_PREFIX}${userId}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export function useFlowController() {
  const { user, loading: sessionLoading } = useSession();
  const online = useOnlineStatus();
  const userId = user?.id;
  const emailAdmin = user?.emailVerified === true && isHardcodedAdminEmail(user?.email);
  const access = usePremium();
  const adminHint = readAdminHint(userId);

  const adminQuery = useQuery({
    queryKey: ["admin-flow-access", userId],
    queryFn: async () => {
      const res = await adminIsAdmin().catch(() => ({ isAdmin: false }));
      writeAdminHint(userId, Boolean(res?.isAdmin));
      return res;
    },
    enabled: !!userId && !emailAdmin,
    initialData: adminHint ? { isAdmin: true } : undefined,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const isAdmin = Boolean(userId && (emailAdmin || adminQuery.data?.isAdmin));
  const cachedProgress = !isAdmin ? readFlowProgressCache(userId) : undefined;
  const trustedCompletedCache =
    cachedProgress?.onboardingCompleted === true ? cachedProgress : undefined;

  const userProgress = useQuery({
    queryKey: ["user-flow-progress", userId],
    queryFn: async () => {
      if (!userId) return null;

      let remotePrefs: (FoodPreferences & { free_mode_entered?: boolean }) | null = null;
      let prefsFetchFailed = false;

      try {
        remotePrefs = await withTimeout(
          getMyPreferences(),
          12_000,
          "Loading your account setup took too long.",
        );
        if (!remotePrefs && auth.currentUser?.uid === userId) {
          try {
            remotePrefs = await withTimeout(
              readClientProfilePreferences(userId),
              8_000,
              "Loading your local setup took too long.",
            );
          } catch (clientErr) {
            prefsFetchFailed = true;
            console.warn("[flow-controller] client fallback read failed:", clientErr);
          }
        }
      } catch (serverErr) {
        if (auth.currentUser?.uid === userId) {
          try {
            remotePrefs = await withTimeout(
              readClientProfilePreferences(userId),
              8_000,
              "Loading your local setup took too long.",
            );
          } catch (clientErr) {
            prefsFetchFailed = true;
            console.warn(
              "[flow-controller] Failed to load profile preferences:",
              serverErr,
              clientErr,
            );
          }
        } else {
          prefsFetchFailed = true;
          console.warn("[flow-controller] Failed to load profile preferences:", serverErr);
        }
      }

      const localUserPrefs = readLocalPreferences(userId);

      if (prefsFetchFailed) {
        const staleCache = readFlowProgressCache(userId, { ignoreTtl: true });
        if (staleCache?.onboardingCompleted || localUserPrefs?.onboarding_completed) {
          return {
            onboardingCompleted: true,
            onboardingStatus: "completed" as OnboardingStatus,
            tourCompleted: Boolean(staleCache?.tourCompleted || hasSeenTour(userId)),
            freeModeEntered: Boolean(staleCache?.freeModeEntered || readLocalFreeMode(userId)),
          };
        }
        if (isRecentlyCreatedAccount()) {
          return {
            onboardingCompleted: false,
            onboardingStatus: "not_started" as OnboardingStatus,
            tourCompleted: false,
            freeModeEntered: false,
          };
        }
        throw new Error(
          "Could not verify your account setup right now. Check your connection and try again.",
        );
      }

      const tourCompleted = hasSeenTour(userId);

      const onboardingCompleted = Boolean(
        remotePrefs?.onboarding_completed ||
        (remotePrefs === null && localUserPrefs?.onboarding_completed),
      );
      const onboardingStatus: OnboardingStatus = onboardingCompleted
        ? "completed"
        : (remotePrefs?.onboarding_status ??
          resolveOnboardingStatus(remotePrefs ?? localUserPrefs ?? {}));
      const freeModeEntered = Boolean(
        remotePrefs?.free_mode_entered ||
        readLocalFreeMode(userId) ||
        cachedProgress?.freeModeEntered,
      );

      if (remotePrefs?.free_mode_entered) {
        writeLocalFreeMode(userId, true);
      }

      const result = {
        onboardingCompleted,
        onboardingStatus,
        tourCompleted,
        freeModeEntered,
      };
      writeFlowProgressCache(userId, result);
      return result;
    },
    enabled: !!userId && !isAdmin,
    initialData: trustedCompletedCache
      ? {
          onboardingCompleted: true,
          onboardingStatus: "completed" as OnboardingStatus,
          tourCompleted: trustedCompletedCache.tourCompleted,
          freeModeEntered: Boolean(trustedCompletedCache.freeModeEntered),
        }
      : undefined,
    initialDataUpdatedAt: trustedCompletedCache?.cachedAt,
    staleTime: trustedCompletedCache ? 60 * 1000 : 0,
    retry: false,
  });

  const retryProgress = () => userProgress.refetch();

  if (sessionLoading) {
    return {
      state: "loading" as FlowState,
      user,
      access,
      progress: null,
      isAdmin: false,
      retryProgress,
    };
  }

  if (!user) {
    return {
      state: "unauthenticated" as FlowState,
      user: null,
      access,
      progress: null,
      isAdmin: false,
      retryProgress,
    };
  }

  if (isAdmin) {
    return {
      state: "application_ready" as FlowState,
      user,
      access: { ...access, isPremium: true, loading: false, error: null },
      progress: {
        onboardingCompleted: true,
        onboardingStatus: "completed" as OnboardingStatus,
        tourCompleted: true,
        freeModeEntered: false,
        isPremium: true,
      },
      isAdmin: true,
      retryProgress,
    };
  }

  if (!online) {
    const offlineProgress = readFlowProgressCache(userId, { ignoreTtl: true });
    if (offlineProgress?.onboardingCompleted) {
      return {
        state: "application_ready" as FlowState,
        user,
        access: { ...access, loading: false },
        progress: {
          onboardingCompleted: true,
          onboardingStatus: "completed" as OnboardingStatus,
          tourCompleted: offlineProgress.tourCompleted,
          freeModeEntered: Boolean(offlineProgress.freeModeEntered),
          isPremium: Boolean(access.isPremium),
        },
        isAdmin: false,
        retryProgress,
      };
    }
    return {
      state: "loading" as FlowState,
      user,
      access: { ...access, loading: false },
      progress: null,
      isAdmin: false,
      retryProgress,
    };
  }

  if (userProgress.isError && !userProgress.data) {
    return {
      state: "error" as FlowState,
      user,
      access,
      progress: null,
      isAdmin: false,
      retryProgress,
    };
  }

  // Only wait for userProgress and real subscription check; adminQuery runs non-blockingly in background.
  if (userProgress.isPending || access.loading) {
    return {
      state: "loading" as FlowState,
      user,
      access,
      progress: null,
      isAdmin: false,
      retryProgress,
    };
  }

  const onboardingCompleted = Boolean(userProgress.data?.onboardingCompleted);
  const onboardingStatus: OnboardingStatus = onboardingCompleted
    ? "completed"
    : (userProgress.data?.onboardingStatus ?? "not_started");
  const tourCompleted = Boolean(userProgress.data?.tourCompleted);
  const freeModeEntered = Boolean(userProgress.data?.freeModeEntered || readLocalFreeMode(userId));
  const isPremium = Boolean(access.isPremium);

  let state: FlowState;
  if (!onboardingCompleted) {
    state = "onboarding_required";
  } else if (!isPremium && !freeModeEntered) {
    state = "paywall_required";
  } else {
    // The optional app tour must never block returning users from Home.
    state = "application_ready";
  }

  return {
    state,
    user,
    access,
    progress: {
      onboardingCompleted,
      onboardingStatus,
      tourCompleted,
      freeModeEntered,
      isPremium,
    },
    isAdmin: false,
    retryProgress,
  };
}
