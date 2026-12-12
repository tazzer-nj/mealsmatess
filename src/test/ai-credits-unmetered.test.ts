import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminConfigured: false,
  rpc: vi.fn(),
}));

vi.mock("@/server/firebase-admin", () => ({
  getFirebaseAdminConfigStatus: () => ({ configured: mocks.adminConfigured }),
  firebaseAdmin: { rpc: mocks.rpc },
}));

import { assertAiCreditAvailable, requireAiCredit } from "@/lib/ai-credits.server";

const ENV_KEYS = [
  "MMI_LOCAL_UNMETERED",
  "MMI_LOCAL_ENDPOINT",
  "MMI_INFERENCE_PROFILE",
  "VERCEL",
  "VERCEL_ENV",
  "NODE_ENV",
];

beforeEach(() => {
  mocks.adminConfigured = false;
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation((fn: string) =>
    Promise.resolve(
      fn === "consume_ai_credit"
        ? { data: { allowed: true, premium: false, used: 1, limit: 10, remaining: 9 }, error: null }
        : { data: { isPremium: false, freeRemaining: 5, freeLimit: 10 }, error: null },
    ),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
});

describe("MMI local unmetered guard", () => {
  it("allows local unmetered use only without Firebase Admin", async () => {
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    const result = await requireAiCredit("local-user");
    expect(result.allowed).toBe(true);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("enforces quota when Firebase Admin is available", async () => {
    mocks.adminConfigured = true;
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    await requireAiCredit("configured-user");
    expect(mocks.rpc).toHaveBeenCalledWith(
      "consume_ai_credit",
      expect.objectContaining({ _user_id: "configured-user" }),
    );
  });

  it("ignores the flag on Vercel", async () => {
    mocks.adminConfigured = true;
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("VERCEL", "1");
    await requireAiCredit("vercel-user");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("ignores the flag in a production runtime", async () => {
    mocks.adminConfigured = true;
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("NODE_ENV", "production");
    await requireAiCredit("production-user");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("ignores the flag for the production vLLM profile", async () => {
    mocks.adminConfigured = true;
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("MMI_INFERENCE_PROFILE", "production-vllm");
    await requireAiCredit("profile-user");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("does not skip the pre-generation quota check on Vercel", async () => {
    mocks.adminConfigured = true;
    vi.stubEnv("MMI_LOCAL_UNMETERED", "true");
    vi.stubEnv("MMI_LOCAL_ENDPOINT", "http://127.0.0.1:8000/v1");
    vi.stubEnv("VERCEL", "1");
    await assertAiCreditAvailable("vercel-user", { feature: "recipe" });
    expect(mocks.rpc).toHaveBeenCalledWith(
      "get_free_quota",
      expect.objectContaining({ _user_id: "vercel-user", _feature: "recipe" }),
    );
  });
});
