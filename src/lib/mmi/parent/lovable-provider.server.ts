import type { z } from "zod";
import {
  generateAiObject,
  generateAiText,
  getAiProviderConfiguration,
  streamAiText,
} from "@/lib/ai-engine.server";

export type ParentProviderId = "open-source" | "lovable" | "vercel" | "gemini" | "local" | "none";

export type ParentProviderStatus = {
  configured: boolean;
  provider: ParentProviderId;
  label: string;
  model: string;
  serverOnly: true;
  openSourceConfigured: boolean;
  lovableConfigured: boolean;
  vercelConfigured: boolean;
  geminiConfigured: boolean;
  localConfigured: boolean;
};

function localEndpoint(): string {
  return (process.env["MMI_LOCAL_ENDPOINT"] ?? "").trim().replace(/\/+$/, "");
}

function localModel(): string {
  return process.env["MMI_LOCAL_MODEL"]?.trim() || "qwen2.5-0.5b-instruct";
}

function usesLocalParent(): boolean {
  return Boolean(localEndpoint());
}

function providerId(label: string): ParentProviderId {
  if (/open.?source/i.test(label)) return "open-source";
  if (/lovable/i.test(label)) return "lovable";
  if (/gemini|google/i.test(label)) return "gemini";
  if (/vercel/i.test(label)) return "vercel";
  return "none";
}

/**
 * Server-only parent provider status. Never returns a key, header or endpoint.
 */
export function getParentProviderStatus(): ParentProviderStatus {
  const config = getAiProviderConfiguration();
  const local = usesLocalParent();
  if (local) {
    return {
      configured: true,
      provider: "local",
      label: "Local Qwen2.5-0.5B (experimental)",
      model: localModel(),
      serverOnly: true,
      openSourceConfigured: /open.?source/i.test(config.textProvider),
      lovableConfigured: /lovable/i.test(config.textProvider),
      vercelConfigured: /vercel/i.test(config.textProvider),
      geminiConfigured: /gemini|google/i.test(config.textProvider),
      localConfigured: true,
    };
  }
  const provider = providerId(config.textProvider);
  return {
    configured: config.configured,
    provider,
    label: config.textProvider,
    model: config.textModel,
    serverOnly: true,
    openSourceConfigured: /open.?source/i.test(config.textProvider),
    lovableConfigured: /lovable/i.test(config.textProvider),
    vercelConfigured: /vercel/i.test(config.textProvider),
    geminiConfigured: /gemini|google/i.test(config.textProvider),
    localConfigured: false,
  };
}

type ParentTextOptions = {
  feature: string;
  instructions?: string;
  prompt?: string;
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
  timeoutMs?: number;
  maxRetries?: number;
};

function textRequest(options: ParentTextOptions) {
  const base = {
    feature: options.feature,
    ...(options.instructions ? { instructions: options.instructions } : {}),
    timeoutMs: options.timeoutMs ?? 30_000,
    maxRetries: options.maxRetries ?? 1,
  };
  return options.messages
    ? { ...base, messages: options.messages }
    : { ...base, prompt: options.prompt ?? "" };
}

function localMessages(options: ParentTextOptions): Array<{ role: string; content: string }> {
  const messages: Array<{ role: string; content: string }> = [];
  if (options.instructions) messages.push({ role: "system", content: options.instructions });
  if (options.messages) {
    for (const message of options.messages) messages.push({ ...message });
  } else {
    messages.push({ role: "user", content: options.prompt ?? "" });
  }
  return messages;
}

function parseLocalJson(text: string): unknown {
  const withoutFence = text
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  return JSON.parse(withoutFence);
}

async function localChat(options: ParentTextOptions, jsonMode: boolean): Promise<string> {
  const endpoint = localEndpoint();
  if (!endpoint) throw new Error("local_parent_not_configured");
  const apiKey = process.env["MMI_LOCAL_API_KEY"]?.trim();
  let response: Response;
  try {
    response = await fetch(`${endpoint}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: localModel(),
        messages: localMessages(options),
        max_tokens: 512,
        temperature: 0,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
      // Small local models can take longer than the hosted-provider timeout on CPU.
      signal: AbortSignal.timeout(Math.max(options.timeoutMs ?? 60_000, 120_000)),
    });
  } catch (error) {
    throw new Error(
      `local_parent_unavailable: ${error instanceof Error ? error.name : "UnknownError"}`,
    );
  }
  if (!response.ok) {
    throw new Error(`local_parent_unavailable: status ${response.status}`);
  }
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("local_parent_invalid_response");
  }
  const content = (result as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]
    ?.message?.content;
  const text = typeof content === "string" ? content.trim() : "";
  if (!text) throw new Error("local_parent_empty_response");
  return text;
}

function hostedProviderConfigured(): boolean {
  return getAiProviderConfiguration().configured;
}

function warnLocalFallback(error: unknown): void {
  console.warn("[MMI parent] Local provider unavailable; using hosted provider", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
}

export async function generateParentText(options: ParentTextOptions): Promise<string> {
  if (usesLocalParent()) {
    try {
      return await localChat(options, false);
    } catch (error) {
      if (!hostedProviderConfigured()) throw error;
      warnLocalFallback(error);
    }
  }
  return generateAiText(textRequest(options));
}

export async function generateParentObject<TSchema extends z.ZodTypeAny>(
  options: ParentTextOptions & { schema: TSchema },
): Promise<z.output<TSchema>> {
  if (usesLocalParent()) {
    try {
      const text = await localChat(options, true);
      return options.schema.parse(parseLocalJson(text));
    } catch (error) {
      if (!hostedProviderConfigured()) throw error;
      warnLocalFallback(error);
    }
  }
  return generateAiObject({ ...textRequest(options), schema: options.schema });
}

export async function* streamParentText(
  options: ParentTextOptions,
): AsyncGenerator<string, void, unknown> {
  if (usesLocalParent()) {
    try {
      yield await localChat(options, false);
      return;
    } catch (error) {
      if (!hostedProviderConfigured()) throw error;
      warnLocalFallback(error);
    }
  }
  yield* streamAiText(textRequest(options));
}

/** Explicit admin probe. Never run automatically on page load. */
export async function probeParentProvider(): Promise<{
  ok: boolean;
  provider: ParentProviderId;
  latencyMs: number;
  error: string | null;
}> {
  const status = getParentProviderStatus();
  if (!status.configured) {
    return { ok: false, provider: status.provider, latencyMs: 0, error: "not_configured" };
  }
  const started = Date.now();
  try {
    const reply = await generateParentText({
      feature: "health_probe",
      instructions: "Reply with exactly: ok",
      prompt: "Health check.",
      timeoutMs: 8_000,
      maxRetries: 0,
    });
    return {
      ok: reply.trim().length > 0,
      provider: status.provider,
      latencyMs: Date.now() - started,
      error: reply.trim().length > 0 ? null : "empty_response",
    };
  } catch (error) {
    return {
      ok: false,
      provider: status.provider,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.name : "UnknownError",
    };
  }
}
