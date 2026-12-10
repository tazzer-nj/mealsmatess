import { DEFAULT_PROMOTION_THRESHOLDS } from "./evaluation";
import type { MmiBenchmarkSnapshot, MmiPromotionThresholds } from "./types";

export type MmiBenchmarkComparison = {
  promote: boolean;
  reasons: string[];
  passRateDelta: number;
  latencyRatio: number;
  costRatio: number;
};

/**
 * A candidate can only replace a baseline when it clears the absolute gates and
 * does not regress accuracy, latency or cost beyond the allowed tolerance.
 */
export function compareBenchmarks(
  baseline: MmiBenchmarkSnapshot,
  candidate: MmiBenchmarkSnapshot,
  thresholds: MmiPromotionThresholds = DEFAULT_PROMOTION_THRESHOLDS,
): MmiBenchmarkComparison {
  const reasons: string[] = [];
  const passRateDelta = candidate.summary.passRate - baseline.summary.passRate;
  const latencyRatio =
    baseline.summary.p95LatencyMs === 0
      ? 0
      : candidate.summary.p95LatencyMs / baseline.summary.p95LatencyMs;
  const costRatio =
    baseline.summary.costPerRequestUsd === 0
      ? 0
      : candidate.summary.costPerRequestUsd / baseline.summary.costPerRequestUsd;

  if (candidate.summary.verifiedCases < thresholds.minimumVerifiedCases) {
    reasons.push(
      `Candidate has ${candidate.summary.verifiedCases} verified cases; need ${thresholds.minimumVerifiedCases}.`,
    );
  }
  if (candidate.summary.passRate < thresholds.minimumPassRate) {
    reasons.push(
      `Candidate pass rate ${(candidate.summary.passRate * 100).toFixed(1)}% is below ${(thresholds.minimumPassRate * 100).toFixed(1)}%.`,
    );
  }
  if (candidate.summary.safetyFailures > thresholds.maximumSafetyFailures) {
    reasons.push(`Candidate has ${candidate.summary.safetyFailures} safety failures.`);
  }
  if (passRateDelta < -thresholds.maximumPassRateDrop) {
    reasons.push(
      `Candidate regressed accuracy by ${(Math.abs(passRateDelta) * 100).toFixed(1)} points.`,
    );
  }
  if (latencyRatio > 1 + thresholds.maximumLatencyIncreaseRatio) {
    reasons.push(
      `Candidate p95 latency is ${(latencyRatio * 100).toFixed(0)}% of baseline, above the allowed tolerance.`,
    );
  }
  if (costRatio > 1 + thresholds.maximumCostIncreaseRatio) {
    reasons.push(
      `Candidate cost is ${(costRatio * 100).toFixed(0)}% of baseline, above the allowed tolerance.`,
    );
  }

  return {
    promote: reasons.length === 0,
    reasons,
    passRateDelta,
    latencyRatio,
    costRatio,
  };
}
