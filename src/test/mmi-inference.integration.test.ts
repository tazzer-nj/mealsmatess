import { describe, expect, it } from "vitest";

const baseUrl = (process.env["MMI_TEST_BASE_URL"] ?? "").replace(/\/+$/, "");
const model = (process.env["MMI_TEST_MODEL"] ?? "").trim();
const apiKey = (
  process.env["MMI_TEST_API_KEY"] ??
  process.env["OPEN_SOURCE_AI_API_KEY"] ??
  ""
).trim();
const enabled = Boolean(baseUrl && model);
const origin = (() => {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return "";
  }
})();
const headers: Record<string, string> = {
  "Content-Type": "application/json",
  ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
};

async function jsonRequest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${origin}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(120_000),
  });
  return response;
}

describe.skipIf(!enabled)("real MMI inference", () => {
  it("reports liveness and readiness", async () => {
    const health = await jsonRequest("/health");
    expect(health.status).toBe(200);
    const ready = await jsonRequest("/ready");
    if (ready.status === 404) {
      const models = await jsonRequest(`${new URL(baseUrl).pathname}/models`);
      expect(models.status).toBe(200);
    } else {
      expect(ready.status).toBe(200);
    }
  });

  it("serves the exact configured model id", async () => {
    const response = await jsonRequest(`${new URL(baseUrl).pathname}/models`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data?: Array<{ id?: string }> };
    expect(body.data?.map((entry) => entry.id)).toContain(model);
  });

  it("returns a real non-streaming completion", async () => {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Reply with exactly one word: ok" },
          { role: "user", content: "Health check." },
        ],
        max_tokens: 16,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(120_000),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    expect(body.model ?? model).toBe(model);
    expect(body.choices?.[0]?.message?.content?.trim().length).toBeGreaterThan(0);
  });

  it("returns a real streaming completion that ends with [DONE]", async () => {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with exactly one word: ok" }],
        max_tokens: 16,
        temperature: 0,
        stream: true,
      }),
      signal: AbortSignal.timeout(120_000),
    });
    expect(response.status).toBe(200);
    expect(response.body).not.toBeNull();
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let sawDone = false;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") {
            sawDone = true;
            continue;
          }
          if (!payload) continue;
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          text += parsed.choices?.[0]?.delta?.content ?? "";
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    expect(sawDone).toBe(true);
    expect(text.trim().length).toBeGreaterThan(0);
  });

  it("rejects a missing bearer token when auth is configured", async () => {
    if (!apiKey) return;
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Hello" }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    expect([401, 403]).toContain(response.status);
  });

  it("rejects a model id that is not served", async () => {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: `${model}-does-not-exist`,
        messages: [{ role: "user", content: "Hello" }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    expect([400, 404, 422]).toContain(response.status);
  });
});
