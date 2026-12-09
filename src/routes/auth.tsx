import { useHubSurface } from "@/components/hub/hub-context";
import { createFileRoute, useNavigate, Outlet, useRouterState, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  Mail,
} from "lucide-react";
import { MealMateLogo } from "@/components/mealmate-logo";
import { toast } from "sonner";
import { syncSessionSnapshot, useSession } from "@/hooks/use-session";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthMiaStage } from "@/components/auth-mia-stage";
import { InAppBrowserNotice } from "@/components/in-app-browser-notice";
import {
  consumeAuthRedirect,
  rememberAuthRedirect,
  sanitizeAuthRedirect,
} from "@/lib/auth-redirect";
import { isInAppBrowser, openInExternalBrowser } from "@/lib/in-app-browser";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import {
  getRedirectResult,
  auth,
  signInWithGoogle as signInWithFirebaseGoogle,
  signInWithEmail as signInWithFirebaseEmail,
  signUpWithEmail as signUpWithFirebaseEmail,
  sendPasswordReset as sendFirebasePasswordReset,
  ensureAuthPersistence,
  db,
} from "@/lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { sendEmailVerification } from "firebase/auth";
import { isHardcodedAdminEmail } from "@/lib/admin-emails";
import { adminIsAdmin } from "@/lib/premium.functions";
import { getMyPreferences } from "@/lib/preferences.functions";
import { readClientProfilePreferences } from "@/lib/client-profile-prefs";
import { getIntroCompletion, verifyMyPremium } from "@/lib/billing.functions";
import { hasSeenTour } from "@/lib/preferences";
import { readLocalFreeMode } from "@/lib/freemium";
import { readFlowProgressCache } from "@/lib/flow-controller";
import {
  captureInitialAttribution,
  detectClientCountry,
  detectClientPlatform,
  dispatchAnalyticsEvent,
} from "@/lib/analytics-events";

type PostAuthRoute = "/" | "/onboarding" | "/premium" | "/welcome";

const POST_AUTH_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

function resolveDestination(userId?: string, email?: string | null): Promise<PostAuthRoute> {
  return withTimeout(resolvePostAuthRoute(userId, email), POST_AUTH_TIMEOUT_MS, "/");
}

async function resolvePostAuthRoute(
  userId?: string,
  email?: string | null,
): Promise<PostAuthRoute> {
  if (auth.currentUser?.emailVerified === true && isHardcodedAdminEmail(email)) return "/";
  try {
    const res = await adminIsAdmin();
    if (res?.isAdmin) return "/";
  } catch {
    // Non-admins proceed to persistent onboarding & access check.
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
      // Let ConsumerAccessGate handle slow/errored DB verification safely without forcing /onboarding.
      return "/";
    }
  }

  if (!onboardingCompleted) {
    return "/onboarding";
  }

  try {
    const [access, introDone] = await Promise.all([
      verifyMyPremium().catch(() => null),
      getIntroCompletion().catch(() => hasSeenTour(userId)),
    ]);
    if (access?.isPremium) {
      return introDone ? "/" : "/welcome";
    }
  } catch {
    // Fall back to Free Mode / paywall check
  }

  if (freeModeEntered) {
    return "/";
  }
  return "/premium";
}

type AuthView = "entry" | "signin" | "signup";

async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}): Promise<{ isNewUser: boolean }> {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    const existing = snap.data() as Record<string, unknown>;
    // Never overwrite user-edited onboarding goal/displayName or server-managed preference docs.
    if ("preferences" in existing || existing["goal"] || existing["displayName"]) {
      return { isNewUser: false };
    }
    await setDoc(
      userRef,
      {
        id: user.uid,
        email: user.email ?? "",
        displayName: user.displayName || user.email?.split("@")[0] || "Chef",
        photoURL: user.photoURL ?? "",
        goal: "healthy_cooking",
      },
      { merge: true },
    );
    return { isNewUser: false };
  }

  const nowIso = new Date().toISOString();
  const utm = captureInitialAttribution();
  await setDoc(
    userRef,
    {
      id: user.uid,
      email: user.email ?? "",
      displayName: user.displayName || user.email?.split("@")[0] || "Chef",
      photoURL: user.photoURL ?? "",
      goal: "healthy_cooking",
      platform: detectClientPlatform(),
      country: detectClientCountry(),
      createdAt: nowIso,
    },
    { merge: true },
  );

  // Best-effort initial UTM/referrer capture before Page 7 self-reported attribution.
  if (utm && (utm.utm_source || utm.referrer)) {
    void setDoc(
      doc(db, "user_acquisition_sources", user.uid),
      {
        id: user.uid,
        user_id: user.uid,
        utm_source: utm.utm_source,
        utm_medium: utm.utm_medium,
        utm_campaign: utm.utm_campaign,
        referrer: utm.referrer,
        platform: detectClientPlatform(),
        country: detectClientCountry(),
        captured_at: utm.captured_at || nowIso,
        updated_at: nowIso,
      },
      { merge: true },
    ).catch(() => undefined);
  }

  return { isNewUser: true };
}

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Authentication | MealMate" },
      {
        name: "description",
        content: "Sign in or create your MealMate account to discover meals and plan effortlessly.",
      },
    ],
  }),
  validateSearch: (
    s: Record<string, unknown>,
  ): { mode?: "signin" | "signup"; redirect?: string } => ({
    ...(s["mode"] === "signup"
      ? { mode: "signup" }
      : s["mode"] === "signin"
        ? { mode: "signin" }
        : {}),
    ...(sanitizeAuthRedirect(s["redirect"]) ? { redirect: String(s["redirect"]) } : {}),
  }),
  component: AuthLayout,
});

function extractErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && typeof (err as { message?: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return fallback;
}

function getGoogleSignInErrorMessage(error: unknown): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "";
  if (code === "auth/in-app-browser-blocked") {
    return "Google sign-in is blocked inside this app's browser. Tap “Open in Chrome/Safari” above, or continue with email and password.";
  }
  if (code === "auth/unauthorized-domain") {
    return "Google sign-in isn't enabled for this address. Open https://mealsmates.site in Chrome or Safari, or continue with email and password.";
  }
  if (code === "auth/web-storage-unsupported" || code === "auth/missing-initial-state") {
    return "Your browser is blocking the storage Google sign-in needs. Allow cookies and site data, then try again in Chrome or Safari.";
  }
  if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation") {
    return "Google sign-in isn't enabled for this project yet. Please continue with email and password.";
  }
  if (code === "auth/popup-blocked") {
    return "Your browser blocked the Google sign-in window. Allow pop-ups for this site, or continue with email and password.";
  }
  if (code === "auth/network-request-failed") {
    return "We couldn't reach Google. Check your connection and try again.";
  }
  if (code === "auth/internal-error") {
    return "Google sign-in was interrupted by your browser. Try again, or continue with email and password.";
  }

  return extractErrorMessage(
    error,
    "Google sign-in could not be completed right now. Please try again or continue with your email and password.",
  );
}

export function AuthLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return pathname === "/auth" || pathname === "/auth/" ? <AuthPage /> : <Outlet />;
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

function AuthErrorAlert({
  message,
  help,
}: {
  message: string;
  help: "external" | "production" | null;
}) {
  return (
    <div
      role="alert"
      className="mb-4 flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-3 text-left text-[13px] leading-snug text-destructive"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p>{message}</p>
        {help === "external" && (
          <button
            type="button"
            onClick={() => openInExternalBrowser()}
            className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Open in Chrome/Safari
          </button>
        )}
        {help === "production" && (
          <a
            href="https://mealsmates.site/auth"
            className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Open mealsmates.site
          </a>
        )}
      </div>
    </div>
  );
}

function AuthPage() {
  const isHub = useHubSurface();
  const navigate = useNavigate();
  const { user, loading } = useSession();
  const search = Route.useSearch();
  const [view, setView] = useState<AuthView>(search.mode ?? "entry");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<"google" | "email" | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [nameError, setNameError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [googleHelp, setGoogleHelp] = useState<"external" | "production" | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);
  const postAuthNavigated = useRef(false);

  useEffect(() => {
    if (search.mode) {
      setView((prev) => (prev !== search.mode ? search.mode! : prev));
    }
  }, [search.mode]);

  useEffect(() => {
    rememberAuthRedirect(search.redirect);
  }, [search.redirect]);

  useEffect(() => {
    let active = true;
    void ensureAuthPersistence?.()
      .then(() => getRedirectResult(auth))
      .then(async (result) => {
        if (!active || !result?.user) return;
        if (postAuthNavigated.current) return;
        postAuthNavigated.current = true;
        try {
          const profilePromise = ensureUserProfile(result.user);
          void profilePromise
            .then(({ isNewUser }) => {
              if (!isNewUser) return;
              void dispatchAnalyticsEvent({
                userId: result.user.uid,
                eventName: "signup_completed",
                dedupeKey: "signup",
                metadata: { provider: "google_redirect" },
              });
            })
            .catch(() => undefined);
          await withTimeout(profilePromise, POST_AUTH_TIMEOUT_MS, { isNewUser: false });
          toast.success("Welcome to MealMate!");
          const dest =
            consumeAuthRedirect() ?? (await resolveDestination(result.user.uid, result.user.email));
          if (active) navigate({ href: dest, replace: true });
        } catch (error) {
          console.error("[Auth] Google redirect completion failed:", error);
          toast.error("Google sign-in completed, but your profile could not be loaded.");
        }
      })
      .catch((error) => {
        if (!active) return;
        const code =
          error && typeof error === "object" && "code" in error
            ? String((error as { code?: unknown }).code ?? "")
            : "";
        if (
          code === "auth/popup-closed-by-user" ||
          code === "auth/cancelled-popup-request" ||
          code === "auth/redirect-cancelled-by-user"
        ) {
          return;
        }
        console.error("[Auth] Google redirect error:", error);
        const message = getGoogleSignInErrorMessage(error);
        if (message) {
          setFormError(message);
          setGoogleHelp(code === "auth/unauthorized-domain" ? "production" : null);
          toast.error(message);
        }
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (loading || !user) return;
    if (postAuthNavigated.current) return;
    postAuthNavigated.current = true;
    void (async () => {
      const dest = consumeAuthRedirect() ?? (await resolveDestination(user.id, user.email));
      // Profile refreshes can re-run this effect; never let cleanup cancel the
      // one navigation that moves the user off the auth screen.
      if (window.location.pathname === "/auth" || window.location.pathname === "/auth/") {
        void navigate({ href: dest, replace: true });
      }
    })();
  }, [user, loading, navigate]);

  function clearErrors() {
    setNameError("");
    setEmailError("");
    setPasswordError("");
    setConfirmPasswordError("");
    setFormError("");
    setGoogleHelp(null);
    setResetSent(false);
  }

  function switchView(next: AuthView) {
    setView(next);
    clearErrors();
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  async function signInWithGoogle() {
    if (busy) return;
    setBusy(true);
    setPendingAction("google");
    clearErrors();
    rememberAuthRedirect(search.redirect);
    try {
      const cred = await signInWithFirebaseGoogle();
      if (cred?.user) {
        try {
          const profilePromise = ensureUserProfile(cred.user);
          void profilePromise
            .then(({ isNewUser }) => {
              if (!isNewUser) return;
              void dispatchAnalyticsEvent({
                userId: cred.user.uid,
                eventName: "signup_completed",
                dedupeKey: "signup",
                metadata: { provider: "google" },
              });
            })
            .catch(() => undefined);
          await withTimeout(profilePromise, POST_AUTH_TIMEOUT_MS, { isNewUser: false });
        } catch (dbErr) {
          console.warn("[Auth] Could not create Firestore profile:", dbErr);
        }
        toast.success("Welcome to MealMate!");
        syncSessionSnapshot();
        if (postAuthNavigated.current) return;
        postAuthNavigated.current = true;
        const dest =
          consumeAuthRedirect() ?? (await resolveDestination(cred.user.uid, cred.user.email));
        navigate({ href: dest, replace: true });
        return;
      }
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code?: unknown }).code ?? "")
          : "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        return;
      }
      console.error("[Auth] Google sign-in error:", error);
      const errMsg = getGoogleSignInErrorMessage(error);
      if (errMsg) {
        setFormError(errMsg);
        setGoogleHelp(
          code === "auth/unauthorized-domain"
            ? "production"
            : code === "auth/in-app-browser-blocked" ||
                code === "auth/web-storage-unsupported" ||
                isInAppBrowser()
              ? "external"
              : null,
        );
        toast.error(errMsg);
      }
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  async function handleForgotPassword() {
    if (busy) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError("Enter your email address above so we can send a reset link.");
      toast.error("Enter a valid email address first.");
      return;
    }
    setBusy(true);
    setEmailError("");
    setFormError("");
    try {
      await sendFirebasePasswordReset(normalizedEmail);
      setResetSent(true);
      toast.success("Password reset email sent. Check your inbox.");
    } catch {
      const msg = "Could not send the reset email. Please verify your email address and try again.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    clearErrors();

    const normalizedEmail = email.trim().toLowerCase();
    let hasFieldError = false;

    if (view === "signup" && !displayName.trim()) {
      setNameError("Enter your name so MealMate can personalize your experience.");
      hasFieldError = true;
    }
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError("Enter a valid email address.");
      hasFieldError = true;
    }
    if (password.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      hasFieldError = true;
    }
    if (view === "signup" && confirmPassword !== password) {
      setConfirmPasswordError("Passwords do not match.");
      hasFieldError = true;
    }
    if (hasFieldError) return;

    setBusy(true);
    setPendingAction("email");
    try {
      if (view === "signup") {
        try {
          const cred = await signUpWithFirebaseEmail(normalizedEmail, password, displayName.trim());
          if (cred?.user) {
            try {
              await withTimeout(ensureUserProfile(cred.user), POST_AUTH_TIMEOUT_MS, {
                isNewUser: false,
              });
            } catch (fsErr) {
              console.warn("[Auth] Could not initialize firestore user profile:", fsErr);
            }
            void dispatchAnalyticsEvent({
              userId: cred.user.uid,
              eventName: "signup_completed",
              dedupeKey: "signup",
              metadata: { provider: "email" },
            });
            try {
              await sendEmailVerification(cred.user);
              toast.message("Verification link sent. Check your inbox to activate your account.");
            } catch {
              toast.success("Welcome to MealMate!");
            }
            syncSessionSnapshot();
            if (postAuthNavigated.current) return;
            postAuthNavigated.current = true;
            const dest =
              consumeAuthRedirect() ?? (await resolveDestination(cred.user.uid, cred.user.email));
            navigate({ href: dest, replace: true });
            return;
          }
        } catch (fbErr: unknown) {
          const code =
            fbErr && typeof fbErr === "object" && "code" in fbErr
              ? (fbErr as { code?: string }).code
              : undefined;
          if (code === "auth/email-already-in-use") {
            toast.error("An account with this email already exists. Sign in instead.");
            setView("signin");
            setPassword("");
            setConfirmPassword("");
            return;
          }
          throw fbErr;
        }
        toast.success("Welcome to MealMate!");
      } else {
        try {
          const cred = await signInWithFirebaseEmail(normalizedEmail, password);
          if (cred?.user) {
            toast.success("Welcome back!");
            syncSessionSnapshot();
            if (postAuthNavigated.current) return;
            postAuthNavigated.current = true;
            const dest =
              consumeAuthRedirect() ?? (await resolveDestination(cred.user.uid, cred.user.email));
            navigate({ href: dest, replace: true });
            return;
          }
        } catch (fbErr: unknown) {
          const code =
            fbErr && typeof fbErr === "object" && "code" in fbErr
              ? (fbErr as { code?: string }).code
              : undefined;
          if (
            code === "auth/user-not-found" ||
            code === "auth/invalid-credential" ||
            code === "auth/wrong-password"
          ) {
            throw new Error("Invalid email or password.");
          }
          throw fbErr;
        }
      }
    } catch (err) {
      console.error("[Auth] submit error:", err);
      const friendly = getAuthErrorMessage(err, view === "signup" ? "signup" : "signin");
      setFormError(friendly);
      toast.error(friendly);
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  return (
    <main
      className={`${isHub ? "hub-auth " : ""}auth-redesign flex min-h-dvh w-full items-center justify-center bg-background px-4 py-4 sm:px-6 lg:py-8`}
    >
      <div className="grid w-full max-w-[1000px] grid-cols-1 overflow-hidden rounded-3xl border border-border/70 bg-card shadow-sm lg:grid-cols-12">
        {/* Animated Mia Mascot & Fun Fact Stage */}
        <AuthMiaStage />

        {/* Authentication Workspace */}
        <section className="flex flex-col justify-center bg-card p-4 sm:p-8 lg:col-span-6 lg:p-10 overflow-y-auto">
          <div className="mx-auto w-full max-w-[380px]">
            <InAppBrowserNotice />
            {view === "entry" && (
              <div key="entry" className="auth-view-enter">
                <div className="mb-8">
                  <span className="inline-block text-xs font-medium tracking-wide text-[var(--sage)]">
                    MealMate Consumer
                  </span>
                  <h1 className="mt-2 text-balance text-[28px] font-medium leading-[1.16] tracking-tight text-foreground sm:text-[32px]">
                    Let&apos;s get you cooking.
                  </h1>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                    Discover better meals, plan effortlessly, and make every ingredient count with
                    Mia.
                  </p>
                </div>

                {formError && <AuthErrorAlert message={formError} help={googleHelp} />}

                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={signInWithGoogle}
                    className="flex h-12 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl bg-primary px-4 text-[14px] font-medium text-primary-foreground transition-all hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {pendingAction === "google" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Connecting…</span>
                      </>
                    ) : (
                      <>
                        <GoogleMark />
                        <span>Continue with Google</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => switchView("signin")}
                    className="flex h-12 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-border bg-secondary px-4 text-[14px] font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Mail className="h-4 w-4 text-muted-foreground" />
                    <span>Continue with Email</span>
                  </button>
                </div>

                <div className="mt-6 flex items-center justify-center gap-4 border-t border-border pt-5 text-xs text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => switchView("signin")}
                    className="font-medium text-foreground underline-offset-4 transition-colors hover:text-[var(--sage)] hover:underline"
                  >
                    Sign in
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => switchView("signup")}
                    className="font-medium text-foreground underline-offset-4 transition-colors hover:text-[var(--sage)] hover:underline"
                  >
                    Create account
                  </button>
                </div>
              </div>
            )}

            {(view === "signin" || view === "signup") && (
              <div key={view} className="auth-view-enter">
                <div className="mb-5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => switchView("entry")}
                    disabled={busy}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 -ml-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => switchView(view === "signin" ? "signup" : "signin")}
                    className="text-xs font-medium text-[var(--sage)] transition-opacity hover:opacity-80"
                  >
                    {view === "signin" ? "Create account" : "Sign in instead"}
                  </button>
                </div>

                <div className="mb-6">
                  <h1 className="text-balance text-[26px] font-medium leading-[1.18] tracking-tight text-foreground sm:text-[28px]">
                    {view === "signin" ? "Welcome back." : "Create your account."}
                  </h1>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {view === "signin"
                      ? "Your next great meal starts here."
                      : "Set up your MealMate account in seconds."}
                  </p>
                </div>

                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {view === "signup" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="name" className="text-[13px] font-medium text-foreground">
                        Name
                      </Label>
                      <Input
                        id="name"
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => {
                          setDisplayName(e.target.value);
                          if (nameError) setNameError("");
                        }}
                        placeholder="Thabo Mokoena"
                        className="auth-input"
                        aria-invalid={!!nameError}
                        disabled={busy}
                      />
                      {nameError && (
                        <p className="text-xs leading-snug text-destructive" role="alert">
                          {nameError}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="email" className="text-[13px] font-medium text-foreground">
                      Email
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailError) setEmailError("");
                      }}
                      placeholder="you@example.com"
                      className="auth-input"
                      aria-invalid={!!emailError}
                      disabled={busy}
                    />
                    {emailError && (
                      <p className="text-xs leading-snug text-destructive" role="alert">
                        {emailError}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password" className="text-[13px] font-medium text-foreground">
                        Password
                      </Label>
                      {view === "signin" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleForgotPassword}
                          className="text-xs font-medium text-muted-foreground transition-colors hover:text-[var(--sage)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)]"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative flex items-center">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={6}
                        autoComplete={view === "signin" ? "current-password" : "new-password"}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (passwordError) setPasswordError("");
                        }}
                        placeholder="••••••••"
                        className="auth-input auth-input-password"
                        aria-invalid={!!passwordError}
                        disabled={busy}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)]"
                        tabIndex={-1}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {passwordError ? (
                      <p className="text-xs leading-snug text-destructive" role="alert">
                        {passwordError}
                      </p>
                    ) : (
                      view === "signup" && (
                        <p className="text-xs text-muted-foreground">Minimum 6 characters.</p>
                      )
                    )}
                  </div>

                  {view === "signup" && (
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="confirm-password"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Confirm password
                      </Label>
                      <div className="relative flex items-center">
                        <Input
                          id="confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (confirmPasswordError) setConfirmPasswordError("");
                          }}
                          placeholder="••••••••"
                          className="auth-input auth-input-password"
                          aria-invalid={!!confirmPasswordError}
                          disabled={busy}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          aria-label={
                            showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                          }
                          className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)]"
                          tabIndex={-1}
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {confirmPasswordError && (
                        <p className="text-xs leading-snug text-destructive" role="alert">
                          {confirmPasswordError}
                        </p>
                      )}
                    </div>
                  )}

                  {resetSent && (
                    <p
                      className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-snug text-emerald-600 dark:text-emerald-400"
                      role="status"
                    >
                      Password reset link sent to {email.trim().toLowerCase()}. Check your inbox.
                    </p>
                  )}

                  {formError && <AuthErrorAlert message={formError} help={googleHelp} />}

                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-1 flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 text-[14px] font-medium text-primary-foreground transition-all hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === "email" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>{view === "signin" ? "Signing in…" : "Creating account…"}</span>
                      </>
                    ) : (
                      <>
                        <span>{view === "signin" ? "Sign in" : "Create account"}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-3 py-1">
                    <span className="h-px flex-1 bg-border" aria-hidden="true" />
                    <span className="text-[11px] font-medium text-muted-foreground">or</span>
                    <span className="h-px flex-1 bg-border" aria-hidden="true" />
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={signInWithGoogle}
                      className="flex h-11 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-border bg-secondary px-4 text-[14px] font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sage)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {pendingAction === "google" ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <GoogleMark />
                      )}
                      <span>
                        {pendingAction === "google" ? "Connecting…" : "Continue with Google"}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            <footer className="mt-7 border-t border-border pt-5 text-center">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                By continuing, you agree to our Terms and Privacy Policy.
              </p>
              <nav
                aria-label="Authentication footer links"
                className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xs text-muted-foreground"
              >
                <Link
                  to="/about"
                  className="font-medium text-foreground transition-colors hover:text-[var(--sage)] hover:underline hover:underline-offset-4"
                >
                  Features
                </Link>
                <span aria-hidden="true" className="text-border">
                  |
                </span>
                <Link
                  to="/legal/privacy"
                  className="font-medium text-foreground transition-colors hover:text-[var(--sage)] hover:underline hover:underline-offset-4"
                >
                  Privacy
                </Link>
                <span aria-hidden="true" className="text-border">
                  |
                </span>
                <Link
                  to="/support"
                  className="font-medium text-foreground transition-colors hover:text-[var(--sage)] hover:underline hover:underline-offset-4"
                >
                  Help
                </Link>
                <span aria-hidden="true" className="text-border">
                  |
                </span>
                <Link
                  to="/legal/terms"
                  className="font-medium text-foreground transition-colors hover:text-[var(--sage)] hover:underline hover:underline-offset-4"
                >
                  Terms
                </Link>
                <span aria-hidden="true" className="text-border">
                  |
                </span>
                <Link
                  to="/auth/founder"
                  className="font-medium text-foreground transition-colors hover:text-[var(--sage)] hover:underline hover:underline-offset-4"
                >
                  Founder &amp; Company
                </Link>
              </nav>
            </footer>
          </div>
        </section>
      </div>
    </main>
  );
}
