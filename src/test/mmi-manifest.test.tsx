import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MmiTab } from "@/components/admin/mmi-tab";
import manifest from "../../data/mmi/manifest.json";
import type { MmiStatus } from "@/lib/mmi-status.functions";

describe("MMI evidence manifest", () => {
  it("keeps production approval closed while local evidence exists", () => {
    expect(manifest.approvedModels).toBe(0);
    expect(manifest.productionRoutes).toBe(0);
    expect(manifest.candidateEvaluationCases).toBeGreaterThan(0);
    expect(manifest.verifiedEvaluationCases).toBe(0);
  });

  it("records the 0.5B latency experiment and held-out improvement", () => {
    const fast = manifest.benchmarks.find((entry) => entry.file.includes("0.5b-base-48tok"));
    expect(fast).toBeDefined();
    expect(fast?.passed).toBe(fast?.totalCases);
    expect(fast?.p95LatencyMs).toBeLessThan(8_000);

    const base = manifest.lossEvaluations.find((entry) =>
      entry.file.includes("qwen2.5-0.5b-base-test"),
    );
    const lora = manifest.lossEvaluations.find((entry) =>
      entry.file.includes("qwen2.5-0.5b-food-lora-test"),
    );
    expect(base?.meanLoss).toBeGreaterThan(lora?.meanLoss ?? Number.POSITIVE_INFINITY);
  });

  it("renders live parent and router status when supplied", () => {
    const status: MmiStatus = {
      provider: {
        configured: true,
        provider: "lovable",
        label: "Lovable AI",
        model: "test-model",
        serverOnly: true,
        openSourceConfigured: false,
        lovableConfigured: true,
        vercelConfigured: false,
        geminiConfigured: false,
        localConfigured: false,
        profile: "hosted",
        route: "hosted",
        ready: true,
        issues: [],
        secure: true,
        tier: "unknown",
        endpoint: {
          configured: false,
          source: "open-source",
          model: null,
          tier: "unknown",
          secure: true,
          reason: null,
        },
      },
      routerEnabled: true,
      capabilities: [
        {
          id: "recipe.intelligence",
          label: "Recipe intelligence",
          mode: "retrieval",
          tasks: ["recipe.search"],
          safetyCritical: true,
          requiresUserContext: true,
          confidenceThreshold: 0.7,
        },
      ],
      telemetry: {
        requests: 2,
        deterministic: 1,
        parent: 1,
        fallback: 0,
        errors: 0,
        totalLatencyMs: 30,
        maxLatencyMs: 20,
        lastAt: "2026-12-03T12:00:00.000Z",
        byCapability: {},
        byProvider: {},
        averageLatencyMs: 15,
      },
      evaluation: {
        candidateEvaluationCases: 1_100,
        verifiedEvaluationCases: 0,
        approvedModels: 0,
        productionRoutes: 0,
      },
      generatedAt: "2026-12-03T12:00:00.000Z",
    };
    render(<MmiTab parentStatus={status} />);
    expect(screen.getByText("Parent intelligence and router")).toBeTruthy();
    expect(screen.getByText("Parent configured")).toBeTruthy();
    expect(screen.getByText("Lovable AI")).toBeTruthy();
    expect(screen.getByText("Recipe intelligence")).toBeTruthy();
  });

  it("renders the admin evidence without inventing verification", () => {
    render(<MmiTab />);
    expect(screen.getByText("Phase 3 — local experiments; self-hosted path prepared")).toBeTruthy();
    expect(screen.getByText("Training and data provenance")).toBeTruthy();
    expect(screen.getByText(/validated recipes/)).toBeTruthy();
    expect(screen.getByText(/No evaluation case is human-verified yet/)).toBeTruthy();
  });
});
