import type { z } from "zod";
import {
  generateAiObject,
  generateAiText,
  getAiProviderConfiguration,
  streamAiText,
} from "@/lib/ai-engine.server";
import {
  getMmiInferenceConfig,
  type MmiModelRoute,
  type MmiInferenceProfile,
} from "./inference-profile.server";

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
  profile: MmiInferenceProfile;
  route: MmiModelRoute;
  ready: boolean;
  issues: string[];
  secure: boolean;
};

function localEndpoint(): string {
  const inference = getMmiInferenceConfig();
  return inference.profile === "local-cpu" ? (inference.endpoint ?? "") : "";
}

function localModel(): string {
  return getMmiInferenceConfig().model ?? "qwen2.5-0.5b-instruct";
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
  const inference = getMmiInferenceConfig();
  const config = getAiProviderConfiguration(inference.route === "local" ? "auto" : inference.route);
  const local = inference.route === "local" && Boolean(inference.endpoint);
  if (local) {
    return {
      configured: inference.ready,
      provider: "local",
      label: "Local Qwen CPU (experimental)",
      model: inference.model ?? localModel(),
      serverOnly: true,
      openSourceConfigured: /open.?source/i.test(config.textProvider),
      lovableConfigured: /lovable/i.test(config.textProvider),
      vercelConfigured: /vercel/i.test(config.textProvider),
      geminiConfigured: /gemini|google/i.test(config.textProvider),
      localConfigured: true,
      profile: inference.profile,
      route: inference.route,
      ready: inference.ready,
      issues: inference.issues,
      secure: inference.secure,
    };
  }
  const provider = providerId(config.textProvider);
  return {
    configured: config.configured && inference.ready,
    provider,
    label: inference.route === "open-source" ? "Self-hosted open-source AI" : config.textProvider,
    model:
      inference.route === "open-source" ? (inference.model ?? config.textModel) : config.textModel,
    serverOnly: true,
    openSourceConfigured: /open.?source/i.test(config.textProvider),
    lovableConfigured: /lovable/i.test(config.textProvider),
    vercelConfigured: /vercel/i.test(config.textProvider),
    geminiConfigured: /gemini|google/i.test(config.textProvider),
    localConfigured: false,
    profile: inference.profile,
    route: inference.route,
    ready: inference.ready,
    issues: inference.issues,
    secure: inference.secure,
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

function localHeaders(): Record<string, string> {
  const apiKey = process.env["MMI_LOCAL_API_KEY"]?.trim();
  return {
    "Content-Type": "application/json",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

function localBody(options: ParentTextOptions, jsonMode: boolean, stream: boolean): string {
  return JSON.stringify({
    model: localModel(),
    messages: localMessages(options),
    max_tokens: 512,
    temperature: 0,
    ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    ...(stream ? { stream: true } : {}),
  });
}

function localSignal(options: ParentTextOptions): AbortSignal {
  // Small local models can take longer than the hosted-provider timeout on CPU.
  return AbortSignal.timeout(Math.max(options.timeoutMs ?? 60_000, 120_000));
}

function assertLocalModel(responseModel: unknown): void {
  if (
    typeof responseModel === "string" &&
    responseModel.trim() &&
    responseModel.trim() !== localModel()
  ) {
    throw new Error("local_parent_model_mismatch");
  }
}

async function localChat(options: ParentTextOptions, jsonMode: boolean): Promise<string> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) {
    throw new Error(`inference_profile_invalid: ${inference.issues.join(",")}`);
  }
  if (!inference.secure) throw new Error("local_parent_insecure_endpoint");
  const endpoint = localEndpoint();
  if (!endpoint) throw new Error("local_parent_not_configured");
  let response: Response;
  try {
    response = await fetch(`${endpoint}/chat/completions`, {
      method: "POST",
      headers: localHeaders(),
      body: localBody(options, jsonMode, false),
      signal: localSignal(options),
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
  assertLocalModel((result as { model?: unknown }).model);
  const content = (result as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]
    ?.message?.content;
  const text = typeof content === "string" ? content.trim() : "";
  if (!text) throw new Error("local_parent_empty_response");
  return text;
}

async function* localStream(options: ParentTextOptions): AsyncGenerator<string, void, unknown> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) {
    throw new Error(`inference_profile_invalid: ${inference.issues.join(",")}`);
  }
  if (!inference.secure) throw new Error("local_parent_insecure_endpoint");
  const endpoint = localEndpoint();
  if (!endpoint) throw new Error("local_parent_not_configured");

  let response: Response;
  try {
    response = await fetch(`${endpoint}/chat/completions`, {
      method: "POST",
      headers: localHeaders(),
      body: localBody(options, false, true),
      signal: localSignal(options),
    });
  } catch (error) {
    throw new Error(
      `local_parent_unavailable: ${error instanceof Error ? error.name : "UnknownError"}`,
    );
  }
  if (!response.ok || !response.body) {
    throw new Error(`local_parent_unavailable: status ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let emitted = false;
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
        if (!payload) continue;
        if (payload === "[DONE]") return;
        let parsed: {
          model?: unknown;
          choices?: { delta?: { content?: unknown }; message?: { content?: unknown } }[];
        };
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue;
        }
        assertLocalModel(parsed.model);
        const content =
          parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
        if (typeof content === "string" && content) {
          emitted = true;
          yield content;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!emitted) throw new Error("local_parent_empty_response");
}

function hostedProviderConfigured(): boolean {
  return getAiProviderConfiguration("hosted").configured;
}

function canFallbackToHosted(inference: ReturnType<typeof getMmiInferenceConfig>): boolean {
  return (
    inference.profile === "local-cpu" &&
    process.env["MMI_LOCAL_FALLBACK"] !== "false" &&
    hostedProviderConfigured()
  );
}

function warnLocalFallback(error: unknown): void {
  console.warn("[MMI parent] Local provider unavailable; using hosted provider", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
}

function invalidProfileError(inference: ReturnType<typeof getMmiInferenceConfig>): Error {
  return new Error(`inference_profile_invalid: ${inference.issues.join(",")}`);
}

export async function generateParentText(options: ParentTextOptions): Promise<string> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) throw invalidProfileError(inference);
  if (inference.route === "local") {
    try {
      return await localChat(options, false);
    } catch (error) {
      if (!canFallbackToHosted(inference)) throw error;
      warnLocalFallback(error);
      return generateAiText({ ...textRequest(options), route: "hosted" });
    }
  }
  return generateAiText({
    ...textRequest(options),
    route: inference.route === "open-source" ? "open-source" : "hosted",
  });
}

export async function generateParentObject<TSchema extends z.ZodTypeAny>(
  options: ParentTextOptions & { schema: TSchema },
): Promise<z.output<TSchema>> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) throw invalidProfileError(inference);
  if (inference.route === "local") {
    try {
      const text = await localChat(options, true);
      return options.schema.parse(parseLocalJson(text));
    } catch (error) {
      if (!canFallbackToHosted(inference)) throw error;
      warnLocalFallback(error);
      return generateAiObject({
        ...textRequest(options),
        schema: options.schema,
        route: "hosted",
      });
    }
  }
  return generateAiObject({
    ...textRequest(options),
    schema: options.schema,
    route: inference.route === "open-source" ? "open-source" : "hosted",
  });
}

export async function* streamParentText(
  options: ParentTextOptions,
): AsyncGenerator<string, void, unknown> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) throw invalidProfileError(inference);
  if (inference.route === "local") {
    let emitted = false;
    try {
      for await (const piece of localStream(options)) {
        emitted = true;
        yield piece;
      }
      return;
    } catch (error) {
      if (emitted || !canFallbackToHosted(inference)) throw error;
      warnLocalFallback(error);
    }
  }
  yield* streamAiText({
    ...textRequest(options),
    route: inference.route === "open-source" ? "open-source" : "hosted",
  });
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
