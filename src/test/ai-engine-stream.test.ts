import { afterEach, describe, expect, it, vi } from "vitest";
import { streamAiText } from "@/lib/ai-engine.server";
import { clearServedModelCache } from "@/lib/mmi/local-endpoint.server";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      // Intentionally do not close: OpenAI-compatible servers may keep the
      // connection open after the [DONE] frame.
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

afterEach(() => {
  clearServedModelCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("open-source streaming", () => {
  it("stops at [DONE] without waiting for the server to close the socket", async () => {
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    vi.stubEnv("OPEN_SOURCE_AI_API_KEY", "test-key");
    for (const key of [
      "LOVABLE_API_KEY",
      "LOVABLE_AI_API_KEY",
      "AI_GATEWAY_API_KEY",
      "VERCEL_OIDC_TOKEN",
      "VERCEL",
      "GEMINI_API_KEY",
      "GOOGLE_GENERATIVE_AI_API_KEY",
    ]) {
      vi.stubEnv(key, "");
    }
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [{ id: "qwen2.5-7b-instruct" }] }))
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Miso "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"soup."}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
      );

    let reply = "";
    for await (const chunk of streamAiText({
      feature: "test.stream",
      prompt: "Dinner?",
      timeoutMs: 5_000,
    })) {
      reply += chunk;
    }

    expect(reply).toBe("Miso soup.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, init] = fetchMock.mock.calls[1]!;
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer test-key");
    expect(JSON.parse(String(init?.body)).stream).toBe(true);
  });
});
