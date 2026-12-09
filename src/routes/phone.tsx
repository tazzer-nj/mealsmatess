import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, Loader2, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/hooks/use-session";
import { getMyPhoneNumber, saveMyPhoneNumber } from "@/lib/contact-phone.functions";
import { withTimeout } from "@/lib/async-timeout";

const COUNTRY_CODES = [
  { code: "+27", label: "South Africa" },
  { code: "+1", label: "United States / Canada" },
  { code: "+44", label: "United Kingdom" },
  { code: "+61", label: "Australia" },
  { code: "+234", label: "Nigeria" },
  { code: "+254", label: "Kenya" },
  { code: "+263", label: "Zimbabwe" },
  { code: "+91", label: "India" },
] as const;

export const Route = createFileRoute("/phone")({
  validateSearch: (search: Record<string, unknown>): { returnTo?: string; trial?: "1" } => ({
    ...(typeof search["returnTo"] === "string" && search["returnTo"].startsWith("/")
      ? { returnTo: search["returnTo"] }
      : {}),
    ...(search["trial"] === "1" || search["trial"] === true ? { trial: "1" as const } : {}),
  }),
  head: () => ({ meta: [{ title: "Add your phone number | MealMate" }] }),
  component: PhoneSetupPage,
});

function PhoneSetupPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { user } = useSession();
  const [countryCode, setCountryCode] = useState("+27");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const returnTo = useMemo(() => {
    const value = search.returnTo ?? "/premium";
    return value.startsWith("/") && !value.startsWith("//") ? value : "/premium";
  }, [search.returnTo]);

  useEffect(() => {
    let active = true;
    void getMyPhoneNumber()
      .then((contact) => {
        if (!active) return;
        if (contact.countryCode) setCountryCode(contact.countryCode);
        if (contact.phoneNumber) setPhoneNumber(contact.phoneNumber);
        setMarketingConsent(contact.marketingConsent);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const digits = phoneNumber.replace(/[\s()-]/g, "");
    if (!/^\d{6,15}$/.test(digits)) {
      setError("Enter a valid phone number with 6 to 15 digits.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await withTimeout(
        saveMyPhoneNumber({ data: { countryCode, phoneNumber: digits, marketingConsent } }),
        15_000,
        "Saving your number is taking too long. Please try again.",
      );
      setSaved(true);
      toast.success("Phone number saved");
      await navigate({
        to: "/premium",
        search: {
          trial: "1",
          ...(returnTo.includes("onboarding=1") ? { onboarding: "1" as const } : {}),
        },
        replace: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your phone number.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 py-8 text-foreground">
      <div className="mb-5 flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Go back"
          onClick={() => navigate({ to: returnTo as "/premium", replace: true })}
          className="rounded-full"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Trial setup
        </span>
        <span className="h-10 w-10" aria-hidden="true" />
      </div>

      <section className="rounded-3xl border border-border bg-card p-6 shadow-sm">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--periwinkle-soft)] text-[var(--periwinkle)]">
          <Phone className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-3xl leading-tight text-foreground">One last thing!</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Add your phone number to complete your MealMate setup. We use it to secure your trial,
          send important subscription notices, and help you recover access.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="country-code"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Country code
            </label>
            <select
              id="country-code"
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
              disabled={saving || loading}
              className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              {COUNTRY_CODES.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.code} — {country.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="phone-number"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Phone number
            </label>
            <Input
              id="phone-number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="82 123 4567"
              disabled={saving || loading}
              maxLength={20}
              className="mt-1.5 h-12 rounded-xl"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Default country code is +27 for South Africa.
            </p>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-border bg-secondary/50 p-3 text-sm">
            <input
              type="checkbox"
              checked={marketingConsent}
              onChange={(event) => setMarketingConsent(event.target.checked)}
              disabled={saving || loading}
              className="mt-0.5 h-4 w-4 rounded border-border"
            />
            <span className="text-muted-foreground">
              I agree to receive optional MealMate offers and cooking tips by SMS. This is not
              required for my trial.
            </span>
          </label>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {saved ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl border border-[var(--positive)]/30 bg-[var(--positive)]/10 p-3 text-sm text-[var(--positive)]"
            >
              <Check className="h-4 w-4" /> Saved. Continuing to your trial…
            </p>
          ) : null}

          <Button
            type="submit"
            disabled={saving || loading || !user}
            className="h-12 w-full rounded-xl bg-primary text-primary-foreground"
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save and continue"}
          </Button>
        </form>

        <div className="mt-5 space-y-3 border-t border-border pt-4 text-xs text-muted-foreground">
          <p className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--positive)]" />
            Your number is stored securely against your authenticated MealMate account. We never
            sell it or add you to marketing without your consent.
          </p>
          <p className="flex items-start gap-2">
            <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--periwinkle)]" />
            Read our{" "}
            <Link to="/legal/privacy" className="underline">
              Privacy Policy
            </Link>{" "}
            to learn how we protect your information.
          </p>
        </div>
      </section>
    </main>
  );
}
