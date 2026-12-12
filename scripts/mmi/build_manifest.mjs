#!/usr/bin/env node
/**
 * Build the MMI admin manifest from real local artifacts only.
 * Missing files stay missing; this script never invents a metric.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const readJson = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const readJsonl = (path) =>
  readFileSync(join(root, path), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const candidatePath = "data/mmi/eval-candidates.jsonl";
const candidates = existsSync(join(root, candidatePath)) ? readJsonl(candidatePath) : [];
const verified = candidates.filter(
  (item) => Boolean(item.verifiedBy?.trim()) && Boolean(item.verifiedAt?.trim()),
);

const dataset = existsSync(join(root, "data/mmi/training/manifest.json"))
  ? readJson("data/mmi/training/manifest.json")
  : null;

const trainingPath = "data/mmi/models/qwen2.5-0.5b-food-lora/training-run.json";
const trainingRuns = existsSync(join(root, trainingPath)) ? [readJson(trainingPath)] : [];

const resultsDir = "data/mmi/results";
const resultFiles = existsSync(join(root, resultsDir))
  ? readdirSync(join(root, resultsDir))
      .filter((name) => name.endsWith(".json"))
      .sort()
  : [];
const benchmarks = resultFiles
  .filter((name) => !name.startsWith("loss-"))
  .map((name) => {
    const payload = readJson(join(resultsDir, name));
    return {
      file: `${resultsDir}/${name}`,
      ...payload.summary,
      checksumSha256: createHash("sha256")
        .update(readFileSync(join(root, resultsDir, name)))
        .digest("hex"),
    };
  });
const lossEvaluations = resultFiles
  .filter((name) => name.startsWith("loss-"))
  .map((name) => ({
    file: `${resultsDir}/${name}`,
    ...readJson(join(resultsDir, name)),
  }));

const manifest = {
  generatedAt: new Date().toISOString(),
  candidateEvaluationCases: candidates.length,
  verifiedEvaluationCases: verified.length,
  pendingEvaluationCases: candidates.length - verified.length,
  approvedModels: 0,
  productionRoutes: 0,
  datasets: dataset
    ? {
        validatedRecords: dataset.validatedRecords,
        rejectedRecords: dataset.rejectedRecords,
        splits: dataset.splits,
        sftExamples: dataset.sftExamples,
        source: dataset.source,
        note: dataset.note,
      }
    : null,
  trainingRuns,
  benchmarks,
  lossEvaluations,
  models: [
    {
      id: "qwen2.5-7b-instruct-q4_k_m",
      version: "7B-Instruct Q4_K_M",
      license: "Apache-2.0",
      status: "experimental",
      note: "Historical CPU GGUF benchmark only; no adapter.",
    },
    {
      id: "qwen2.5-0.5b-instruct",
      version: "0.5B-Instruct",
      license: "Apache-2.0",
      status: "experimental",
      note: "CPU base-model latency and quality baseline.",
    },
    {
      id: "qwen2.5-0.5b-food-lora",
      version: "0.5B-Instruct + LoRA r=8",
      license: "Apache-2.0 adapter; CC BY-SA training text",
      status: "experimental",
      note: "40-step CPU LoRA experiment. Not eligible for promotion.",
    },
  ],
  limitations: [
    "No evaluation case is human-verified yet.",
    "No hosted Mia baseline has been run.",
    "The 0.5B adapter is an experiment, not a production model.",
    "Wikibooks training text is CC BY-SA; commercial deployment needs legal review.",
  ],
};

const output = "data/mmi/manifest.json";
writeFileSync(join(root, output), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
  JSON.stringify(
    { output, benchmarks: benchmarks.length, trainingRuns: trainingRuns.length },
    null,
    2,
  ),
);
