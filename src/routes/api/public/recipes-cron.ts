import { createFileRoute } from "@tanstack/react-router";

export const maxDuration = 300;
export const config = { maxDuration: 300 };
import { timingSafeEqual } from "node:crypto";

function authorized(request: Request, secret: string) {
  const authorization = request.headers.get("authorization") ?? "";
  const provided = authorization.replace(/^Bearer\s+/i, "");
  const actual = Buffer.from(provided);
  const expected = Buffer.from(secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const Route = createFileRoute("/api/public/recipes-cron")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = (process.env["CRON_SECRET"] ?? "").trim();
        if (!secret) return new Response("Scheduler is not configured.", { status: 503 });
        if (!authorized(request, secret)) return new Response("Unauthorized", { status: 401 });

        try {
          const { generateDailyRecipes } = await import("@/lib/daily-recipes.server");
          const result = await generateDailyRecipes();
          const status = result.generated === 0 && result.failed > 0 ? 502 : 200;
          return Response.json(result, {
            status,
            headers: { "Cache-Control": "no-store" },
          });
        } catch (error) {
          console.error("[Daily recipes] Generation failed:", error);
          const message =
            error instanceof Error && /not configured/i.test(error.message)
              ? "MealMate AI is not configured for daily recipe generation."
              : "Daily recipe generation failed.";
          return Response.json({ error: message }, { status: 503 });
        }
      },
    },
  },
});
