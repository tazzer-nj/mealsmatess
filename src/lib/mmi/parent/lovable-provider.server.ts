import type { z } from "zod";
import {
  generateAiObject,
  generateAiText,
  getAiProviderConfiguration,
} from "@/lib/ai-engine.server";

export type ParentProviderId = "lovable" | "vercel" | "gemini" | "none";

export type ParentProviderStatus = {
  configured: boolean;
  provider: ParentProviderId;
  label: string;
  model: string;
  serverOnly: true;
  lovableConfigured: boolean;
  vercelConfigured: boolean;
  geminiConfigured: boolean;
};

function providerId(label: string): ParentProviderId {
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
  const provider = providerId(config.textProvider);
  return {
    configured: config.configured,
    provider,
    label: config.textProvider,
    model: config.textModel,
    serverOnly: true,
    lovableConfigured: /lovable/i.test(config.textProvider),
    vercelConfigured: /vercel/i.test(config.textProvider),
    geminiConfigured: /gemini|google/i.test(config.textProvider),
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

export async function generateParentText(options: ParentTextOptions): Promise<string> {
  return generateAiText(textRequest(options));
}

export async function generateParentObject<TSchema extends z.ZodTypeAny>(
  options: ParentTextOptions & { schema: TSchema },
): Promise<z.output<TSchema>> {
  return generateAiObject({ ...textRequest(options), schema: options.schema });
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
