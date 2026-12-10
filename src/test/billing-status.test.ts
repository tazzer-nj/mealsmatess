import { afterEach, describe, expect, it, vi } from "vitest";

type Handler = () => Promise<Response>;

async function getStatusHandler(): Promise<Handler> {
  const { Route } = await import("@/routes/api/billing.status");
  return (
    Route.options.server as {
      handlers: { GET: Handler };
    }
  ).handlers.GET;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public billing capability status", () => {
  it("reports Whop as the active provider without exposing credentials", async () => {
    vi.stubEnv("WHOP_API_KEY", "whop_secret_key");
    vi.stubEnv("WHOP_ACCOUNT_ID", "biz_test");
    vi.stubEnv("WHOP_CLIENT_ID", "app_test");
    vi.stubEnv("WHOP_PRODUCT_ID", "prod_test");
    vi.stubEnv("REVENUECAT_WEB_PUBLIC_KEY", "");
    vi.stubEnv("REVENUECAT_SECRET_API_KEY", "");

    const response = await (await getStatusHandler())();
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body["provider"]).toBe("whop");
    expect(body["ready"]).toBe(true);
    expect(body).not.toHaveProperty("apiKey");
    expect(JSON.stringify(body)).not.toContain("whop_secret_key");
  });

  it("falls back to RevenueCat when Whop billing is not configured", async () => {
    vi.stubEnv("WHOP_API_KEY", "");
    vi.stubEnv("WHOP_ACCOUNT_ID", "");
    vi.stubEnv("WHOP_CLIENT_ID", "app_test");
    vi.stubEnv("REVENUECAT_WEB_PUBLIC_KEY", "rc_web_public");
    vi.stubEnv("REVENUECAT_SECRET_API_KEY", "rc_secret");

    const response = await (await getStatusHandler())();
    const body = (await response.json()) as Record<string, unknown>;

    expect(body["provider"]).toBe("revenuecat");
    expect(body["ready"]).toBe(true);
    expect(body["whop"]).toMatchObject({ configured: false, oauthConfigured: true });
    expect(body["revenuecat"]).toMatchObject({
      webConfigured: true,
      secretConfigured: true,
    });
  });

  it("reports no ready provider when neither billing integration is configured", async () => {
    vi.stubEnv("WHOP_API_KEY", "");
    vi.stubEnv("WHOP_ACCOUNT_ID", "");
    vi.stubEnv("WHOP_CLIENT_ID", "");
    vi.stubEnv("REVENUECAT_WEB_PUBLIC_KEY", "");
    vi.stubEnv("REVENUECAT_SECRET_API_KEY", "");

    const response = await (await getStatusHandler())();
    const body = (await response.json()) as Record<string, unknown>;

    expect(body["provider"]).toBeNull();
    expect(body["ready"]).toBe(false);
  });
});
