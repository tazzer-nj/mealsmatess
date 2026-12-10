import { createFileRoute } from "@tanstack/react-router";
import { isWhopBillingConfigured, isWhopOAuthConfigured } from "@/server/whop";

/**
 * Safe, public billing capability probe. It exposes only whether each provider
 * has its required environment configured; keys and account identifiers never
 * leave the server.
 */
export const Route = createFileRoute("/api/billing/status")({
  server: {
    handlers: {
      GET: async () => {
        const whopConfigured = isWhopBillingConfigured();
        const whopOAuthConfigured = isWhopOAuthConfigured();
        const revenueCatWebConfigured = Boolean(
          (process.env["REVENUECAT_WEB_PUBLIC_KEY"] ?? "").trim(),
        );
        const revenueCatSecretConfigured = Boolean(
          (process.env["REVENUECAT_SECRET_API_KEY"] ?? "").trim(),
        );
        const provider = whopConfigured ? "whop" : revenueCatWebConfigured ? "revenuecat" : null;

        return Response.json(
          {
            provider,
            ready: Boolean(provider),
            whop: {
              configured: whopConfigured,
              oauthConfigured: whopOAuthConfigured,
              productConfigured: Boolean((process.env["WHOP_PRODUCT_ID"] ?? "").trim()),
              plansConfigured: Boolean(
                (
                  process.env["WHOP_PLAN_MONTHLY_ID"] ??
                  process.env["WHOP_PLAN_YEARLY_ID"] ??
                  process.env["WHOP_PLAN_FAMILY_ID"] ??
                  process.env["WHOP_PLAN_YEARLY_EXIT_ID"] ??
                  ""
                ).trim(),
              ),
            },
            revenuecat: {
              webConfigured: revenueCatWebConfigured,
              secretConfigured: revenueCatSecretConfigured,
              androidConfigured: Boolean(
                (process.env["REVENUECAT_ANDROID_PUBLIC_KEY"] ?? "").trim(),
              ),
              iosConfigured: Boolean((process.env["REVENUECAT_IOS_PUBLIC_KEY"] ?? "").trim()),
            },
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
