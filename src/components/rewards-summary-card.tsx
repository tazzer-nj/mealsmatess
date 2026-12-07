import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Flame, Sparkles, Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { getGamification } from "@/lib/xp.functions";
import { formatPoints, getClientTimeZone } from "@/lib/rewards";

export function RewardsSummaryCard() {
  const { user } = useSession();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["gamification", "settings"],
    queryFn: () => getGamification({ data: { timeZone: getClientTimeZone() } }),
    enabled: !!user,
    staleTime: 30_000,
  });

  if (!user) return null;

  if (isError) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">Rewards are taking a breather</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Your points are safe. Try loading the Rewards Centre again.
        </p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex min-h-9 items-center rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground"
          >
            Try again
          </button>
          <Link
            to="/rewards"
            className="inline-flex min-h-9 items-center rounded-xl border border-border bg-secondary px-3 text-xs font-semibold"
          >
            Open Rewards Centre
          </Link>
        </div>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </div>
    );
  }

  const unlocked = data.achievements.filter((achievement) => achievement.unlocked).length;
  const completion = data.achievements.length
    ? Math.round((unlocked / data.achievements.length) * 100)
    : 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl"
              style={{ backgroundColor: data.level.softColor }}
              aria-hidden="true"
            >
              {data.level.emoji}
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {data.level.name} · {data.level.label}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatPoints(data.totalXp)} points · {completion}% of achievements
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">
            <Flame className="h-3 w-3" /> {data.currentStreak}
          </span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-700"
            style={{ width: `${data.level.progressPercent}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{unlocked} achievements unlocked</span>
          <span>{data.metrics.recipesCooked} recipes cooked</span>
        </div>
      </div>
      <Link
        to="/rewards"
        className="flex min-h-12 items-center justify-between border-t border-border bg-secondary/50 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-secondary sm:px-5"
      >
        <span className="inline-flex items-center gap-2">
          <Trophy className="h-4 w-4 text-primary" /> Open Rewards Centre
        </span>
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
      </Link>
      <p className="flex items-center gap-1.5 border-t border-border px-4 py-2 text-[10px] text-muted-foreground sm:px-5">
        <Sparkles className="h-3 w-3 text-primary" /> Achievements unlock from real cooking
        activity.
      </p>
    </div>
  );
}
