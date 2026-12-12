export type MmiInferenceProfile = "local-cpu" | "production-vllm" | "hosted";
export type MmiModelRoute = "auto" | "open-source" | "hosted" | "local";

export type MmiInferenceConfig = {
  profile: MmiInferenceProfile;
  profileSource: "explicit" | "inferred";
  route: MmiModelRoute;
  endpoint: string | null;
  model: string | null;
  secure: boolean;
  ready: boolean;
  issues: string[];
};

const PROFILES = new Set<MmiInferenceProfile>(["local-cpu", "production-vllm", "hosted"]);
const ROUTES = new Set<MmiModelRoute>(["auto", "open-source", "hosted", "local"]);

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

export function isSecureInferenceEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHostname(url.hostname))
    );
  } catch {
    return false;
  }
}

function inferProfile(localEndpoint: string, openSourceBaseUrl: string): MmiInferenceProfile {
  if (localEndpoint) return "local-cpu";
  if (openSourceBaseUrl) return "production-vllm";
  return "hosted";
}

/**
 * Server-only inference routing. This is intentionally independent of the AI
 * client so status, routing and deployment validation cannot disagree.
 */
export function getMmiInferenceConfig(): MmiInferenceConfig {
  const localEndpoint = withoutTrailingSlash(env("MMI_LOCAL_ENDPOINT"));
  const openSourceBaseUrl = withoutTrailingSlash(env("OPEN_SOURCE_AI_BASE_URL"));
  const explicitProfile = env("MMI_INFERENCE_PROFILE");
  const explicitRoute = env("MMI_MODEL_ROUTE");
  const issues: string[] = [];

  let profile: MmiInferenceProfile;
  let profileSource: MmiInferenceConfig["profileSource"];
  if (explicitProfile) {
    profileSource = "explicit";
    if (PROFILES.has(explicitProfile as MmiInferenceProfile)) {
      profile = explicitProfile as MmiInferenceProfile;
    } else {
      profile = inferProfile(localEndpoint, openSourceBaseUrl);
      issues.push("invalid_inference_profile");
    }
  } else {
    profileSource = "inferred";
    profile = inferProfile(localEndpoint, openSourceBaseUrl);
  }

  let route: MmiModelRoute;
  if (explicitRoute) {
    if (ROUTES.has(explicitRoute as MmiModelRoute)) {
      route = explicitRoute as MmiModelRoute;
    } else {
      route = "auto";
      issues.push("invalid_model_route");
    }
  } else {
    route = "auto";
  }
  if (route === "auto") {
    route =
      profile === "production-vllm" ? "open-source" : profile === "local-cpu" ? "local" : "hosted";
  }

  const endpoint =
    route === "local" ? localEndpoint : route === "open-source" ? openSourceBaseUrl : null;
  const model =
    route === "local"
      ? env("MMI_LOCAL_MODEL") || "qwen2.5-0.5b-instruct"
      : route === "open-source"
        ? env("OPEN_SOURCE_AI_MODEL")
        : null;
  const secure = endpoint ? isSecureInferenceEndpoint(endpoint) : true;

  if (route === "local") {
    if (!localEndpoint) issues.push("missing_local_endpoint");
    if (localEndpoint && !secure) issues.push("insecure_local_endpoint");
    if (profile !== "local-cpu") issues.push("local_route_not_allowed");
  }

  if (route === "open-source") {
    if (!openSourceBaseUrl) issues.push("missing_open_source_base_url");
    if (!model) issues.push("missing_open_source_model");
    if (openSourceBaseUrl && !secure) issues.push("insecure_open_source_base_url");
  }

  if (profile === "production-vllm") {
    if (localEndpoint) issues.push("local_endpoint_must_be_unset_in_production");
    if (env("MMI_LOCAL_UNMETERED") === "true") {
      issues.push("unmetered_must_be_disabled_in_production");
    }
  }

  return {
    profile,
    profileSource,
    route,
    endpoint: endpoint || null,
    model: model || null,
    secure,
    ready: issues.length === 0,
    issues,
  };
}

export function getMmiModelRoute(): MmiModelRoute {
  return getMmiInferenceConfig().route;
}
