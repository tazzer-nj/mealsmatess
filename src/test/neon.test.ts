import { beforeEach, describe, expect, it } from "vitest";
import { Route as NeonHealthRoute } from "@/routes/api/public/neon-health";
import { isNeonConfigured, probeNeon } from "@/server/neon.server";
import { findNeonRecipeBySlug, listNeonRecipes } from "@/server/neon-recipes.server";

type Handler = () => Promise<Response>;
const health = (NeonHealthRoute.options.server as { handlers: { GET: Handler } }).handlers.GET;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.NEON_DATABASE_URL;
  delete process.env.POSTGRES_URL;
});

describe("Neon optional recipe store", () => {
  it("reports not configured without a connection string", async () => {
    expect(isNeonConfigured()).toBe(false);
    await expect(probeNeon()).resolves.toEqual({
      configured: false,
      connected: false,
      latencyMs: null,
    });
  });

  it("returns an empty recipe list instead of failing the catalog", async () => {
    await expect(listNeonRecipes()).resolves.toEqual([]);
    await expect(findNeonRecipeBySlug("cape-malay-bobotie")).resolves.toBeNull();
  });

  it("exposes a non-blocking health response when Neon is optional and absent", async () => {
    const response = await health();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      status: "not_configured",
      configured: false,
      connected: false,
    });
  });
});
