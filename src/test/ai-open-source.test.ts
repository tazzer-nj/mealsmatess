import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { generateAiObject, getAiProviderConfiguration, streamAiText } from "@/lib/ai-engine.server";
import { clearServedModelCache } from "@/lib/mmi/local-endpoint.server";

const KEYS = [
  "OPEN_SOURCE_AI_BASE_URL",
  "OPEN_SOURCE_AI_API_KEY",
  "OPEN_SOURCE_AI_MODEL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_MODEL",
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
];

afterEach(() => {
  clearServedModelCache();
  for (const key of KEYS) delete process.env[key];
  vi.unstubAllGlobals();
});

describe("open-source AI provider", () => {
  it("uses an OpenAI-compatible endpoint when configured", () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "http://127.0.0.1:11434/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5:0.5b";
    const config = getAiProviderConfiguration();
    expect(config.textProvider).toBe("Open-source AI");
    expect(config.textModel).toBe("qwen2.5:0.5b");
    expect(config.configured).toBe(true);
  });

  it("keeps the existing provider when no open-source endpoint is set", () => {
    const config = getAiProviderConfiguration();
    expect(config.textProvider).not.toBe("Open-source AI");
  });

  it("uses the open-source endpoint for structured output", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "http://127.0.0.1:8000/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: "qwen2.5-7b-instruct" }] }))
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: '{"reply":"Use tamari."}' } }] }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateAiObject({
      feature: "test.object",
      prompt: "Gluten-free soy sauce?",
      schema: z.object({ reply: z.string() }),
    });

    expect(result.reply).toBe("Use tamari.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:8000/v1/models");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("http://127.0.0.1:8000/v1/chat/completions");
    const body = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(body.model).toBe("qwen2.5-7b-instruct");
    expect(body.messages[0].content).toContain("JSON Schema");
  });

  it("streams SSE chunks from the open-source endpoint", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "http://127.0.0.1:8000/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"model":"qwen2.5-7b-instruct","choices":[{"delta":{"content":"Hel"}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"model":"qwen2.5-7b-instruct","choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n',
          ),
        );
        controller.close();
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: "qwen2.5-7b-instruct" }] }))
      .mockResolvedValueOnce(
        new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const chunks: string[] = [];
    for await (const chunk of streamAiText({ feature: "test.stream", prompt: "Hi" })) {
      chunks.push(chunk);
    }

    expect(chunks.join("")).toBe("Hello");
    const body = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(body.stream).toBe(true);
    expect(body.model).toBe("qwen2.5-7b-instruct");
  });

  it("requires an exact model id for a self-hosted endpoint", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "https://mmi.example.com/v1";
    await expect(
      generateAiObject({
        feature: "test.missing-model",
        prompt: "Hello",
        schema: z.object({ reply: z.string() }),
      }),
    ).rejects.toThrow("not configured");
  });

  it("does not report a remote plaintext endpoint as configured", () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "http://mmi.example.com/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    const config = getAiProviderConfiguration();
    expect(config.configured).toBe(false);
    expect(config.textProvider).not.toBe("Open-source AI");
  });

  it("rejects a non-HTTPS remote open-source endpoint", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "http://mmi.example.com/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    await expect(
      generateAiObject({
        feature: "test.insecure",
        prompt: "Hello",
        schema: z.object({ reply: z.string() }),
      }),
    ).rejects.toThrow("not configured");
  });

  it("rejects a response from a different served model", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "https://mmi.example.com/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ data: [{ id: "qwen2.5-7b-instruct" }] }))
        .mockResolvedValueOnce(
          Response.json({
            model: "qwen2.5-0.5b-instruct",
            choices: [{ message: { content: "wrong model" } }],
          }),
        ),
    );
    await expect(
      generateAiObject({
        feature: "test.model-mismatch",
        prompt: "Hello",
        schema: z.object({ reply: z.string() }),
      }),
    ).rejects.toThrow("unavailable");
  });

  it("fails closed when /v1/models is empty", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "https://mmi.example.com/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ data: [] })));
    await expect(
      generateAiObject({
        feature: "test.empty-models",
        prompt: "Hello",
        schema: z.object({ reply: z.string() }),
      }),
    ).rejects.toThrow("unavailable");
  });

  it("falls back when /v1/models does not list the configured model", async () => {
    process.env.OPEN_SOURCE_AI_BASE_URL = "https://mmi.example.com/v1";
    process.env.OPEN_SOURCE_AI_MODEL = "qwen2.5-7b-instruct";
    process.env.LOVABLE_API_KEY = "test-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: "qwen2.5-0.5b-instruct" }] }))
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: '{"reply":"Hosted fallback."}' } }] }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateAiObject({
      feature: "test.model-fallback",
      prompt: "Hello",
      schema: z.object({ reply: z.string() }),
    });

    expect(result.reply).toBe("Hosted fallback.");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://ai.gateway.lovable.dev/v1/chat/completions");
  });
});
