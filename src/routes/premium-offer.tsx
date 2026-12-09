import { createFileRoute } from "@tanstack/react-router";
import { PremiumPaywall } from "@/components/premium-paywall";

function PremiumOfferPage() {
  const search = Route.useSearch();
  return (
    <PremiumPaywall
      variant={search.onboarding === "1" ? "onboarding" : "default"}
      initialStage="exit"
    />
  );
}

export const Route = createFileRoute("/premium-offer")({
  validateSearch: (search: Record<string, unknown>): { onboarding?: "1"; promo?: string } => ({
    ...(search["onboarding"] === "1" || search["onboarding"] === true
      ? { onboarding: "1" as const }
      : {}),
    ...(typeof search["promo"] === "string" && search["promo"].trim()
      ? { promo: search["promo"].trim().toUpperCase() }
      : {}),
  }),
  head: () => ({ meta: [{ title: "A little extra from MealMate" }] }),
  component: PremiumOfferPage,
});
