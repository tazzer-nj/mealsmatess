import { useEffect, useState } from "react";
import { ExternalLink, Copy, X, Compass } from "lucide-react";
import { toast } from "sonner";
import {
  copyToClipboard,
  detectInAppBrowser,
  isAndroid,
  isIOS,
  openInExternalBrowser,
  type InAppBrowserName,
} from "@/lib/in-app-browser";

const DISMISS_KEY = "mealmate.in-app-browser-notice";

function browserLabel(): string {
  if (isAndroid()) return "Chrome";
  if (isIOS()) return "Safari";
  return "your browser";
}

/**
 * Instagram, Facebook, TikTok and similar in-app WebViews block Google popups,
 * partitioned storage and some custom URL schemes. This banner gives people a
 * one-tap escape hatch instead of leaving them on a blank or looping screen.
 */
export function InAppBrowserNotice({ force = false }: { force?: boolean }) {
  const [browser, setBrowser] = useState<InAppBrowserName | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setBrowser(detectInAppBrowser());
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      // Storage can be blocked in restricted WebViews.
    }
  }, []);

  if (!browser) return null;
  if (dismissed && !force) return null;

  function dismiss() {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage errors.
    }
  }

  async function copyLink() {
    const ok = await copyToClipboard(window.location.href);
    setCopied(ok);
    if (ok) toast.success("Link copied. Paste it into Chrome or Safari.");
    else toast.error("Couldn't copy the link. Long-press the address bar to copy it.");
  }

  return (
    <div
      role="status"
      className="mb-4 rounded-2xl border border-[var(--periwinkle)]/35 bg-[var(--accent)] p-3.5 text-left text-[13px] leading-relaxed text-accent-foreground shadow-sm"
    >
      <div className="flex items-start gap-2.5">
        <Compass className="mt-0.5 h-4 w-4 shrink-0 text-[var(--periwinkle)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            You&apos;re browsing inside {browser}
          </p>
          <p className="mt-0.5 text-[12px] opacity-90">
            Google sign-in, payments and camera uploads can be blocked in {browser}&apos;s built-in
            browser. Open MealMate in {browserLabel()} for the best experience, or continue with
            email below.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openInExternalBrowser()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              Open in {browserLabel()}
            </button>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss in-app browser notice"
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
