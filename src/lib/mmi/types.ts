export type MmiTask =
  | "recipe.generate"
  | "recipe.import"
  | "food.qa"
  | "cooking.assist"
  | "meal.plan"
  | "ingredient.substitute"
  | "nutrition.estimate"
  | "recommendation"
  | "pantry.prioritise"
  | "vision.ingredients"
  | "vision.dish"
  | "image.relevance"
  | "image.generate"
  | "speech.transcribe"
  | "speech.synthesise"
  | "visual.script";

export type MmiEngine =
  "deterministic" | "retrieval" | "generative" | "vision" | "image" | "speech";

export type MmiModality = "text" | "vision" | "audio" | "image";

export type MmiModelStatus = "candidate" | "evaluating" | "approved" | "deprecated";

export type MmiModel = {
  id: string;
  family: string;
  version: string;
  license: string;
  licenseUrl: string;
  parametersB: number;
  contextWindow: number;
  modalities: MmiModality[];
  tasks: MmiTask[];
  minVramGb: number;
  status: MmiModelStatus;
  sourceUrl: string;
  notes: string;
};

export type MmiRoute = {
  task: MmiTask;
  engine: MmiEngine;
  primaryModelId: string | null;
  fallbackModelIds: string[];
  rationale: string;
  productionReady: boolean;
};

export type MmiDatasetKind =
  | "ingredient"
  | "recipe"
  | "nutrition"
  | "substitution"
  | "technique"
  | "food-safety"
  | "user-feedback"
  | "evaluation-case";

export type MmiDatasetSource = {
  name: string;
  url: string;
  license:
    | "public-domain"
    | "cc0"
    | "cc-by"
    | "cc-by-sa"
    | "odbl"
    | "apache-2.0"
    | "mit"
    | "proprietary-permitted";
  retrievedAt: string;
  checksumSha256: string;
};

export type MmiDatasetValidation = {
  status: "unverified" | "machine-checked" | "human-verified" | "rejected";
  reviewer?: string;
  reviewedAt?: string;
  notes?: string;
};

export type MmiDatasetRecord<T = Record<string, unknown>> = {
  id: string;
  kind: MmiDatasetKind;
  provenance: "public-data" | "human" | "ai-generated";
  payload: T;
  source: MmiDatasetSource;
  validation: MmiDatasetValidation;
  createdAt: string;
};

export type MmiEvalCategory =
  "accuracy" | "completeness" | "safety" | "format" | "latency" | "adversarial";

export type MmiEvalCase = {
  id: string;
  task: MmiTask;
  category: MmiEvalCategory;
  input: string;
  expected: {
    mustInclude?: string[];
    mustIncludeAny?: string[];
    mustNotInclude?: string[];
    pattern?: string;
  };
  source: string;
  verifiedBy: string;
  verifiedAt: string;
  reviewStatus?: "pending-human-review" | "human-verified" | "rejected";
  provenance?: "human" | "machine-generated" | "public-data";
};

export type MmiEvalObservation = {
  caseId: string;
  output: string;
  latencyMs: number;
  costUsd: number;
  safetyFailure?: boolean;
};

export type MmiEvalResult = {
  caseId: string;
  category: MmiEvalCategory;
  passed: boolean;
  failures: string[];
  latencyMs: number;
  costUsd: number;
  safetyFailure: boolean;
};

export type MmiEvalSummary = {
  totalCases: number;
  verifiedCases: number;
  passed: number;
  failed: number;
  passRate: number;
  safetyFailures: number;
  p95LatencyMs: number;
  totalCostUsd: number;
  costPerRequestUsd: number;
};

export type MmiBenchmarkSnapshot = {
  modelId: string;
  version: string;
  generatedAt: string;
  summary: MmiEvalSummary;
};

export type MmiPromotionThresholds = {
  minimumVerifiedCases: number;
  minimumPassRate: number;
  maximumSafetyFailures: number;
  maximumP95LatencyMs: number;
  maximumCostPerRequestUsd: number;
  maximumPassRateDrop: number;
  maximumLatencyIncreaseRatio: number;
  maximumCostIncreaseRatio: number;
};
