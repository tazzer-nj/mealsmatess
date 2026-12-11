import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  text: vi.fn(),
  config: vi.fn(),
}));

vi.mock("@/lib/ai-engine.server", () => ({
  generateAiText: mocks.text,
  generateAiObject: vi.fn(),
  streamAiText: vi.fn(),
  getAiProviderConfiguration: mocks.config,
}));

import { orchestrateParentReply } from "@/lib/mmi/parent/parent-orchestrator.server";
import { resetParentTelemetryForTests } from "@/lib/mmi/parent/parent-telemetry.server";

beforeEach(() => {
  vi.clearAllMocks();
  // Keep unit tests deterministic even when a developer has a local MMI model configured.
  vi.stubEnv("MMI_LOCAL_ENDPOINT", "");
  resetParentTelemetryForTests();
  mocks.config.mockReturnValue({
    configured: true,
    textProvider: "Lovable AI",
    textModel: "test-model",
  });
});

describe("parent orchestrator", () => {
  it("answers a deterministic recipe request without calling the parent", async () => {
    const result = await orchestrateParentReply({
      message: "What ingredients do I need for South African Beef Bobotie?",
      feature: "chat.mia",
      allowDeterministic: true,
    });
    expect(result.provider).toBe("mmi");
    expect(result.reply).toContain("South African Beef Bobotie");
    expect(result.fallbackUsed).toBe(false);
    expect(mocks.text).not.toHaveBeenCalled();
  });

  it("uses the parent for a nutrition request and validates the answer", async () => {
    mocks.text.mockResolvedValue("This is an estimate based on a 100 g serving.");
    const result = await orchestrateParentReply({
      message: "How many calories are in this recipe?",
      feature: "chat.mia",
    });
    expect(result.provider).toBe("lovable");
    expect(result.capability).toBe("nutrition.intelligence");
    expect(result.fallbackUsed).toBe(false);
    expect(mocks.text).toHaveBeenCalledOnce();
  });

  it("returns a safe fallback when the parent fails", async () => {
    mocks.text.mockRejectedValue(new Error("provider timeout"));
    const result = await orchestrateParentReply({
      message: "How many calories are in this recipe?",
      feature: "chat.mia",
    });
    expect(result.fallbackUsed).toBe(true);
    expect(result.reply).toContain("won't guess");
    expect(result.provider).toBe("lovable");
  });

  it("does not invent a parent answer when no provider is configured", async () => {
    mocks.config.mockReturnValue({
      configured: false,
      textProvider: "none",
      textModel: "none",
    });
    const result = await orchestrateParentReply({
      message: "How many calories are in this recipe?",
      feature: "chat.mia",
    });
    expect(result.provider).toBe("none");
    expect(result.fallbackUsed).toBe(true);
    expect(mocks.text).not.toHaveBeenCalled();
  });
});
