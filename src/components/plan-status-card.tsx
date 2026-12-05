import { Link } from "@tanstack/react-router";
import { Crown, Check, Zap } from "lucide-react";
import { usePremium } from "@/hooks/use-premium";
import { useSession } from "@/hooks/use-session";
import { readLocalFreeMode } from "@/lib/freemium";

const PREMIUM_PERKS = [
  "Up to 100 Mia conversations & recipes a day (fair use)",
  "Unlimited saved favourites",
  "Unlimited weekly meal plans",
  "Advanced personalised meal suggestions",
  "Auto grocery lists from your plan",
  "Ingredient substitutions & cooking mode",
  "Advanced nutrition tracking",
  "Premium themes · No ads",
];

export function PlanStatusCard() {
  const { user } = useSession();
  const { isPremium, tier, trialActive, entitlement } = usePremium();
  const isFreeMode = Boolean(user && !isPremium && readLocalFreeMode(user.id));

  if (!user) {
    return (
      <Link
        to="/auth"
        className="flex items-center justify-between rounded-3xl border border-border bg-card p-4 shadow-sm"
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Not signed in
          </p>
          <p className="mt-0.5 font-display text-lg">Sign in to track your usage</p>
        </div>
        <span className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
          Sign in
        </span>
      </Link>
    );
  }

  if (isPremium) {
    return (
      <Link
        to="/premium"
        search={{ manage: "1" }}
        className="relative block overflow-hidden rounded-3xl border border-primary-foreground/15 bg-gradient-to-br from-primary via-primary/90 to-primary/75 p-5 text-primary-foreground shadow-lg shadow-primary/20 transition-transform hover:scale-[1.005]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest backdrop-blur">
              <Crown className="h-3 w-3" /> Premium {tier} {trialActive ? "· trial" : ""}
            </span>
            <h3 className="mt-2 font-display text-2xl font-bold leading-tight">
              Unlimited everything
            </h3>
            <p className="mt-1 text-xs text-primary-foreground/85">
              {entitlement?.periodEnd
                ? `Renews ${new Date(entitlement.periodEnd).toLocaleDateString()}`
                : "Active access"}{" "}
              · Tap to manage subscription
            </p>
          </div>
          <Zap className="h-6 w-6 shrink-0 text-primary-foreground/75" />
        </div>
        <ul className="mt-4 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {PREMIUM_PERKS.slice(0, 3).map((p) => (
            <li key={p} className="flex items-center gap-1.5 text-xs text-primary-foreground/95">
              <Check className="h-3 w-3 shrink-0" /> {p}
            </li>
          ))}
        </ul>
      </Link>
    );
  }

  if (isFreeMode) {
    return (
      <Link
        to="/premium"
        className="flex items-center justify-between gap-3 rounded-3xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/40"
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            MealMate Free
          </p>
          <p className="mt-0.5 font-display text-xl leading-tight text-foreground">
            3 Mia messages + 2 recipes daily
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
          Start 7-day trial
        </span>
      </Link>
    );
  }

  return (
    <Link
      to="/premium"
      className="flex items-center justify-between rounded-3xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/40"
    >
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Subscription needed
        </p>
        <p className="mt-0.5 font-display text-xl leading-tight text-foreground">
          Unlock MealMate Premium
        </p>
      </div>
      <span className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
        View plans
      </span>
    </Link>
  );
}
