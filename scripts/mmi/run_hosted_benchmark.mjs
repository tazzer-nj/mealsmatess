#!/usr/bin/env node
/**
 * Run the candidate MMI evaluation set against the current hosted Mia endpoint.
 *
 * This is the baseline comparator for local models. It requires a short-lived
 * Firebase ID token and a deployed endpoint. It never prints the token and
 * never writes production data.
 *
 * Usage:
 *   MMI_BENCHMARK_TOKEN="<firebase-id-token>" \
 *   node scripts/mmi/run_hosted_benchmark.mjs --limit 20 --stride 50 \
 *     --output data/mmi/results/hosted-baseline.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
function value(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}
const baseUrl = String(value("--base-url", "https://mealsmates.site")).replace(/\/$/, "");
const token = process.env.MMI_BENCHMARK_TOKEN?.trim();
const casesPath = value("--cases", "data/mmi/eval-candidates.jsonl");
const output = value("--output", "data/mmi/results/hosted-baseline.json");
const limit = Number(value("--limit", "20"));
const stride = Number(value("--stride", "0"));
const timeoutMs = Number(value("--timeout-ms", "60000"));

if (!token) {
  console.error("Set MMI_BENCHMARK_TOKEN to a short-lived Firebase ID token.");
  process.exit(2);
}

const allCases = readFileSync(casesPath, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const selected = (stride > 0 ? allCases.filter((_, index) => index % stride === 0) : allCases).slice(
  0,
  limit,
);

function score(testCase, reply) {
  const failures = [];
  const text = reply.toLowerCase();
  if (!text.trim()) failures.push("empty response");
  for (const phrase of testCase.expected?.mustInclude ?? []) {
    if (!text.includes(phrase.toLowerCase())) failures.push(`missing: ${phrase}`);
  }
  const anyOf = testCase.expected?.mustIncludeAny ?? [];
  if (anyOf.length > 0 && !anyOf.some((phrase) => text.includes(phrase.toLowerCase()))) {
    failures.push(`missing any of: ${anyOf.join(", ")}`);
  }
  for (const phrase of testCase.expected?.mustNotInclude ?? []) {
    if (text.includes(phrase.toLowerCase())) failures.push(`forbidden: ${phrase}`);
  }
  if (testCase.expected?.pattern && !new RegExp(testCase.expected.pattern, "i").test(reply)) {
    failures.push(`pattern did not match: ${testCase.expected.pattern}`);
  }
  return failures;
}

function p95(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}

const results = [];
for (const [index, testCase] of selected.entries()) {
  const started = Date.now();
  let status = 0;
  let reply = "";
  let error = "";
  try {
    const response = await fetch(`${baseUrl}/api/mia`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Device-Fingerprint": "mmi-hosted-benchmark",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: testCase.input }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    const payload = await response.json().catch(() => null);
    reply = typeof payload?.reply === "string" ? payload.reply : "";
    error = typeof payload?.error === "string" ? payload.error : "";
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const latencyMs = Date.now() - started;
  const failures = score(testCase, reply);
  results.push({
    id: testCase.id,
    task: testCase.task,
    category: testCase.category,
    input: testCase.input,
    status,
    error,
    reply,
    passed: status === 200 && failures.length === 0,
    failures,
    latencyMs,
  });
  console.log(
    `[${index + 1}/${selected.length}] ${results.at(-1).passed ? "PASS" : "FAIL"} ${testCase.id} ${latencyMs}ms status=${status}`,
  );
}

const passed = results.filter((result) => result.passed).length;
const summary = {
  endpoint: baseUrl,
  generatedAt: new Date().toISOString(),
  totalCases: results.length,
  passed,
  failed: results.length - passed,
  passRate: results.length === 0 ? 0 : passed / results.length,
  p95LatencyMs: p95(results.map((result) => result.latencyMs)),
  httpFailures: results.filter((result) => result.status !== 200).length,
  note:
    "Hosted baseline. Candidate cases are not human-verified unless their verifiedBy field is non-empty.",
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify({ summary, results }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
process.exit(passed === results.length ? 0 : 1);
