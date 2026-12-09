import { CloudOff, RefreshCw } from "lucide-react";
import { useOnlineStatus } from "@/hooks/use-online-status";

export function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 top-[max(0.5rem,env(safe-area-inset-top))] z-[70] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-border bg-card/95 px-3.5 py-2.5 text-xs text-card-foreground shadow-lg backdrop-blur-xl"
    >
      <CloudOff className="h-4 w-4 shrink-0 text-[var(--ember)]" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-snug">
        <span className="font-semibold">You&apos;re offline.</span> Saved content is still
        available.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-semibold text-primary transition-colors hover:bg-secondary"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Retry
      </button>
    </div>
  );
}
