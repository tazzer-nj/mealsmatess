import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Award,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flame,
  Sparkles,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { getRewardsHistory } from "@/lib/xp.functions";
import { formatRewardDate } from "@/lib/rewards";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/rewards_/history")({
  head: () => ({
    meta: [
      { title: "Rewards History | MealMate" },
      {
        name: "description",
        content: "See exactly where your MealMate reward points came from.",
      },
    ],
  }),
  component: RewardsHistoryPage,
});

const PAGE_SIZE = 25;

const KIND_ICON = {
  points: Sparkles,
  achievement: Award,
  challenge: Trophy,
  level: Flame,
  share: CalendarDays,
} as const;

function RewardsHistoryPage() {
  const { user } = useSession();
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ["rewards-history", page],
    queryFn: () => getRewardsHistory({ data: { limit: PAGE_SIZE, offset: page * PAGE_SIZE } }),
    enabled: !!user,
    staleTime: 30_000,
  });

  if (!user) return null;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 pb-28 text-foreground sm:px-6 sm:py-8">
      <header className="flex items-center gap-3">
        <Link
          to="/rewards"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card"
          aria-label="Back to rewards"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            Rewards centre
          </p>
          <h1 className="font-display text-2xl leading-tight sm:text-3xl">Rewards history</h1>
        </div>
      </header>

      <p className="text-sm text-muted-foreground">
        Every point, badge, challenge reward and level upgrade is listed here.
      </p>

      {query.isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      )}

      {query.isError && (
        <div className="rounded-2xl border border-border bg-card p-5 text-center">
          <p className="text-sm text-muted-foreground">Could not load your rewards history.</p>
          <Button className="mt-3" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {query.data && (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {query.data.items.map((item) => {
              const Icon = KIND_ICON[item.kind] ?? Sparkles;
              return (
                <li key={item.id} className="flex items-start gap-3 p-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="text-xs text-muted-foreground">{item.description}</p>
                    <p className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                      {formatRewardDate(item.createdAt)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
                      item.points > 0
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {item.points > 0 ? `+${item.points}` : "—"}
                  </span>
                </li>
              );
            })}
            {query.data.items.length === 0 && (
              <li className="p-6 text-center text-sm text-muted-foreground">
                No rewards yet. Cook a recipe or save one to start earning points.
              </li>
            )}
          </ul>

          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              <ChevronLeft className="mr-1 h-4 w-4" /> Previous
            </Button>
            <span className="text-xs text-muted-foreground">
              Page {page + 1} · {query.data.total} entries
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!query.data.hasMore}
              onClick={() => setPage((value) => value + 1)}
            >
              Next <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
