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
import {
  describeLocalEndpoint,
  modelTier,
  modelTierLabel,
  resolveLocalEndpoint,
  verifyServedModel,
  type LocalEndpointDescription,
  type LocalModelTier,
} from "../local-endpoint.server";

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
  tier: LocalModelTier;
  endpoint: LocalEndpointDescription;
};

function localModel(): string {
  const endpoint = resolveLocalEndpoint("local");
  return endpoint.ok ? endpoint.model : "";
}

function endpointDescriptionFor(route: MmiModelRoute): LocalEndpointDescription {
  if (route === "local") return describeLocalEndpoint("local");
  if (route === "open-source") return describeLocalEndpoint("open-source");
  return {
    configured: false,
    source: "hosted",
    model: null,
    tier: "unknown",
    secure: true,
    reason: null,
  };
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
  const endpoint = endpointDescriptionFor(inference.route);
  const local = inference.route === "local" && Boolean(inference.endpoint);
  if (local) {
    const model = inference.model ?? localModel();
    const tier = modelTier(model);
    return {
      configured: inference.ready,
      provider: "local",
      label: `Local Qwen CPU (${modelTierLabel(tier)})`,
      model,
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
      tier,
      endpoint,
    };
  }
  const provider = providerId(config.textProvider);
  const model =
    inference.route === "open-source" ? (inference.model ?? config.textModel) : config.textModel;
  const tier = inference.route === "open-source" ? modelTier(model) : "unknown";
  return {
    configured: config.configured && inference.ready,
    provider,
    label:
      inference.route === "open-source"
        ? `Self-hosted open-source AI (${modelTierLabel(tier)})`
        : config.textProvider,
    model,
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
    tier,
    endpoint,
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

function localHeaders(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

function localBody(
  options: ParentTextOptions,
  model: string,
  jsonMode: boolean,
  stream: boolean,
): string {
  return JSON.stringify({
    model,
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

function assertLocalModel(responseModel: unknown, requestedModel: string): void {
  if (
    typeof responseModel === "string" &&
    responseModel.trim() &&
    responseModel.trim() !== requestedModel
  ) {
    throw new Error("local_parent_model_mismatch");
  }
}

async function verifiedLocalEndpoint() {
  const endpoint = resolveLocalEndpoint("local");
  if (!endpoint.ok) {
    throw new Error(`local_parent_configuration_invalid: ${endpoint.reason}`);
  }
  const verification = await verifyServedModel(endpoint.baseUrl, endpoint.model, endpoint.apiKey);
  if (!verification.ok) {
    throw new Error(`local_parent_model_unavailable: ${verification.reason}`);
  }
  return endpoint;
}

async function localChat(options: ParentTextOptions, jsonMode: boolean): Promise<string> {
  const inference = getMmiInferenceConfig();
  if (!inference.ready) {
    throw new Error(`inference_profile_invalid: ${inference.issues.join(",")}`);
  }
  const endpoint = await verifiedLocalEndpoint();
  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: "POST",
      headers: localHeaders(endpoint.apiKey),
      body: localBody(options, endpoint.model, jsonMode, false),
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
  assertLocalModel((result as { model?: unknown }).model, endpoint.model);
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
  const endpoint = await verifiedLocalEndpoint();

  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: "POST",
      headers: localHeaders(endpoint.apiKey),
      body: localBody(options, endpoint.model, false, true),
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
        assertLocalModel(parsed.model, endpoint.model);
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
