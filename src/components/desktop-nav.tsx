import { Link, useRouterState } from "@tanstack/react-router";
import { Home, UtensilsCrossed, CalendarDays, UserRound, Sparkles } from "lucide-react";
import { ChefMascot } from "@/components/chef-mascot";
import { MealMateLogo } from "@/components/mealmate-logo";
import { useSession } from "@/hooks/use-session";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", icon: Home, label: "Home" },
  { to: "/restaurants", icon: UtensilsCrossed, label: "Dining" },
  { to: "/chat", icon: Sparkles, label: "Mia" },
  { to: "/planner", icon: CalendarDays, label: "Planner" },
  { to: "/profile", icon: UserRound, label: "Profile" },
] as const;

function isActive(pathname: string, to: string) {
  return to === "/" ? pathname === "/" : pathname.startsWith(to);
}

/** Desktop navigation rail — the mobile layout is never simply stretched. */
export function DesktopNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useSession();
  const initial = (user?.displayName ?? user?.email ?? "M").slice(0, 1).toUpperCase();

  return (
    <aside
      className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-border bg-card/80 px-4 py-6 backdrop-blur-xl lg:flex"
      aria-label="Primary"
    >
      <Link to="/" className="mb-7 flex items-center gap-2.5 px-2" aria-label="MealMate home">
        <MealMateLogo imageClassName="size-8 rounded-lg object-contain" />
      </Link>

      <nav className="flex flex-col gap-1">
        {TABS.map((tab) => {
          const active = isActive(pathname, tab.to);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                active
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              )}
            >
              {tab.to === "/chat" ? (
                <span aria-hidden="true">
                  <ChefMascot className="size-[19px]" />
                </span>
              ) : (
                <tab.icon aria-hidden="true" className="size-[19px]" strokeWidth={1.6} />
              )}
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex items-center gap-3 rounded-xl border border-border bg-card p-3">
        {user?.photoURL ? (
          <img
            src={user.photoURL}
            alt={user.displayName ?? "Avatar"}
            className="size-9 rounded-full object-cover shrink-0"
          />
        ) : (
          <span className="mm-avatar size-9 text-[13px]">{initial}</span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">
            {user?.displayName ?? "Your account"}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {user?.email ?? "Not signed in"}
          </span>
        </span>
      </div>
    </aside>
  );
}
