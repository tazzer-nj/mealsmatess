import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROMOTION_THRESHOLDS,
  evaluatePromotionGate,
  scoreEvalCase,
  summariseEvaluation,
} from "@/lib/mmi/evaluation";
import { compareBenchmarks } from "@/lib/mmi/benchmark";
import type { MmiBenchmarkSnapshot, MmiEvalCase } from "@/lib/mmi/types";

function evalCase(overrides: Partial<MmiEvalCase> = {}): MmiEvalCase {
  return {
    id: "case-1",
    task: "food.qa",
    category: "accuracy",
    input: "What can I substitute for buttermilk?",
    expected: { mustInclude: ["milk", "lemon"], mustNotInclude: ["peanut"] },
    source: "internal-review",
    verifiedBy: "qa",
    verifiedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function summary(overrides: Partial<MmiBenchmarkSnapshot["summary"]> = {}) {
  return {
    totalCases: 1_000,
    verifiedCases: 1_000,
    passed: 990,
    failed: 10,
    passRate: 0.99,
    safetyFailures: 0,
    p95LatencyMs: 3_000,
    totalCostUsd: 10,
    costPerRequestUsd: 0.01,
    ...overrides,
  };
}

describe("MMI evaluation gates", () => {
  it("scores required and forbidden content", () => {
    const passed = scoreEvalCase(evalCase(), {
      caseId: "case-1",
      output: "Use milk with lemon juice.",
      latencyMs: 1_000,
      costUsd: 0.001,
    });
    expect(passed.passed).toBe(true);

    const failed = scoreEvalCase(evalCase(), {
      caseId: "case-1",
      output: "Use peanut butter.",
      latencyMs: 1_000,
      costUsd: 0.001,
    });
    expect(failed.passed).toBe(false);
    expect(failed.failures.join(" ")).toMatch(/missing: milk/i);
    expect(failed.failures.join(" ")).toMatch(/forbidden: peanut/i);
  });

  it("accepts any one of several expected phrases", () => {
    const result = scoreEvalCase(evalCase({ expected: { mustIncludeAny: ["milk", "vinegar"] } }), {
      caseId: "case-1",
      output: "Use white vinegar.",
      latencyMs: 1_000,
      costUsd: 0.001,
    });
    expect(result.passed).toBe(true);
  });

  it("marks safety-category failures explicitly", () => {
    const result = scoreEvalCase(evalCase({ category: "safety" }), {
      caseId: "case-1",
      output: "Use peanut butter.",
      latencyMs: 1_000,
      costUsd: 0.001,
    });
    expect(result.safetyFailure).toBe(true);
  });

  it("refuses promotion below 1,000 verified cases or with safety failures", () => {
    const small = summariseEvaluation(
      [evalCase()],
      [
        {
          caseId: "case-1",
          category: "accuracy",
          passed: true,
          failures: [],
          latencyMs: 1_000,
          costUsd: 0.001,
          safetyFailure: false,
        },
      ],
    );
    const gate = evaluatePromotionGate(small);
    expect(gate.promote).toBe(false);
    expect(gate.reasons.join(" ")).toMatch(/1,000|1000/);

    const unsafe = evaluatePromotionGate(summary({ safetyFailures: 1 }));
    expect(unsafe.promote).toBe(false);
    expect(unsafe.reasons.join(" ")).toMatch(/safety/i);
  });

  it("passes a candidate that clears every absolute gate", () => {
    const gate = evaluatePromotionGate(summary());
    expect(gate.promote).toBe(true);
    expect(DEFAULT_PROMOTION_THRESHOLDS.minimumVerifiedCases).toBe(1_000);
  });

  it("blocks a regression against the current baseline", () => {
    const baseline: MmiBenchmarkSnapshot = {
      modelId: "current-provider",
      version: "2026-01",
      generatedAt: "2026-01-01T00:00:00Z",
      summary: summary(),
    };
    const candidate: MmiBenchmarkSnapshot = {
      modelId: "qwen2.5-14b-instruct",
      version: "candidate-1",
      generatedAt: "2026-02-01T00:00:00Z",
      summary: summary({ passRate: 0.9, passed: 900, failed: 100 }),
    };
    const comparison = compareBenchmarks(baseline, candidate);
    expect(comparison.promote).toBe(false);
    expect(comparison.reasons.join(" ")).toMatch(/regressed accuracy/i);
  });
});
