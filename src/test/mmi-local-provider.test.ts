import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  generateParentObject,
  generateParentText,
  getParentProviderStatus,
  streamParentText,
} from "@/lib/mmi/parent/lovable-provider.server";
import { clearServedModelCache } from "@/lib/mmi/local-endpoint.server";

const modelList = (model: string) => Response.json({ data: [{ id: model }] });

const completion = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

afterEach(() => {
  clearServedModelCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("local parent provider", () => {
  it("reports the local provider when MMI_LOCAL_ENDPOINT is set", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    const status = getParentProviderStatus();
    expect(status.configured).toBe(true);
    expect(status.provider).toBe("local");
    expect(status.localConfigured).toBe(true);
    expect(status.model).toBe("qwen2.5-0.5b-instruct");
    expect(status.profile).toBe("local-cpu");
    expect(status.route).toBe("local");
    expect(status.ready).toBe(true);
    expect(status.secure).toBe(true);
  });

  it("reports a 7B local model as a production candidate", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "https://mmi.example.com/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-7b-instruct");
    const status = getParentProviderStatus();
    expect(status.configured).toBe(true);
    expect(status.model).toBe("qwen2.5-7b-instruct");
    expect(status.tier).toBe("production-candidate");
    expect(status.label).toContain("production candidate");
    expect(JSON.stringify(status)).not.toContain("mmi.example.com");
  });

  it("does not report a ready local provider without an explicit model", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    const status = getParentProviderStatus();
    expect(status.configured).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.model).toBe("");
    expect(status.issues).toContain("missing_local_model");
  });

  it("reports an independent open-source endpoint as the parent provider", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    const status = getParentProviderStatus();
    expect(status.configured).toBe(true);
    expect(status.provider).toBe("open-source");
    expect(status.openSourceConfigured).toBe(true);
    expect(status.model).toBe("qwen2.5-7b-instruct");
    expect(JSON.stringify(status)).not.toContain("mmi.example.com");
  });

  it("sends a real chat request and returns the model reply", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    vi.stubEnv("MMI_LOCAL_API_KEY", "local-secret");
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(modelList("qwen2.5-0.5b-instruct"))
      .mockResolvedValueOnce(completion("Egg and rice stir-fry."));
    const reply = await generateParentText({
      feature: "test.local",
      instructions: "Be brief.",
      prompt: "Dinner with eggs and rice?",
      timeoutMs: 5_000,
    });
    expect(reply).toBe("Egg and rice stir-fry.");
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe("http://127.0.0.1:8000/v1/chat/completions");
    expect(((init as RequestInit).headers as Record<string, string>).Authorization).toBe(
      "Bearer local-secret",
    );
    const body = JSON.parse(String((init as RequestInit).body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      max_tokens: number;
    };
    expect(body.model).toBe("qwen2.5-0.5b-instruct");
    expect(body.messages[0]).toEqual({ role: "system", content: "Be brief." });
    expect(body.messages[1]).toEqual({ role: "user", content: "Dinner with eggs and rice?" });
    expect(body.max_tokens).toBe(512);
  });

  it("parses JSON objects returned by the local model", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(modelList("qwen2.5-0.5b-instruct"))
      .mockResolvedValueOnce(completion('```json\n{"title":"Egg fried rice"}\n```'));
    const result = await generateParentObject({
      feature: "test.local.json",
      prompt: "Return JSON.",
      schema: z.object({ title: z.string() }),
    });
    expect(result.title).toBe("Egg fried rice");
  });

  it("streams SSE deltas from the local endpoint", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"model":"qwen2.5-0.5b-instruct","choices":[{"delta":{"content":"Local "}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"model":"qwen2.5-0.5b-instruct","choices":[{"delta":{"content":"stream reply."}}]}\n\ndata: [DONE]\n\n',
          ),
        );
        controller.close();
      },
    });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(modelList("qwen2.5-0.5b-instruct"))
      .mockResolvedValueOnce(
        new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }),
      );
    const chunks: string[] = [];
    for await (const chunk of streamParentText({
      feature: "test.local.stream",
      prompt: "Hello",
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(["Local ", "stream reply."]);
  });

  it("falls back to the hosted provider when the local endpoint is unavailable", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    vi.stubEnv("LOVABLE_API_KEY", "test-key");
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(completion("Hosted fallback reply."));
    const reply = await generateParentText({
      feature: "test.local.fallback",
      prompt: "Hello",
      timeoutMs: 1_000,
    });
    expect(reply).toBe("Hosted fallback reply.");
  });

  it("fails closed when neither the local nor hosted provider is available", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    for (const key of [
      "LOVABLE_API_KEY",
      "LOVABLE_AI_API_KEY",
      "OPEN_SOURCE_AI_BASE_URL",
      "OPENROUTER_API_KEY",
      "OPENROUTER_BASE_URL",
      "OLLAMA_BASE_URL",
      "AI_GATEWAY_API_KEY",
      "VERCEL_OIDC_TOKEN",
      "VERCEL",
      "GEMINI_API_KEY",
      "GOOGLE_GENERATIVE_AI_API_KEY",
    ]) {
      vi.stubEnv(key, "");
    }
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      generateParentText({ feature: "test.local.fail", prompt: "Hello", timeoutMs: 1_000 }),
    ).rejects.toThrow("local_parent_model_unavailable");
  });
});
