import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";

function verifyContactWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): boolean {
  const clean = signatureHeader.trim();
  if (!clean) return false;

  const expectedHex = createHmac("sha256", secret).update(rawBody).digest("hex");
  const normalizedHex = clean
    .replace(/^sha256=/i, "")
    .trim()
    .toLowerCase();
  if (/^[0-9a-f]{64}$/.test(normalizedHex)) {
    const a = Buffer.from(normalizedHex, "hex");
    const b = Buffer.from(expectedHex, "hex");
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return true;
    }
  }

  // Support Svix-style v1,<base64> space-delimited signatures
  const expectedB64 = createHmac("sha256", secret).update(rawBody).digest("base64");
  const expectedB64Buf = Buffer.from(expectedB64, "utf8");
  for (const token of clean.split(/\s+/)) {
    const match = /^v1,(.+)$/.exec(token.trim());
    if (!match?.[1]) continue;
    const candBuf = Buffer.from(match[1], "utf8");
    if (candBuf.length === expectedB64Buf.length && timingSafeEqual(candBuf, expectedB64Buf)) {
      return true;
    }
  }

  return false;
}

export const Route = createFileRoute("/api/public/webhooks/contact")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const webhookSecret = (process.env["CONTACT_WEBHOOK_SECRET"] ?? "").trim();
        if (!webhookSecret) {
          return Response.json(
            { error: "CONTACT_WEBHOOK_SECRET is not configured." },
            { status: 500 },
          );
        }

        const rawBody = await request.text();
        if (rawBody.length > 65_536) {
          return new Response("Payload too large", { status: 413 });
        }

        const signatureHeader =
          request.headers.get("x-signature") ||
          request.headers.get("x-webhook-signature") ||
          request.headers.get("x-hub-signature-256") ||
          request.headers.get("svix-signature") ||
          "";

        if (!signatureHeader) {
          return new Response("Missing signature", { status: 401 });
        }

        if (!verifyContactWebhookSignature(rawBody, signatureHeader, webhookSecret)) {
          return new Response("Invalid signature", { status: 401 });
        }

        let eventPayload: { event?: string; type?: string; data?: unknown; [key: string]: unknown };
        try {
          eventPayload = JSON.parse(rawBody) as typeof eventPayload;
        } catch {
          return new Response("Bad JSON", { status: 400 });
        }

        const eventType = String(eventPayload.event || eventPayload.type || "unknown").slice(0, 80);
        console.log(`[Contact Webhook] Received verified event: ${eventType}`);

        return new Response(JSON.stringify({ received: true, event: eventType }), {
          status: 200,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      },
      GET: async () => {
        return new Response(
          JSON.stringify({ status: "active", endpoint: "/api/public/webhooks/contact" }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      },
    },
  },
});
