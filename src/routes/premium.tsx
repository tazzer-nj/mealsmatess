import { createFileRoute } from "@tanstack/react-router";
import { PremiumPaywall } from "@/components/premium-paywall";
export const Route = createFileRoute("/premium")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { manage?: "1"; promo?: string; stage?: "exit" } => ({
    ...(search["manage"] === "1" || search["manage"] === true ? { manage: "1" } : {}),
    ...(typeof search["promo"] === "string" && search["promo"].trim()
      ? { promo: search["promo"].trim().toUpperCase() }
      : {}),
    ...(search["stage"] === "exit" ? { stage: "exit" as const } : {}),
  }),
  head: () => ({ meta: [{ title: "MealMate Premium" }] }),
  component: PremiumPaywall,
});
