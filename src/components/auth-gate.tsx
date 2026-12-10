import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useSession, signOutUnified } from "@/hooks/use-session";
import { toast } from "sonner";

import { currentPathWithSearch, sanitizeAuthRedirect } from "@/lib/auth-redirect";

// MealMate entry: auth → onboarding → paywall → app.
// Only these routes are reachable without a signed-in, verified user.
const PUBLIC_PREFIXES = [
  "/auth",
  "/reset-password",
  "/legal",
  "/about",
  "/support",
  "/ai-founder",
  ...(import.meta.env.DEV ? ["/dev"] : []),
];

// Inactive sessions are signed out after this window.
const INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes

export function AuthGate({
  children,
  publicHome = false,
}: {
  children: ReactNode;
  publicHome?: boolean;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, loading } = useSession();
  const navigate = useNavigate();

  const isPublic =
    publicHome || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const needsAccount = !isPublic;

  // Inactivity timeout: sign out after N minutes of no interaction.
  useEffect(() => {
    if (!user) return;
    let lastActivity = Date.now();
    const bump = () => {
      lastActivity = Date.now();
    };
    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "keydown",
      "click",
      "touchstart",
      "scroll",
    ];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true, capture: true }));
    const iv = window.setInterval(async () => {
      if (Date.now() - lastActivity > INACTIVITY_MS) {
        window.clearInterval(iv);
        events.forEach((e) => window.removeEventListener(e, bump, { capture: true }));
        await signOutUnified();
        toast.message("Signed out due to inactivity.");
        const redirect = sanitizeAuthRedirect(currentPathWithSearch());
        navigate({
          to: "/auth",
          search: redirect ? { redirect } : undefined,
          replace: true,
        });
      }
    }, 60 * 1000);
    return () => {
      window.clearInterval(iv);
      events.forEach((e) => window.removeEventListener(e, bump, { capture: true }));
    };
  }, [user, navigate]);

  if (!needsAccount) return <>{children}</>;

  if (!user) {
    // The server cannot know the Firebase session, so render the same neutral
    // shell the client uses until auth resolves. Rendering protected children
    // here caused hydration mismatches on deep links.
    if (loading) return <AuthLoading />;
    return <RedirectToAuth />;
  }

  // Email verification is encouraged in Settings but must not block the
  // authentication -> onboarding -> paywall -> free-tier entry flow.
  return <>{children}</>;
}

function AuthLoading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium text-muted-foreground">Loading your kitchen…</p>
    </main>
  );
}

function RedirectToAuth() {
  const navigate = useNavigate();
  useEffect(() => {
    const redirect = sanitizeAuthRedirect(currentPathWithSearch());
    void navigate({
      to: "/auth",
      search: redirect ? { redirect } : undefined,
      replace: true,
    });
  }, [navigate]);
  return (
    <main className="flex flex-1 items-center justify-center py-24">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </main>
  );
}
