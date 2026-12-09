import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { isHoldingOnboardingResults, useFlowController } from "@/lib/flow-controller";
import { currentPathWithSearch } from "@/lib/auth-redirect";
import { readFlowProgressCache } from "@/lib/flow-controller";
import { useOnlineStatus } from "@/hooks/use-online-status";

const ALLOWED_UNAUTH_PREFIXES = [
  "/auth",
  "/reset-password",
  "/legal",
  "/support",
  "/about",
  "/ai-founder",
  ...(import.meta.env.DEV ? ["/dev"] : []),
];

function isPublicPath(pathname: string) {
  return ALLOWED_UNAUTH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function ConsumerAccessGate({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const { state, user, access, isAdmin, retryProgress } = useFlowController();
  const isPublic = isPublicPath(pathname);
  const holdingResults = Boolean(
    pathname === "/onboarding" && user?.id && isHoldingOnboardingResults(user.id),
  );

  useEffect(() => {
    if (state === "loading" || state === "error" || !online) return;

    if (state === "unauthenticated") {
      if (!isPublic) {
        void navigate({
          to: "/auth",
          search: { redirect: currentPathWithSearch() },
          replace: true,
        });
      }
      return;
    }

    if (state === "onboarding_required") {
      void import("@/lib/billing-client").then((m) => m.preloadBillingSdk()).catch(() => undefined);
      if (pathname !== "/onboarding" && !isPublic) {
        void navigate({ to: "/onboarding", replace: true });
      }
    } else if (state === "paywall_required") {
      void import("@/lib/billing-client").then((m) => m.preloadBillingSdk()).catch(() => undefined);
      if (holdingResults) return;
      if (
        pathname !== "/premium" &&
        pathname !== "/premium-offer" &&
        pathname !== "/premium/complete" &&
        pathname !== "/phone" &&
        !isPublic
      ) {
        void navigate({ to: "/premium", replace: true });
      }
    } else if (state === "application_ready") {
      if (holdingResults) return;
      // Let the auth screen finish a saved post-login redirect instead of racing it home.
      if (pathname === "/auth" && new URLSearchParams(window.location.search).get("redirect")) {
        return;
      }
      if (pathname === "/auth" || pathname === "/onboarding") {
        void navigate({ to: "/", replace: true });
      }
    }
  }, [state, pathname, isPublic, isAdmin, online, holdingResults, navigate]);

  if (isPublic) return <>{children}</>;

  if (!online) {
    const cachedProgress = readFlowProgressCache(user?.id, { ignoreTtl: true });
    if (user && cachedProgress?.onboardingCompleted) {
      return <>{children}</>;
    }
    return (
      <main className="premium-gate" role="status">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">You’re offline</h1>
        <p className="mt-2 max-w-sm text-center text-sm text-muted-foreground">
          Your saved data is still on this device. Reconnect to finish loading your account.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90"
        >
          Try again
        </button>
      </main>
    );
  }

  if (state === "error") {
    return (
      <main className="premium-gate" role="alert">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Could not verify your account setup
        </h1>
        <p className="mt-2 max-w-sm text-center text-sm text-muted-foreground">
          Your saved progress is safe. Check your connection and try again.
        </p>
        <button
          type="button"
          onClick={() => void retryProgress()}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90"
        >
          Try again
        </button>
      </main>
    );
  }

  if (
    user &&
    !isAdmin &&
    (pathname === "/premium" ||
      pathname === "/premium-offer" ||
      pathname === "/premium/complete" ||
      pathname === "/phone") &&
    (state === "paywall_required" || state === "loading" || Boolean(access.error))
  ) {
    return <>{children}</>;
  }
  if (
    user &&
    !isAdmin &&
    pathname === "/onboarding" &&
    (state === "onboarding_required" || state === "loading" || holdingResults)
  ) {
    return <>{children}</>;
  }
  // While loading, render children immediately instead of a blocking status screen.
  if (state === "loading") {
    return <>{children}</>;
  }

  // Redirecting: show a lightweight status instead of a blank screen.
  if (state !== "application_ready" && !isPublic) {
    return (
      <main
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center"
      >
        <span
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
        />
        <p className="text-sm font-medium text-muted-foreground">Preparing your kitchen…</p>
      </main>
    );
  }

  return <>{children}</>;
}
