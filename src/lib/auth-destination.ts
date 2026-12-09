import { auth } from "@/lib/firebase";
import { adminIsAdmin } from "@/lib/premium.functions";
import { getMyPreferences } from "@/lib/preferences.functions";
import { readClientProfilePreferences } from "@/lib/client-profile-prefs";
import { readFlowProgressCache } from "@/lib/flow-controller";
import { verifyMyPremium } from "@/lib/billing.functions";
import { readLocalFreeMode } from "@/lib/freemium";
import { consumeAuthRedirect } from "@/lib/auth-redirect";
import { isHardcodedAdminEmail } from "@/lib/admin-emails";

export type PostAuthRoute = "/" | "/onboarding" | "/premium";

const POST_AUTH_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

export async function resolvePostAuthRoute(
  userId?: string,
  email?: string | null,
): Promise<PostAuthRoute> {
  if (auth.currentUser?.emailVerified === true && isHardcodedAdminEmail(email)) return "/";
  try {
    const res = await adminIsAdmin();
    if (res?.isAdmin) return "/";
  } catch {
    // Non-admins proceed to the persistent onboarding and access checks.
  }

  let onboardingCompleted: boolean | null = null;
  let freeModeEntered = readLocalFreeMode(userId);

  try {
    const prefs = await getMyPreferences();
    if (prefs) {
      onboardingCompleted = Boolean(prefs.onboarding_completed);
      if (prefs.free_mode_entered) freeModeEntered = true;
    } else if (userId && auth.currentUser?.uid === userId) {
      const clientPrefs = await readClientProfilePreferences(userId);
      onboardingCompleted = clientPrefs ? Boolean(clientPrefs.onboarding_completed) : false;
    } else {
      onboardingCompleted = false;
    }
  } catch {
    if (userId && auth.currentUser?.uid === userId) {
      try {
        const clientPrefs = await readClientProfilePreferences(userId);
        onboardingCompleted = clientPrefs ? Boolean(clientPrefs.onboarding_completed) : false;
      } catch {
        onboardingCompleted = null;
      }
    }
  }

  if (onboardingCompleted === null) {
    const cached = readFlowProgressCache(userId, { ignoreTtl: true });
    if (cached?.onboardingCompleted) {
      onboardingCompleted = true;
      if (cached.freeModeEntered) freeModeEntered = true;
    } else {
      // A slow or failed database check must not force onboarding. The access
      // gate will resolve the remaining state once the request settles.
      return "/";
    }
  }

  if (!onboardingCompleted) return "/onboarding";

  const access = await withTimeout(
    verifyMyPremium().catch(() => null),
    POST_AUTH_TIMEOUT_MS,
    null,
  );
  if (access?.isPremium) return "/";
  if (freeModeEntered) return "/";
  return "/premium";
}

/**
 * Resolve the post-auth route first, so a saved deep link can never let a new
 * or unpaid account skip onboarding or the paywall. The saved path is used
 * only once the account is otherwise allowed into the app.
 */
export async function resolvePostAuthDestination(
  userId?: string,
  email?: string | null,
): Promise<PostAuthRoute | string> {
  const destination = await withTimeout(
    resolvePostAuthRoute(userId, email),
    POST_AUTH_TIMEOUT_MS,
    "/",
  );
  if (destination === "/onboarding" || destination === "/premium") return destination;
  return consumeAuthRedirect() ?? destination;
}
