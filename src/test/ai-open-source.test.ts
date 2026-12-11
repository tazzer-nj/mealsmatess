import { afterEach, describe, expect, it } from "vitest";
import { getAiProviderConfiguration } from "@/lib/ai-engine.server";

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
  for (const key of KEYS) delete process.env[key];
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
});
