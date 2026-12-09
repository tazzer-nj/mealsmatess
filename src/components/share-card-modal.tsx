import { useEffect, useRef, useState } from "react";
import { Copy, Download, Share2 } from "lucide-react";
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
import { dispatchAnalyticsEvent } from "@/lib/analytics-events";
import { useSession } from "@/hooks/use-session";

export type ShareCardPayload =
  | {
      kind: "recipe";
      title: string;
      subtitle?: string | null;
      meta: string[];
      highlight?: string | null;
      shareUrl?: string;
    }
  | {
      kind: "weekly_plan";
      title: string;
      weekLabel: string;
      plannedCount: number;
      completedCount: number;
      goalTarget: number;
      meals: string[];
      shareUrl?: string;
    }
  | {
      kind: "achievement";
      title: string;
      levelName: string;
      xp: number;
      streak: number;
      identityHabit?: string | null;
      unlockedBadges: string[];
      shareUrl?: string;
    };

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawShareCardCanvas(canvas: HTMLCanvasElement, payload: ShareCardPayload) {
  const width = 1080;
  const height = 1350;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#20342a");
  grad.addColorStop(0.62, "#2d513b");
  grad.addColorStop(1, "#3f6b4f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(247, 226, 209, 0.42)";
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, width - 80, height - 80);

  ctx.fillStyle = "#f7e2d1";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("MEALMATE", 84, 112);

  ctx.fillStyle = "#c9d3c8";
  ctx.font = "500 24px system-ui, -apple-system, sans-serif";
  const kindLabel =
    payload.kind === "recipe"
      ? "Recipe Discovery"
      : payload.kind === "weekly_plan"
        ? `Weekly Plan · ${payload.weekLabel}`
        : `Cooking Progress · ${payload.levelName}`;
  ctx.fillText(kindLabel, 84, 152);

  ctx.fillStyle = "#fffdf8";
  ctx.font = "700 70px system-ui, -apple-system, sans-serif";
  const titleLines = wrapLines(ctx, payload.title, width - 168).slice(0, 3);
  let y = 310;
  for (const line of titleLines) {
    ctx.fillText(line, 84, y);
    y += 84;
  }

  ctx.fillStyle = "#d9e2d7";
  ctx.font = "400 34px system-ui, -apple-system, sans-serif";
  y += 28;

  if (payload.kind === "recipe") {
    if (payload.subtitle) {
      for (const line of wrapLines(ctx, payload.subtitle, width - 168).slice(0, 3)) {
        ctx.fillText(line, 84, y);
        y += 48;
      }
      y += 24;
    }
    ctx.fillStyle = "#e8efe6";
    ctx.font = "600 31px system-ui, -apple-system, sans-serif";
    ctx.fillText(payload.meta.filter(Boolean).join("  ·  "), 84, y + 18);
  } else if (payload.kind === "weekly_plan") {
    ctx.fillStyle = "#e8efe6";
    ctx.font = "600 34px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `${payload.completedCount} of ${payload.goalTarget} weekly meals cooked · ${payload.plannedCount} planned`,
      84,
      y,
    );
    y += 68;
    ctx.fillStyle = "#d9e2d7";
    ctx.font = "400 30px system-ui, -apple-system, sans-serif";
    for (const meal of payload.meals.slice(0, 6)) {
      ctx.fillText(`• ${meal}`, 84, y);
      y += 46;
    }
  } else {
    ctx.fillStyle = "#e8efe6";
    ctx.font = "600 40px system-ui, -apple-system, sans-serif";
    ctx.fillText(`${payload.xp.toLocaleString()} XP  ·  ${payload.streak}-day rhythm`, 84, y);
    y += 80;
    if (payload.identityHabit) {
      ctx.fillStyle = "#f2c9a8";
      ctx.font = "500 34px system-ui, -apple-system, sans-serif";
      for (const line of wrapLines(ctx, `“${payload.identityHabit}”`, width - 168).slice(0, 2)) {
        ctx.fillText(line, 84, y);
        y += 48;
      }
      y += 16;
    }
    if (payload.unlockedBadges.length > 0) {
      ctx.fillStyle = "#d9e2d7";
      ctx.font = "400 28px system-ui, -apple-system, sans-serif";
      for (const line of wrapLines(
        ctx,
        `Milestones: ${payload.unlockedBadges.slice(0, 5).join(" · ")}`,
        width - 168,
      ).slice(0, 3)) {
        ctx.fillText(line, 84, y);
        y += 40;
      }
    }
  }

  ctx.fillStyle = "#c9d3c8";
  ctx.font = "500 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("mealsmates.site · Cook calmer every week", 84, height - 80);
}

export function ShareCardModal({
  open,
  onOpenChange,
  payload,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  payload: ShareCardPayload | null;
}) {
  const { user } = useSession();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !payload || !canvasRef.current) return;
    drawShareCardCanvas(canvasRef.current, payload);
  }, [open, payload]);

  if (!payload) return null;

  const summaryText =
    payload.kind === "recipe"
      ? `${payload.title} (${payload.meta.filter(Boolean).join(" · ")}) on MealMate`
      : payload.kind === "weekly_plan"
        ? `My MealMate Week (${payload.weekLabel}): ${payload.completedCount}/${payload.goalTarget} home-cooked meals completed`
        : `${payload.title} on MealMate — ${payload.levelName} (${payload.xp.toLocaleString()} XP)`;

  function emitShared(channel: string) {
    if (!user?.id) return;
    void dispatchAnalyticsEvent({
      userId: user.id,
      eventName: "share_card_created",
      metadata: { kind: payload?.kind ?? "unknown", channel },
    });
  }

  async function copyText(text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Instagram/in-app browsers often block the async clipboard API.
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    if (!copied) throw new Error("Clipboard unavailable");
  }

  async function handleCopy() {
    const shareLink =
      payload?.shareUrl ?? (typeof window !== "undefined" ? window.location.origin : "");
    try {
      await copyText(`${summaryText}\n${shareLink}`.trim());
      emitShared("clipboard");
      toast.success("Share summary copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  async function handleDownload() {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `mealmate-${payload?.kind ?? "card"}.png`;
    a.click();
    emitShared("download_png");
    toast.success("Card image downloaded");
  }

  async function handleNativeShare() {
    if (!canvasRef.current) return;
    setBusy(true);
    try {
      const shareLink =
        payload?.shareUrl ?? (typeof window !== "undefined" ? window.location.href : undefined);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((b) => resolve(b), "image/png"),
      );
      if (blob && typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const file = new File([blob], `mealmate-${payload?.kind ?? "card"}.png`, {
          type: "image/png",
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            title: payload?.title ?? "MealMate",
            text: summaryText,
            files: [file],
          });
          emitShared("web_share_file");
          return;
        }
        await navigator.share({
          title: payload?.title ?? "MealMate",
          text: summaryText,
          url: shareLink,
        });
        emitShared("web_share_link");
        return;
      }
      await handleCopy();
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") {
        await handleCopy();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto rounded-2xl border-border bg-card p-4 text-foreground sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Share your MealMate card</DialogTitle>
          <DialogDescription>
            Save or share a branded MealMate summary card with friends or family.
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-xl border border-border bg-muted">
          <canvas
            ref={canvasRef}
            className="mx-auto block h-auto max-h-[48dvh] w-full object-contain"
          />
        </div>
        <DialogFooter className="!grid grid-cols-1 gap-2 sm:!grid-cols-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleCopy()}
            className="min-h-11 w-full rounded-xl"
          >
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            Copy text
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleDownload()}
            className="min-h-11 w-full rounded-xl"
          >
            <Download className="mr-2 h-4 w-4" aria-hidden="true" />
            Save image
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void handleNativeShare()}
            className="min-h-11 w-full rounded-xl"
          >
            <Share2 className="mr-2 h-4 w-4" aria-hidden="true" />
            Share
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
