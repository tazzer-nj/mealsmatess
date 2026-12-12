export type LocalEndpointSource = "local" | "open-source";
export type LocalModelTier = "smoke-test" | "production-candidate" | "unknown";
export type LocalEndpointFailure =
  "not_configured" | "invalid_url" | "insecure_endpoint" | "model_not_configured";

type ResolvedEndpoint = {
  ok: true;
  source: LocalEndpointSource;
  baseUrl: string;
  model: string;
  apiKey: string;
  tier: LocalModelTier;
};

type InvalidEndpoint = {
  ok: false;
  source: LocalEndpointSource;
  reason: LocalEndpointFailure;
  tier: "unknown";
};

export type LocalEndpointResolution = ResolvedEndpoint | InvalidEndpoint;

export type ServedModelVerification =
  { ok: true } | { ok: false; reason: "models_unavailable" | "models_empty" | "model_not_served" };

export type LocalEndpointDescription = {
  configured: boolean;
  source: LocalEndpointSource | "hosted";
  model: string | null;
  tier: LocalModelTier;
  secure: boolean;
  reason: LocalEndpointFailure | null;
};

const DEFAULT_OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct:free";
const MODEL_CHECK_TTL_MS = 10 * 60_000;
const MODEL_CHECK_FAILURE_TTL_MS = 30_000;
const modelCheckCache = new Map<string, { expiresAt: number; result: ServedModelVerification }>();

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function normalizeBaseUrl(value: string): string {
  return value
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "");
}

function isOpenRouterUrl(value: string): boolean {
  return /(^|\.)openrouter\.ai($|\/)/i.test(value);
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/**
 * HTTPS is required except for loopback HTTP in a non-production runtime.
 * Keeping this rule in one place prevents one provider path accepting a
 * plaintext endpoint while another rejects it.
 */
export function isEndpointSecure(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      isLoopbackHostname(url.hostname) &&
      process.env.NODE_ENV !== "production"
    );
  } catch {
    return false;
  }
}

export function modelTier(model: string | null | undefined): LocalModelTier {
  const normalized = (model ?? "").toLowerCase();
  if (!normalized) return "unknown";
  if (/(^|[^0-9])(0\.5b|1\.5b|3b)([^0-9]|$)/.test(normalized)) return "smoke-test";
  if (/(^|[^0-9])(7b|8b|14b)([^0-9]|$)/.test(normalized)) return "production-candidate";
  return "unknown";
}

export function modelTierLabel(tier: LocalModelTier): string {
  if (tier === "smoke-test") return "smoke test";
  if (tier === "production-candidate") return "production candidate";
  return "unclassified";
}

function sourceEnv(source: LocalEndpointSource): {
  rawBaseUrl: string;
  rawModel: string;
  apiKey: string;
  allowOpenRouterDefault: boolean;
} {
  if (source === "local") {
    return {
      rawBaseUrl: env("MMI_LOCAL_ENDPOINT"),
      rawModel: env("MMI_LOCAL_MODEL") || env("OPEN_SOURCE_AI_MODEL"),
      apiKey: env("MMI_LOCAL_API_KEY"),
      allowOpenRouterDefault: false,
    };
  }

  const explicitBaseUrl = env("OPEN_SOURCE_AI_BASE_URL");
  const openRouterBaseUrl =
    env("OPENROUTER_BASE_URL") || (env("OPENROUTER_API_KEY") ? "https://openrouter.ai/api/v1" : "");
  const ollamaBaseUrl = env("OLLAMA_BASE_URL")
    ? `${env("OLLAMA_BASE_URL").replace(/\/+$/, "")}/v1`
    : "";
  const rawBaseUrl = explicitBaseUrl || openRouterBaseUrl || ollamaBaseUrl;
  const openRouter = isOpenRouterUrl(rawBaseUrl);

  // A generic self-hosted base URL must name the exact served model. Only the
  // OpenRouter provider keeps its documented free default.
  const rawModel = openRouter
    ? env("OPEN_SOURCE_AI_MODEL") || env("OPENROUTER_MODEL")
    : explicitBaseUrl
      ? env("OPEN_SOURCE_AI_MODEL")
      : env("OLLAMA_MODEL") || env("OPEN_SOURCE_AI_MODEL");

  return {
    rawBaseUrl,
    rawModel,
    apiKey: env("OPEN_SOURCE_AI_API_KEY") || env("OPENROUTER_API_KEY"),
    allowOpenRouterDefault: openRouter,
  };
}

export function resolveLocalEndpoint(
  source: LocalEndpointSource = "local",
): LocalEndpointResolution {
  const config = sourceEnv(source);
  if (!config.rawBaseUrl) {
    return { ok: false, source, reason: "not_configured", tier: "unknown" };
  }

  const baseUrl = normalizeBaseUrl(config.rawBaseUrl);
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return { ok: false, source, reason: "invalid_url", tier: "unknown" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, source, reason: "invalid_url", tier: "unknown" };
  }
  if (!isEndpointSecure(baseUrl)) {
    return { ok: false, source, reason: "insecure_endpoint", tier: "unknown" };
  }

  const model = config.rawModel || (config.allowOpenRouterDefault ? DEFAULT_OPENROUTER_MODEL : "");
  if (!model) {
    return { ok: false, source, reason: "model_not_configured", tier: "unknown" };
  }

  return {
    ok: true,
    source,
    baseUrl,
    model,
    apiKey: config.apiKey,
    tier: modelTier(model),
  };
}

/** Admin/probe-safe descriptor. Never includes the key or the raw URL. */
export function describeLocalEndpoint(
  source: LocalEndpointSource = "local",
): LocalEndpointDescription {
  const resolved = resolveLocalEndpoint(source);
  if (!resolved.ok) {
    return {
      configured: false,
      source,
      model: null,
      tier: "unknown",
      secure: false,
      reason: resolved.reason,
    };
  }
  return {
    configured: true,
    source,
    model: resolved.model,
    tier: resolved.tier,
    secure: true,
    reason: null,
  };
}

export function clearServedModelCache(): void {
  modelCheckCache.clear();
}

/**
 * Confirms that the endpoint serves the exact configured model id. Successful
 * checks are cached for ten minutes; failures are cached briefly so a restarting
 * model host can recover without waiting ten minutes.
 */
export async function verifyServedModel(
  baseUrl: string,
  model: string,
  apiKey = "",
  options?: { timeoutMs?: number },
): Promise<ServedModelVerification> {
  const cacheKey = `${baseUrl}\n${model}`;
  const cached = modelCheckCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  let result: ServedModelVerification;
  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: {
        Accept: "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(options?.timeoutMs ?? 5_000),
    });
    if (!response.ok) {
      result = { ok: false, reason: "models_unavailable" };
    } else {
      const payload = (await response.json()) as { data?: Array<{ id?: unknown }> };
      const ids = Array.isArray(payload.data)
        ? payload.data
            .map((entry) => (typeof entry?.id === "string" ? entry.id.trim() : ""))
            .filter(Boolean)
        : [];
      if (ids.length === 0) result = { ok: false, reason: "models_empty" };
      else if (!ids.includes(model)) result = { ok: false, reason: "model_not_served" };
      else result = { ok: true };
    }
  } catch {
    result = { ok: false, reason: "models_unavailable" };
  }

  modelCheckCache.set(cacheKey, {
    expiresAt: Date.now() + (result.ok ? MODEL_CHECK_TTL_MS : MODEL_CHECK_FAILURE_TTL_MS),
    result,
  });
  return result;
}
