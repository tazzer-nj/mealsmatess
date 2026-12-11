import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  generateParentObject,
  generateParentText,
  getParentProviderStatus,
  streamParentText,
} from "@/lib/mmi/parent/lovable-provider.server";

const completion = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

afterEach(() => {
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
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(completion("Egg and rice stir-fry."));
    const reply = await generateParentText({
      feature: "test.local",
      instructions: "Be brief.",
      prompt: "Dinner with eggs and rice?",
      timeoutMs: 5_000,
    });
    expect(reply).toBe("Egg and rice stir-fry.");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:8000/v1/chat/completions");
    const body = JSON.parse(String((init as RequestInit).body)) as {
      messages: Array<{ role: string; content: string }>;
      max_tokens: number;
    };
    expect(body.messages[0]).toEqual({ role: "system", content: "Be brief." });
    expect(body.messages[1]).toEqual({ role: "user", content: "Dinner with eggs and rice?" });
    expect(body.max_tokens).toBe(256);
  });

  it("parses JSON objects returned by the local model", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      completion('```json\n{"title":"Egg fried rice"}\n```'),
    );
    const result = await generateParentObject({
      feature: "test.local.json",
      prompt: "Return JSON.",
      schema: z.object({ title: z.string() }),
    });
    expect(result.title).toBe("Egg fried rice");
  });

  it("yields the local reply as one stream chunk", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(completion("Local stream reply."));
    const chunks: string[] = [];
    for await (const chunk of streamParentText({
      feature: "test.local.stream",
      prompt: "Hello",
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(["Local stream reply."]);
  });

  it("fails closed when the local endpoint is unavailable", async () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      generateParentText({ feature: "test.local.fail", prompt: "Hello", timeoutMs: 1_000 }),
    ).rejects.toThrow("local_parent_unavailable");
  });
});
