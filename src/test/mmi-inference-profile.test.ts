import { afterEach, describe, expect, it, vi } from "vitest";
import { MMI_CAPABILITIES } from "@/lib/mmi/capabilities";
import { getMmiInferenceConfig } from "@/lib/mmi/parent/inference-profile.server";
import { selectMmiEngine } from "@/lib/mmi/parent/model-selector.server";

const ENV_KEYS = [
  "MMI_INFERENCE_PROFILE",
  "MMI_MODEL_ROUTE",
  "MMI_LOCAL_ENDPOINT",
  "MMI_LOCAL_MODEL",
  "MMI_LOCAL_UNMETERED",
  "OPEN_SOURCE_AI_BASE_URL",
  "OPEN_SOURCE_AI_MODEL",
  "OPEN_SOURCE_AI_API_KEY",
];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const key of ENV_KEYS) delete process.env[key];
});

describe("MMI inference profile", () => {
  it("infers the local CPU profile from a loopback endpoint", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    const config = getMmiInferenceConfig();
    expect(config.profile).toBe("local-cpu");
    expect(config.profileSource).toBe("inferred");
    expect(config.route).toBe("local");
    expect(config.ready).toBe(true);
    expect(config.secure).toBe(true);
    expect(config.model).toBe("qwen2.5-0.5b-instruct");
  });

  it("does not silently default the local CPU model", () => {
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.model).toBeNull();
    expect(config.issues).toContain("missing_local_model");
  });

  it("rejects loopback HTTP in a production runtime", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_MODEL", "qwen2.5-0.5b-instruct");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.secure).toBe(false);
    expect(config.issues).toContain("insecure_local_endpoint");
  });

  it("accepts a production HTTPS vLLM profile with an exact model", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    const config = getMmiInferenceConfig();
    expect(config.profile).toBe("production-vllm");
    expect(config.route).toBe("open-source");
    expect(config.ready).toBe(true);
    expect(config.secure).toBe(true);
    expect(config.model).toBe("qwen2.5-7b-instruct");
    expect(config.issues).toEqual([]);
  });

  it("rejects production without an exact model", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.issues).toContain("missing_open_source_model");
  });

  it("rejects an insecure production endpoint", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "http://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.issues).toContain("insecure_open_source_base_url");
  });

  it("rejects local and unmetered settings in production", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.issues).toContain("local_endpoint_must_be_unset_in_production");
    expect(config.issues).toContain("unmetered_must_be_disabled_in_production");
  });

  it("does not let a local profile silently use an open-source route", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "local-cpu");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_MODEL_ROUTE", "open-source");
    const config = getMmiInferenceConfig();
    expect(config.route).toBe("open-source");
    expect(config.endpoint).toBeNull();
    expect(config.ready).toBe(false);
    expect(config.issues).toContain("missing_open_source_base_url");
  });

  it("rejects a local route outside the local profile", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "https://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_MODEL_ROUTE", "local");
    const config = getMmiInferenceConfig();
    expect(config.ready).toBe(false);
    expect(config.issues).toContain("local_route_not_allowed");
  });

  it("blocks parent routing when the production profile is invalid", () => {
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    vi.stubEnv("OPEN_SOURCE_AI_BASE_URL", "http://mmi.example.com/v1");
    vi.stubEnv("OPEN_SOURCE_AI_MODEL", "qwen2.5-7b-instruct");
    const capability = MMI_CAPABILITIES.find((entry) => entry.mode === "parent");
    expect(capability).toBeDefined();
    const selection = selectMmiEngine(capability!, false);
    expect(selection.engine).toBe("blocked");
    expect(selection.reason).toBe("inference_profile_invalid");
  });
});
