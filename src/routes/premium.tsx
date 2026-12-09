import { createFileRoute } from "@tanstack/react-router";
import { PremiumPaywall } from "@/components/premium-paywall";

function PremiumPaywallPage() {
  const search = Route.useSearch();
  return <PremiumPaywall variant={search.onboarding === "1" ? "onboarding" : "default"} />;
}
export const Route = createFileRoute("/premium")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { manage?: "1"; promo?: string; stage?: "exit"; onboarding?: "1"; trial?: "1" } => ({
    ...(search["manage"] === "1" || search["manage"] === true ? { manage: "1" } : {}),
    ...(search["onboarding"] === "1" || search["onboarding"] === true ? { onboarding: "1" } : {}),
    ...(typeof search["promo"] === "string" && search["promo"].trim()
      ? { promo: search["promo"].trim().toUpperCase() }
      : {}),
    ...(search["stage"] === "exit" ? { stage: "exit" as const } : {}),
    ...(search["trial"] === "1" || search["trial"] === true ? { trial: "1" as const } : {}),
  }),
  head: () => ({ meta: [{ title: "MealMate Premium" }] }),
  component: PremiumPaywallPage,
});
