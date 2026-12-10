import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MmiTab } from "@/components/admin/mmi-tab";
import manifest from "../../data/mmi/manifest.json";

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

    const base = manifest.lossEvaluations.find((entry) => entry.file.includes("base-test"));
    const lora = manifest.lossEvaluations.find((entry) => entry.file.includes("food-lora-test"));
    expect(base?.meanLoss).toBeGreaterThan(lora?.meanLoss ?? Number.POSITIVE_INFINITY);
  });

  it("renders the admin evidence without inventing verification", () => {
    render(<MmiTab />);
    expect(screen.getByText("Phase 3 — local experiments, production still external")).toBeTruthy();
    expect(screen.getByText("Training and data provenance")).toBeTruthy();
    expect(screen.getByText(/validated recipes/)).toBeTruthy();
    expect(screen.getByText(/No evaluation case is human-verified yet/)).toBeTruthy();
  });
});
