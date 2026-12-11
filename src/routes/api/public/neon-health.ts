import { createFileRoute } from "@tanstack/react-router";
import { probeNeon } from "@/server/neon.server";

export const Route = createFileRoute("/api/public/neon-health")({
  server: {
    handlers: {
      GET: async () => {
        const probe = await probeNeon();
        const status = !probe.configured ? "not_configured" : probe.connected ? "ok" : "degraded";
        return new Response(
          JSON.stringify({
            ok: !probe.configured || probe.connected,
            status,
            ...probe,
          }),
          {
            status: probe.configured && !probe.connected ? 503 : 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          },
        );
      },
    },
  },
});
