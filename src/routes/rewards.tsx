import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Flame,
  Gift,
  History,
  Lock,
  Share2,
  Sparkles,
  Target,
  Trophy,
  UtensilsCrossed,
} from "lucide-react";
import { AchievementShareModal } from "@/components/achievement-share-modal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { useSession } from "@/hooks/use-session";
import { claimElite, getGamification, getRewardsHistory } from "@/lib/xp.functions";
import {
  ACHIEVEMENT_CATEGORIES,
  REWARD_LEVELS,
  formatPoints,
  formatRewardDate,
  getClientTimeZone,
  localDateKey,
  type AchievementCategory,
  type RewardAchievement,
} from "@/lib/rewards";
import { cn } from "@/lib/utils";
import { withTimeout } from "@/lib/async-timeout";

export const Route = createFileRoute("/rewards")({
  head: () => ({
    meta: [
      { title: "Rewards & Achievements | MealMate" },
      {
        name: "description",
        content:
          "Track your MealMate reward points, levels, cooking streaks, achievements, daily challenges and shareable badges.",
      },
    ],
  }),
  component: RewardsPage,
});

type AchievementWithProgress = RewardAchievement & {
  unlockedAt?: string | null;
  progress?: number;
  progressValue?: number;
  progressTarget?: number;
  unlocked?: boolean;
};

type ChallengeView = {
  code: string;
  title: string;
  description: string;
  kind: "daily" | "weekly";
  goal: number;
  xpReward: number;
  emoji: string;
  progress: number;
  completedAt?: string | null;
  expiresOn: string;
};

function RewardsPage() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<"all" | AchievementCategory>("all");
  const [selected, setSelected] = useState<RewardAchievement | null>(null);
  const claim = useMutation({
    mutationFn: () => claimElite(),
    onSuccess: (result) => {
      toast.success("Elite reward claimed", {
        description: `Premium is active until ${new Date(result.premiumUntil).toLocaleDateString()}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["gamification"] });
      void queryClient.invalidateQueries({ queryKey: ["entitlement"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not claim yet"),
  });

  const dashboard = useQuery({
    queryKey: ["gamification", "rewards"],
    queryFn: () =>
      withTimeout(
        getGamification({ data: { timeZone: getClientTimeZone() } }),
        15_000,
        "Rewards took too long to load. Please try again.",
      ),
    enabled: !!user,
    staleTime: 30_000,
    retry: false,
  });
  const history = useQuery({
    queryKey: ["rewards-history", 8],
    queryFn: () =>
      withTimeout(
        getRewardsHistory({ data: { limit: 8 } }),
        15_000,
        "Reward history took too long to load.",
      ),
    enabled: !!user,
    staleTime: 30_000,
    retry: false,
  });

  const data = dashboard.data;
  const achievements = useMemo(
    () => (data?.achievements ?? []) as AchievementWithProgress[],
    [data?.achievements],
  );
  const unlocked = useMemo(
    () => achievements.filter((achievement) => achievement.unlocked),
    [achievements],
  );
  const recentUnlocked = useMemo(
    () =>
      [...unlocked]
        .filter((achievement) => achievement.unlockedAt)
        .sort((a, b) => String(b.unlockedAt).localeCompare(String(a.unlockedAt)))
        .slice(0, 4),
    [unlocked],
  );
  const filteredAchievements = useMemo(
    () =>
      category === "all"
        ? achievements
        : achievements.filter((achievement) => achievement.category === category),
    [achievements, category],
  );
  const completion = achievements.length
    ? Math.round((unlocked.length / achievements.length) * 100)
    : 0;
  const challenges = (data?.challenges ?? []) as ChallengeView[];
  const level = data?.level;
  const activeDays = new Set(data?.activityDays ?? []);

  if (!user) return null;

  if (dashboard.isLoading) {
    return (
      <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
        <p className="text-sm font-medium text-muted-foreground" role="status">
          Loading your rewards…
        </p>
        <Skeleton className="h-44 w-full rounded-3xl" />
        <Skeleton className="h-64 w-full rounded-3xl" />
      </main>
    );
  }

  if (dashboard.isError || !data || !level) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-10">
        <div className="rounded-3xl border border-border bg-card p-6 text-center">
          <Trophy className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 font-display text-2xl">Rewards are taking a breather</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            We could not load your rewards right now. Your points and badges are safe.
          </p>
          <Button className="mt-4" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </div>
      </main>
    );
  }

  const stats = [
    { icon: Flame, label: "Current streak", value: `${data.currentStreak} days` },
    { icon: UtensilsCrossed, label: "Recipes cooked", value: String(data.metrics.recipesCooked) },
    { icon: Trophy, label: "Achievements", value: `${unlocked.length}/${achievements.length}` },
    {
      icon: Target,
      label: "Challenges done",
      value: String(challenges.filter((challenge) => challenge.completedAt).length),
    },
  ];

  return (
    <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 pb-28 text-foreground sm:px-6 sm:py-8">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/settings"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-foreground"
            aria-label="Back to settings"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
              Rewards centre
            </p>
            <h1 className="font-display text-2xl leading-tight sm:text-3xl">
              Your kitchen journey
            </h1>
          </div>
        </div>
        <Link
          to="/rewards/history"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold"
        >
          <History className="h-4 w-4" /> History
        </Link>
      </header>

      <section
        className="relative overflow-hidden rounded-3xl border border-border p-5 shadow-sm"
        style={{ backgroundColor: level.softColor }}
      >
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <span
              className="text-xs font-bold uppercase tracking-[0.18em]"
              style={{ color: level.ink }}
            >
              {level.name} · {level.label}
            </span>
            <p className="mt-1 font-display text-4xl leading-none" style={{ color: level.ink }}>
              {formatPoints(data.totalXp)}{" "}
              <span className="font-sans text-base font-semibold">points</span>
            </p>
            <p className="mt-1 text-xs" style={{ color: level.ink }}>
              {level.nextName
                ? `${formatPoints(level.xpToNext)} points to ${level.nextName} · ${level.nextLabel}`
                : "Top reward level reached. Keep cooking for the Diamond legacy."}
            </p>
          </div>
          <div
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/65 text-3xl shadow-sm"
            aria-hidden="true"
          >
            {level.emoji}
          </div>
        </div>
        <div className="relative mt-4 h-2.5 overflow-hidden rounded-full bg-white/55">
          <div
            className="h-full rounded-full bg-primary transition-all duration-700"
            style={{ width: `${level.progressPercent}%` }}
          />
        </div>
        <div
          className="relative mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold"
          style={{ color: level.ink }}
        >
          <span className="rounded-full bg-white/60 px-2.5 py-1">
            {completion}% collection complete
          </span>
          <span className="rounded-full bg-white/60 px-2.5 py-1">
            {data.longestStreak}-day best streak
          </span>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Reward statistics">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-3">
            <stat.icon className="h-4 w-4 text-primary" aria-hidden="true" />
            <p className="mt-2 font-display text-xl leading-none">{stat.value}</p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {stat.label}
            </p>
          </div>
        ))}
      </section>

      {data.eliteRewardAvailable && (
        <section className="flex items-center gap-3 rounded-3xl border border-border bg-gradient-to-r from-ember/15 via-primary/10 to-ember/15 p-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-ember">
            <Gift className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Elite reward unlocked</p>
            <p className="text-[11px] text-muted-foreground">
              50,000 points earns 30 days of Premium, once ever.
            </p>
          </div>
          <Button
            size="sm"
            className="shrink-0"
            disabled={claim.isPending}
            onClick={() => claim.mutate()}
          >
            {claim.isPending ? "Claiming…" : "Claim"}
          </Button>
        </section>
      )}

      {recentUnlocked.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
              Recently unlocked
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] text-primary">
              <Sparkles className="h-3 w-3" /> Keep going
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {recentUnlocked.map((achievement) => (
              <button
                key={achievement.code}
                type="button"
                onClick={() => setSelected(achievement)}
                className="rounded-2xl border border-border bg-card p-3 text-left transition-transform active:scale-[0.98]"
              >
                <span className="text-2xl" aria-hidden="true">
                  {achievement.emoji}
                </span>
                <p className="mt-1.5 truncate text-xs font-semibold">{achievement.title}</p>
                <p className="text-[10px] text-muted-foreground">
                  {formatRewardDate(achievement.unlockedAt)}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="achievements-heading">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="achievements-heading" className="font-display text-2xl">
              Achievement collection
            </h2>
            <p className="text-xs text-muted-foreground">
              Unlocked automatically when the real requirements are met.
            </p>
          </div>
          <span className="text-xs font-semibold text-primary">
            {unlocked.length} of {achievements.length}
          </span>
        </div>
        <div
          className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Achievement categories"
        >
          <button
            type="button"
            role="tab"
            aria-selected={category === "all"}
            onClick={() => setCategory("all")}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold",
              category === "all"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground",
            )}
          >
            All
          </button>
          {ACHIEVEMENT_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={category === item.id}
              onClick={() => setCategory(item.id)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold",
                category === item.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground",
              )}
            >
              {item.emoji} {item.label}
            </button>
          ))}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {filteredAchievements.map((achievement) => {
            const tier =
              REWARD_LEVELS.find((item) => item.id === achievement.tier) ?? REWARD_LEVELS[0]!;
            const isUnlocked = Boolean(achievement.unlocked);
            return (
              <article
                key={achievement.code}
                className={cn(
                  "relative overflow-hidden rounded-2xl border bg-card p-3.5",
                  isUnlocked ? "border-border" : "border-dashed border-border/80",
                )}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl",
                      !isUnlocked && "grayscale",
                    )}
                    style={{ backgroundColor: tier.softColor }}
                    aria-hidden="true"
                  >
                    {achievement.emoji}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold">{achievement.title}</h3>
                      {isUnlocked ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-primary"
                          aria-label="Unlocked"
                        />
                      ) : (
                        <Lock
                          className="h-4 w-4 shrink-0 text-muted-foreground/60"
                          aria-label="Locked"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                      {achievement.description}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                  <span>{formatPoints(achievement.points)} points</span>
                  <span>
                    {isUnlocked
                      ? `Unlocked ${formatRewardDate(achievement.unlockedAt)}`
                      : `${achievement.progressValue ?? 0}/${achievement.progressTarget ?? achievement.target}`}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      isUnlocked ? "bg-primary" : "bg-muted-foreground/30",
                    )}
                    style={{ width: `${isUnlocked ? 100 : (achievement.progress ?? 0)}%` }}
                  />
                </div>
                {isUnlocked && (
                  <button
                    type="button"
                    onClick={() => setSelected(achievement)}
                    className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-[11px] font-semibold text-foreground"
                  >
                    <Share2 className="h-3.5 w-3.5" /> Share badge
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="challenges-heading">
        <div className="mb-3">
          <h2 id="challenges-heading" className="font-display text-2xl">
            Daily &amp; weekly challenges
          </h2>
          <p className="text-xs text-muted-foreground">
            Challenges reset in your local timezone. Rewards are claimed automatically once
            complete.
          </p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {challenges.map((challenge) => {
            const done = Boolean(challenge.completedAt);
            const percent = Math.min(
              100,
              Math.round((challenge.progress / Math.max(1, challenge.goal)) * 100),
            );
            return (
              <article
                key={challenge.code}
                className="rounded-2xl border border-border bg-card p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl" aria-hidden="true">
                      {challenge.emoji}
                    </span>
                    <div>
                      <p className="text-xs font-semibold">{challenge.title}</p>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {challenge.kind} · {challenge.xpReward} points
                      </p>
                    </div>
                  </div>
                  {done ? (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                      Done
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      Ends {formatRewardDate(challenge.expiresOn)}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">{challenge.description}</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                    {Math.min(challenge.progress, challenge.goal)}/{challenge.goal}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="streak-heading"
        className="rounded-3xl border border-border bg-card p-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 id="streak-heading" className="font-display text-xl">
              Cooking streak
            </h2>
            <p className="text-xs text-muted-foreground">Last 28 days of real cooking activity.</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-ember/15 px-2.5 py-1 text-xs font-bold text-ember">
            <Flame className="h-3.5 w-3.5" /> {data.currentStreak} days
          </span>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5">
          {Array.from({ length: 28 }).map((_, index) => {
            const date = new Date();
            date.setDate(date.getDate() - (27 - index));
            const key = localDateKey(date);
            const active = activeDays.has(key);
            return (
              <div
                key={key}
                title={key}
                className={cn(
                  "aspect-square rounded-md border text-[9px]",
                  active ? "border-primary bg-primary/80" : "border-border bg-muted/40",
                )}
              />
            );
          })}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Best streak: {data.longestStreak} days · Only completed cooking actions count.
        </p>
      </section>

      <section className="rounded-3xl border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">Rewards history</h2>
          <Link
            to="/rewards/history"
            className="inline-flex items-center text-xs font-semibold text-primary"
          >
            See all <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <ul className="mt-2 divide-y divide-border">
          {(history.data?.items ?? []).slice(0, 5).map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{item.title}</p>
                <p className="text-[10px] text-muted-foreground">
                  {formatRewardDate(item.createdAt)}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 text-xs font-bold tabular-nums",
                  item.points > 0 ? "text-primary" : "text-muted-foreground",
                )}
              >
                {item.points > 0 ? `+${item.points}` : "—"}
              </span>
            </li>
          ))}
          {!history.data?.items?.length && (
            <li className="py-3 text-xs text-muted-foreground">
              Your points history will appear here after your first cooking activity.
            </li>
          )}
        </ul>
      </section>

      <AchievementShareModal
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
        achievement={selected}
        totalXp={data.totalXp}
      />
    </main>
  );
}
