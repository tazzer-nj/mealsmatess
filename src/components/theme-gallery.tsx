import { Link } from "@tanstack/react-router";
import { AlertCircle, Check, Crown, Info, Loader2, Lock, RotateCcw, Sparkles } from "lucide-react";
import { FREE_THEMES, PREMIUM_THEMES, type MealMateTheme } from "@/lib/themes";
import { useTheme } from "@/components/theme-provider";
import { usePremium } from "@/hooks/use-premium";
import { useUpgradeModal } from "@/components/upgrade-modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function ThemeMiniPreview({
  theme,
  active,
  previewing,
  locked,
}: {
  theme: MealMateTheme;
  active: boolean;
  previewing: boolean;
  locked: boolean;
}) {
  const t = theme.tokens;
  const highlighted = active || previewing;
  return (
    <div
      className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border transition-transform duration-200 group-hover:scale-[1.01]"
      style={{
        backgroundColor: t.background,
        borderColor: highlighted ? t.periwinkle : t.border,
      }}
      aria-hidden="true"
    >
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 90% at 50% 18%, ${t.card} 0%, ${t.secondary} 58%, ${t.background} 100%)`,
        }}
      />
      <div
        className="absolute -right-6 -top-7 h-24 w-24 rounded-full opacity-20"
        style={{ backgroundColor: t.periwinkle }}
      />
      <div
        className="absolute -bottom-9 -left-7 h-24 w-24 rounded-full opacity-15"
        style={{ backgroundColor: t.accent }}
      />

      <img
        src={theme.mascotImage}
        alt=""
        width={160}
        height={160}
        loading="lazy"
        decoding="async"
        className="absolute left-1/2 top-[44%] h-[50%] w-[50%] -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-sm"
      />

      <span
        className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide"
        style={{ backgroundColor: t.card, borderColor: t.border, color: t.foreground }}
      >
        <Sparkles className="h-2.5 w-2.5" style={{ color: t.periwinkle }} />
        {theme.premium ? "Premium" : "Included"}
      </span>

      <div
        className="absolute inset-x-0 bottom-0 px-2.5 pb-2.5 pt-8"
        style={{
          background: `linear-gradient(180deg, transparent 0%, ${t.background} 72%)`,
        }}
      >
        <div className="flex items-end justify-between gap-2">
          <div className="flex items-center gap-1">
            {[t.primary, t.accent, t.periwinkle].map((color, index) => (
              <span
                key={index}
                className="h-2.5 w-2.5 rounded-full border"
                style={{ backgroundColor: color, borderColor: t.card }}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <span
              className="h-1.5 w-6 rounded-full"
              style={{ backgroundColor: t.foreground, opacity: 0.72 }}
            />
            <span
              className="h-1.5 w-3 rounded-full"
              style={{ backgroundColor: t.mutedForeground, opacity: 0.4 }}
            />
          </div>
        </div>
      </div>

      {active && (
        <span
          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full shadow-sm"
          style={{
            backgroundColor: t.periwinkle,
            color: theme.colorScheme === "dark" ? t.background : "#ffffff",
          }}
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </span>
      )}
      {!active && previewing && (
        <span
          className="absolute right-1.5 top-1.5 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide shadow-sm"
          style={{
            backgroundColor: t.periwinkle,
            color: theme.colorScheme === "dark" ? t.background : "#ffffff",
          }}
        >
          Preview
        </span>
      )}
      {!active && !previewing && locked && (
        <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-white shadow-sm">
          <Lock className="h-3 w-3" />
        </span>
      )}
    </div>
  );
}

function ThemeCard({
  theme,
  active,
  previewing,
  locked,
  onSelect,
}: {
  theme: MealMateTheme;
  active: boolean;
  previewing: boolean;
  locked: boolean;
  onSelect: (theme: MealMateTheme) => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active || previewing}
      aria-label={`${theme.name} theme${active ? " (active)" : ""}${previewing ? " (previewing)" : ""}${locked ? " (Premium)" : ""}`}
      onClick={() => onSelect(theme)}
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]",
        previewing
          ? "border-[var(--periwinkle)] ring-2 ring-[var(--periwinkle-soft)] shadow-md"
          : active
            ? "border-[var(--periwinkle)] shadow-md"
            : "border-border hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-md",
      )}
    >
      <div className="p-2 pb-0">
        <ThemeMiniPreview theme={theme} active={active} previewing={previewing} locked={locked} />
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3.5 pt-3">
        <div className="flex items-start gap-2">
          <img
            src={theme.mascotImage}
            alt={`${theme.name} logo`}
            width={28}
            height={28}
            loading="lazy"
            decoding="async"
            className="h-7 w-7 shrink-0 rounded-lg border border-border/70 object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-display text-[15px] leading-tight text-foreground">
                {theme.name}
              </span>
              {active && (
                <span className="shrink-0 rounded-full bg-[var(--periwinkle-soft)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--periwinkle)]">
                  Active
                </span>
              )}
            </div>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
              {theme.subtitle}
            </p>
          </div>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <div className="flex items-center gap-1">
            {[theme.tokens.primary, theme.tokens.accent, theme.tokens.periwinkle].map(
              (color, index) => (
                <span
                  key={index}
                  className="h-2 w-2 rounded-full border border-border/60"
                  style={{ backgroundColor: color }}
                />
              ),
            )}
          </div>
          <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {theme.premium ? "Premium" : "Free"}
          </span>
        </div>
      </div>
    </button>
  );
}

export function ThemeGallery({ compact = false }: { compact?: boolean }) {
  const {
    activeTheme,
    activeThemeId,
    previewThemeId,
    displayTheme,
    isPreviewing,
    accountSynced,
    loadingAccount,
    saveStatus,
    saveError,
    isAuthenticated,
    previewTheme,
    cancelPreview,
    applyTheme,
    retrySave,
  } = useTheme();

  const { isPremium } = usePremium();
  const { open: openUpgrade } = useUpgradeModal();

  const displayLocked = displayTheme.premium && !isPremium;
  const isSaving = saveStatus === "saving";
  const syncedConfirmed =
    isAuthenticated && (accountSynced ?? saveStatus !== "error") && saveStatus !== "error";

  function handleSelectTheme(theme: MealMateTheme) {
    if (theme.id === activeThemeId && previewThemeId === null) {
      return;
    }
    previewTheme(theme.id);
  }

  return (
    <div className="space-y-4">
      {/* Account Sync Status Banner */}
      <div className="rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={activeTheme.mascotImage}
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-xl border border-border object-cover"
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-foreground sm:text-sm">
                Active theme: {activeTheme.name}
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {loadingAccount
                  ? "Checking your account theme…"
                  : saveStatus === "error"
                    ? "Account sync failed · Restored previous theme"
                    : syncedConfirmed
                      ? "Synced to your MealMate account across devices"
                      : isAuthenticated
                        ? "Account sync pending · Saved on this device"
                        : "Device preview only · Sign in to save to your account"}
              </div>
            </div>
          </div>

          {saveStatus === "saving" && (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--periwinkle)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Saving…
            </span>
          )}
          {saveStatus === "saved" && !isPreviewing && (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--positive)]">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
        </div>

        {/* Unauthenticated Warning */}
        {(!isAuthenticated || saveStatus === "unauthenticated") && (
          <div
            role="status"
            className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-secondary px-3 py-2.5 text-xs text-foreground sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--periwinkle)]" />
              <span className="text-muted-foreground">
                {saveError ||
                  "Sign in to permanently save your theme and sync it across Android & web."}
              </span>
            </div>
            <Link
              to="/auth"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-foreground px-3 text-xs font-medium text-background hover:opacity-90"
            >
              Sign in
            </Link>
          </div>
        )}

        {/* Save Error State with Explicit Retry */}
        {saveStatus === "error" && saveError && (
          <div
            role="alert"
            className="mt-3 flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{saveError}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSaving}
              onClick={() => void retrySave()}
              className="h-8 shrink-0 rounded-lg border-destructive/40 bg-card text-xs text-foreground hover:bg-secondary"
            >
              Retry save
            </Button>
          </div>
        )}
      </div>

      {/* Live Preview Action Bar (Immediate Preview + Apply Theme) */}
      {isPreviewing && (
        <div
          role="region"
          aria-label="Live theme preview controls"
          className="flex flex-col gap-3 rounded-2xl border-2 border-[var(--periwinkle)] bg-card p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={displayTheme.mascotImage}
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-xl border border-border object-cover"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground sm:text-sm">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--periwinkle)]" />
                <span className="truncate">Previewing {displayTheme.name}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {displayLocked
                  ? "This is a Premium theme preview. Upgrade to apply & save it."
                  : "Applied live across every screen. Tap Apply Theme to save."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={cancelPreview}
              disabled={isSaving}
              className="h-10 min-h-[44px] flex-1 rounded-xl border-border bg-secondary px-3.5 text-xs font-medium text-foreground hover:bg-muted sm:flex-none"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Cancel
            </Button>

            {displayLocked ? (
              <Button
                type="button"
                onClick={() =>
                  openUpgrade(
                    `Unlock ${displayTheme.name} and all ${PREMIUM_THEMES.length} logo themes with MealMate Premium.`,
                  )
                }
                className="h-10 min-h-[44px] flex-1 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 sm:flex-none"
              >
                <Crown className="mr-1.5 h-3.5 w-3.5" />
                Unlock Premium
              </Button>
            ) : (
              <Button
                type="button"
                disabled={isSaving}
                onClick={() => void applyTheme(displayTheme.id)}
                className="h-10 min-h-[44px] flex-1 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 sm:flex-none"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Applying…
                  </>
                ) : (
                  <>
                    <Check className="mr-1.5 h-3.5 w-3.5" />
                    Apply Theme
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Default Kitchen Themes */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Default Kitchen Themes
          </h3>
          <span className="text-[11px] text-muted-foreground">{FREE_THEMES.length} included</span>
        </div>
        <div
          role="radiogroup"
          aria-label="Default themes"
          className={cn("grid grid-cols-1 gap-3", compact ? "sm:grid-cols-2" : "sm:grid-cols-2")}
        >
          {FREE_THEMES.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              active={activeThemeId === theme.id}
              previewing={previewThemeId === theme.id && previewThemeId !== activeThemeId}
              locked={false}
              onSelect={handleSelectTheme}
            />
          ))}
        </div>
      </div>

      {/* 6 Exclusive Premium Themes */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5">
            <Crown className="h-3.5 w-3.5 text-[var(--periwinkle)]" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Premium Themes
            </h3>
          </div>
          {isPremium ? (
            <span className="text-[11px] font-medium text-[var(--positive)]">
              All {PREMIUM_THEMES.length} unlocked
            </span>
          ) : (
            <Link
              to="/premium"
              className="text-[11px] font-medium text-[var(--periwinkle)] hover:underline"
            >
              Unlock all {PREMIUM_THEMES.length}
            </Link>
          )}
        </div>
        <div
          role="radiogroup"
          aria-label="Premium themes"
          className={cn(
            "grid grid-cols-1 gap-3",
            compact ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {PREMIUM_THEMES.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              active={activeThemeId === theme.id}
              previewing={previewThemeId === theme.id && previewThemeId !== activeThemeId}
              locked={!isPremium}
              onSelect={handleSelectTheme}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
