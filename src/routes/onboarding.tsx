import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { OnboardingExperience } from "@/components/onboarding-experience";
import { useSession } from "@/hooks/use-session";

import { isHardcodedAdminEmail } from "@/lib/admin-emails";
import { authRedirectSearch } from "@/lib/auth-redirect";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Personalize MealMate | Onboarding" }] }),
  component: OnboardingPage,
});

function OnboardingPage() {
  const { user, loading } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      void navigate({ to: "/auth", search: authRedirectSearch(), replace: true });
    } else if (user.emailVerified === true && isHardcodedAdminEmail(user.email)) {
      void navigate({ to: "/", replace: true });
    }
  }, [user, loading, navigate]);

  if (loading || !user) {
    return (
      <main className="meal-onboard" aria-busy="true">
        <div className="meal-onboard-loading" role="status" aria-live="polite">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-[#9caeff]" />
          <p>Mia is setting the table…</p>
        </div>
      </main>
    );
  }

  return (
    <OnboardingExperience key={user.id} userId={user.id} userDisplayName={user.displayName ?? ""} />
  );
}
