import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { Route as ContactRoute } from "@/routes/api/webhooks.contact";
import { Route as PublicContactRoute } from "@/routes/api/public/webhooks.contact";

const TEST_SECRET = "test-contact-webhook-secret-value";

type HandlerFn = (ctx: { request: Request }) => Promise<Response>;

function getPostHandler(route: unknown): HandlerFn {
  return (route as { options: { server: { handlers: { POST: HandlerFn } } } }).options.server
    .handlers.POST;
}

describe("Contact Webhook API", () => {
  beforeEach(() => {
    vi.stubEnv("CONTACT_WEBHOOK_SECRET", TEST_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects requests when CONTACT_WEBHOOK_SECRET is not configured", async () => {
    vi.stubEnv("CONTACT_WEBHOOK_SECRET", "");
    const post = getPostHandler(ContactRoute);
    const res = await post({
      request: new Request("https://mealsmates.site/api/webhooks/contact", {
        method: "POST",
        body: JSON.stringify({ event: "contact.created" }),
      }),
    });
    expect(res.status).toBe(500);
  });

  it("rejects unsigned or improperly signed webhook requests with 401", async () => {
    const post = getPostHandler(ContactRoute);
    const body = JSON.stringify({ event: "contact.created" });

    const missingSig = await post({
      request: new Request("https://mealsmates.site/api/webhooks/contact", {
        method: "POST",
        body,
      }),
    });
    expect(missingSig.status).toBe(401);

    // Passing the raw secret instead of HMAC must also be rejected
    const rawSecretRes = await post({
      request: new Request("https://mealsmates.site/api/webhooks/contact", {
        method: "POST",
        headers: { "x-signature": TEST_SECRET },
        body,
      }),
    });
    expect(rawSecretRes.status).toBe(401);
  });

  it("verifies HMAC-SHA256 signatures and accepts contact.created and contact.deleted events", async () => {
    const post = getPostHandler(ContactRoute);
    const publicPost = getPostHandler(PublicContactRoute);

    const payload = JSON.stringify({
      event: "contact.created",
      data: { id: "contact_123", email: "chef@example.com" },
    });
    const signature = createHmac("sha256", TEST_SECRET).update(payload).digest("hex");

    const res = await post({
      request: new Request("https://mealsmates.site/api/webhooks/contact", {
        method: "POST",
        headers: { "x-hub-signature-256": `sha256=${signature}` },
        body: payload,
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, event: "contact.created" });

    const deletePayload = JSON.stringify({
      event: "contact.deleted",
      data: { id: "contact_123" },
    });
    const deleteSig = createHmac("sha256", TEST_SECRET).update(deletePayload).digest("hex");
    const pubRes = await publicPost({
      request: new Request("https://mealsmates.site/api/public/webhooks/contact", {
        method: "POST",
        headers: { "x-signature": deleteSig },
        body: deletePayload,
      }),
    });
    expect(pubRes.status).toBe(200);
    expect(await pubRes.json()).toEqual({ received: true, event: "contact.deleted" });
  });
});
