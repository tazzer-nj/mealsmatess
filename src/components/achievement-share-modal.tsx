import { useEffect, useRef, useState } from "react";
import chef from "@/assets/mealmate-chef.webp";
import { Download, Facebook, Instagram, Share2, Smartphone, Sparkles } from "lucide-react";
import { toast } from "sonner";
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
import { recordAchievementShare } from "@/lib/xp.functions";
import {
  REWARD_LEVELS,
  formatRewardDate,
  rewardLevelFor,
  type RewardAchievement,
} from "@/lib/rewards";
import { cn } from "@/lib/utils";

type ShareFormat = "story" | "post";

const FORMAT_SIZES: Record<ShareFormat, { width: number; height: number; label: string }> = {
  story: { width: 1080, height: 1920, label: "Story 1080 × 1920" },
  post: { width: 1080, height: 1080, label: "Post 1080 × 1080" },
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function drawCard(
  canvas: HTMLCanvasElement,
  achievement: RewardAchievement & { unlockedAt?: string | null },
  displayName: string,
  totalXp: number,
  format: ShareFormat,
) {
  const { width, height } = FORMAT_SIZES[format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const tier = REWARD_LEVELS.find((level) => level.id === achievement.tier) ?? REWARD_LEVELS[0]!;
  const level = rewardLevelFor(totalXp);
  const story = format === "story";
  const pad = story ? 88 : 72;
  const mascot = await loadImage(chef);

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, tier.ink);
  gradient.addColorStop(0.55, tier.color);
  gradient.addColorStop(1, "#1d2b22");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.18,
    height * 0.2,
    20,
    width * 0.18,
    height * 0.2,
    width * 0.7,
  );
  glow.addColorStop(0, "rgba(255,255,255,0.28)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 3;
  roundRect(ctx, pad * 0.55, pad * 0.55, width - pad * 1.1, height - pad * 1.1, 48);
  ctx.stroke();

  ctx.fillStyle = "#fffdf8";
  ctx.font = "800 30px system-ui, -apple-system, sans-serif";
  ctx.fillText("MEALMATE", pad, pad + 28);
  ctx.fillStyle = "rgba(255,253,248,0.72)";
  ctx.font = "500 20px system-ui, -apple-system, sans-serif";
  ctx.fillText("COOK CALMER EVERY WEEK", pad, pad + 62);

  const badgeSize = story ? 260 : 210;
  const badgeX = pad;
  const badgeY = story ? 230 : 190;
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.beginPath();
  ctx.arc(badgeX + badgeSize / 2, badgeY + badgeSize / 2, badgeSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.42)";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = `${story ? 126 : 104}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  ctx.fillText(achievement.emoji, badgeX + badgeSize / 2, badgeY + badgeSize * 0.68);
  ctx.textAlign = "left";

  const textX = badgeX + badgeSize + (story ? 48 : 36);
  const textWidth = width - textX - pad;
  ctx.fillStyle = "rgba(255,253,248,0.78)";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("ACHIEVEMENT UNLOCKED", textX, badgeY + 44);
  ctx.fillStyle = "#fffdf8";
  ctx.font = `800 ${story ? 62 : 50}px system-ui, -apple-system, sans-serif`;
  const titleLines = wrap(ctx, achievement.title, textWidth).slice(0, 2);
  let y = badgeY + (story ? 112 : 96);
  for (const line of titleLines) {
    ctx.fillText(line, textX, y);
    y += story ? 72 : 58;
  }

  const bodyY = badgeY + badgeSize + (story ? 54 : 36);
  ctx.fillStyle = "rgba(255,253,248,0.9)";
  ctx.font = `500 ${story ? 34 : 28}px system-ui, -apple-system, sans-serif`;
  let bodyYLine = bodyY;
  for (const line of wrap(ctx, achievement.description, width - pad * 2).slice(0, 3)) {
    ctx.fillText(line, pad, bodyYLine);
    bodyYLine += story ? 46 : 38;
  }

  const statsY = story ? bodyYLine + 36 : Math.max(bodyYLine + 24, height - 430);
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  roundRect(ctx, pad, statsY, width - pad * 2, story ? 150 : 120, 28);
  ctx.fill();
  ctx.fillStyle = "#fffdf8";
  ctx.font = `700 ${story ? 30 : 26}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(displayName || "MealMate cook", pad + 28, statsY + (story ? 58 : 48));
  ctx.fillStyle = "rgba(255,253,248,0.78)";
  ctx.font = `500 ${story ? 24 : 21}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(
    `+${achievement.points} points  ·  ${level.name} · ${level.label}`,
    pad + 28,
    statsY + (story ? 98 : 82),
  );
  ctx.fillText(
    formatRewardDate(achievement.unlockedAt ?? new Date().toISOString()),
    pad + 28,
    statsY + (story ? 132 : 108),
  );

  if (mascot) {
    const mascotSize = story ? 330 : 250;
    const mascotX = width - mascotSize - pad * 0.4;
    const mascotY = height - mascotSize - (story ? 160 : 60);
    ctx.save();
    ctx.beginPath();
    ctx.arc(mascotX + mascotSize / 2, mascotY + mascotSize / 2, mascotSize / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(mascot, mascotX, mascotY, mascotSize, mascotSize);
    ctx.restore();
  }

  ctx.fillStyle = "rgba(255,253,248,0.68)";
  ctx.font = `500 ${story ? 22 : 19}px system-ui, -apple-system, sans-serif`;
  ctx.fillText("mealsmates.site", pad, height - pad * 0.55);
  ctx.textAlign = "right";
  ctx.fillText("Mia is proud of you", width - pad, height - pad * 0.55);
  ctx.textAlign = "left";
}

export function AchievementShareModal({
  open,
  onOpenChange,
  achievement,
  totalXp = 0,
  onShared,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  achievement: (RewardAchievement & { unlockedAt?: string | null }) | null;
  totalXp?: number;
  onShared?: (achievement: RewardAchievement) => void;
}) {
  const { user } = useSession();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !achievement || !canvasRef.current) return;
    void drawCard(
      canvasRef.current,
      achievement,
      user?.displayName || user?.email?.split("@")[0] || "MealMate cook",
      totalXp,
      format,
    );
  }, [open, achievement, format, totalXp, user?.displayName, user?.email]);

  if (!achievement) return null;

  const level = rewardLevelFor(totalXp);
  const shareText = `${achievement.title} unlocked on MealMate ${achievement.emoji} +${achievement.points} points — ${achievement.description}`;

  async function record(channel: string) {
    if (!achievement) return;
    try {
      await recordAchievementShare({
        data: { code: achievement.code, channel, size: FORMAT_SIZES[format].label },
      });
      onShared?.(achievement);
    } catch {
      /* Sharing still works if analytics persistence fails. */
    }
  }

  function downloadImage(channel = "download") {
    if (!canvasRef.current) return false;
    const url = canvasRef.current.toDataURL("image/png");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `mealmate-${achievement?.code ?? "achievement"}-${format}.png`;
    anchor.click();
    void record(channel);
    return true;
  }

  async function nativeShare() {
    if (!canvasRef.current) return;
    setBusy(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((value) => resolve(value), "image/png"),
      );
      if (blob && typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const file = new File([blob], `mealmate-${achievement?.code ?? "achievement"}.png`, {
          type: "image/png",
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: achievement?.title, text: shareText, files: [file] });
          await record("native_file");
          return;
        }
        await navigator.share({ title: achievement?.title, text: shareText });
        await record("native_text");
        return;
      }
      downloadImage("native_fallback_download");
      toast.success("Image saved — share it from your gallery.");
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") {
        downloadImage("native_error_download");
        toast.success("Image saved — share it from your gallery.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function shareTo(channel: "whatsapp" | "instagram" | "tiktok" | "facebook") {
    if (!achievement) return;
    downloadImage(channel);
    if (channel === "whatsapp") {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener");
      toast.success("Image saved — attach it in WhatsApp.");
      return;
    }
    if (channel === "facebook") {
      window.open(
        `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://mealsmates.site")}&quote=${encodeURIComponent(shareText)}`,
        "_blank",
        "noopener",
      );
      toast.success("Image saved — attach it to your Facebook post.");
      return;
    }
    toast.success(
      `Image saved. Open ${channel === "instagram" ? "Instagram" : "TikTok"} and attach it to your story.`,
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto rounded-3xl border-border bg-card p-4 text-foreground sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Share your achievement</DialogTitle>
          <DialogDescription>
            A designed MealMate card with your badge, level and Mia.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2" role="tablist" aria-label="Share image size">
          {(["story", "post"] as ShareFormat[]).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={format === value}
              onClick={() => setFormat(value)}
              className={cn(
                "min-h-10 flex-1 rounded-xl border px-3 text-xs font-semibold transition-colors",
                format === value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-secondary text-muted-foreground",
              )}
            >
              {FORMAT_SIZES[value].label}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-muted">
          <canvas
            ref={canvasRef}
            className="block h-auto w-full"
            aria-label="Achievement share card preview"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <span>
            {level.name} level card · {achievement.points} points
          </span>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <div className="grid w-full grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={() => downloadImage("download")}>
              <Download className="mr-2 h-4 w-4" /> Save image
            </Button>
            <Button type="button" disabled={busy} onClick={() => void nativeShare()}>
              <Share2 className="mr-2 h-4 w-4" /> Share
            </Button>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void shareTo("whatsapp")}
            >
              WhatsApp
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void shareTo("instagram")}
            >
              <Instagram className="mr-1.5 h-3.5 w-3.5" /> Instagram
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void shareTo("tiktok")}
            >
              <Smartphone className="mr-1.5 h-3.5 w-3.5" /> TikTok
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void shareTo("facebook")}
            >
              <Facebook className="mr-1.5 h-3.5 w-3.5" /> Facebook
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
