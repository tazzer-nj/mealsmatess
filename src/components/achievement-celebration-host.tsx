import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Share2, Sparkles, Trophy } from "lucide-react";
import { ChefMascot } from "@/components/chef-mascot";
import { AchievementShareModal } from "@/components/achievement-share-modal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSession } from "@/hooks/use-session";
import { ACHIEVEMENT_UNLOCKED_EVENT, type AchievementUnlockedDetail } from "@/lib/rewards-client";
import { REWARD_LEVELS, formatPoints, rewardLevelFor, type RewardAchievement } from "@/lib/rewards";

const LEVEL_MESSAGES: Record<
  string,
  { title: string; line: string; mood: "happy" | "excited" | "celebrating" }
> = {
  bronze: { title: "First spark!", line: "Your kitchen journey just lit up.", mood: "happy" },
  silver: {
    title: "Growing beautifully!",
    line: "Your consistency is starting to show.",
    mood: "excited",
  },
  gold: {
    title: "Skilled cook unlocked!",
    line: "That is a proper kitchen milestone.",
    mood: "celebrating",
  },
  platinum: {
    title: "Master Chef energy!",
    line: "Mia is genuinely impressed.",
    mood: "celebrating",
  },
  diamond: {
    title: "MealMate Legend!",
    line: "You are cooking at legend level now.",
    mood: "celebrating",
  },
};

export function AchievementCelebrationHost() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [queue, setQueue] = useState<RewardAchievement[]>([]);
  const [detail, setDetail] = useState<AchievementUnlockedDetail | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const current = queue[0] ?? null;

  useEffect(() => {
    function onUnlock(event: Event) {
      const payload = (event as CustomEvent<AchievementUnlockedDetail>).detail;
      if (!payload?.achievements?.length) return;
      setDetail(payload);
      setQueue((existing) => {
        const seen = new Set(existing.map((item) => item.code));
        return [...existing, ...payload.achievements.filter((item) => !seen.has(item.code))];
      });
    }
    window.addEventListener(ACHIEVEMENT_UNLOCKED_EVENT, onUnlock);
    return () => window.removeEventListener(ACHIEVEMENT_UNLOCKED_EVENT, onUnlock);
  }, []);

  if (!user || !current) return null;

  const tier = REWARD_LEVELS.find((level) => level.id === current.tier) ?? REWARD_LEVELS[0]!;
  const level = rewardLevelFor(detail?.totalXp ?? 0);
  const copy = LEVEL_MESSAGES[current.tier] ?? LEVEL_MESSAGES.bronze!;

  function close() {
    setQueue((existing) => existing.slice(1));
    if (queue.length <= 1) setDetail(null);
  }

  return (
    <>
      <Dialog open={Boolean(current)} onOpenChange={(open) => !open && close()}>
        <DialogContent
          className="max-w-md overflow-hidden rounded-[2rem] border-border bg-card p-0 text-foreground"
          style={{ borderColor: tier.color }}
        >
          <div className="relative overflow-hidden px-5 pb-5 pt-8 text-center sm:px-7">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-40 opacity-70"
              style={{
                background: `radial-gradient(circle at 50% 0%, ${tier.softColor}, transparent 72%)`,
              }}
              aria-hidden="true"
            />
            <div
              className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full border-4 bg-card text-4xl shadow-sm"
              style={{ borderColor: tier.color }}
            >
              {current.emoji}
            </div>
            <p
              className="relative mt-4 text-xs font-bold uppercase tracking-[0.2em]"
              style={{ color: tier.color }}
            >
              Achievement unlocked
            </p>
            <DialogTitle className="relative mt-1 font-display text-2xl">
              {current.title}
            </DialogTitle>
            <DialogDescription className="relative mt-1 text-sm text-muted-foreground">
              {current.description}
            </DialogDescription>

            <div className="relative mt-5 flex items-center justify-center gap-3">
              <ChefMascot mood={copy.mood} animate className="h-20 w-20" />
              <div className="text-left">
                <p className="font-semibold" style={{ color: tier.ink }}>
                  {copy.title}
                </p>
                <p className="text-xs text-muted-foreground">{copy.line}</p>
              </div>
            </div>

            <div className="relative mt-5 rounded-2xl bg-muted/60 px-4 py-3 text-left">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-primary">
                  <Trophy className="h-3.5 w-3.5" /> +{current.points} points
                </span>
                <span className="text-muted-foreground">
                  {level.name} · {formatPoints(detail?.totalXp ?? 0)} points
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-700"
                  style={{ width: `${level.progressPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {level.nextName
                  ? `${formatPoints(level.xpToNext)} points to ${level.nextName}`
                  : "You have reached the top reward level."}
              </p>
            </div>
          </div>

          <DialogFooter className="flex-col gap-2 border-t border-border bg-secondary/40 p-4 sm:flex-col">
            <Button className="w-full" onClick={() => setShareOpen(true)}>
              <Share2 className="mr-2 h-4 w-4" /> Share this achievement
            </Button>
            <div className="grid w-full grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  close();
                  void navigate({ to: "/rewards" });
                }}
              >
                View achievements <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
              <Button variant="ghost" onClick={close}>
                Keep cooking
              </Button>
            </div>
            <p className="inline-flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
              <Sparkles className="h-3 w-3" /> Saved to your rewards history
            </p>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AchievementShareModal open={shareOpen} onOpenChange={setShareOpen} achievement={current} />
    </>
  );
}
