#!/usr/bin/env tsx
/**
 * Generate candidate teacher examples through the configured parent provider.
 * Candidates are written with reviewer.status="pending" and are never treated
 * as human-verified or eligible for training until a human approves them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TEACHER_CATEGORIES,
  generateTeacherCandidates,
  partitionTeacherCandidates,
} from "../../src/lib/mmi/parent/teacher-pipeline.server";

const args = process.argv.slice(2);
const categoryArg = args.find((arg) => arg.startsWith("--category="))?.split("=")[1];
const countArg = Number(args.find((arg) => arg.startsWith("--count="))?.split("=")[1] ?? "10");
const category = (categoryArg ?? "south-african-recipes") as (typeof TEACHER_CATEGORIES)[number];

if (!TEACHER_CATEGORIES.includes(category)) {
  console.error(`Unknown category. Choose one of: ${TEACHER_CATEGORIES.join(", ")}`);
  process.exit(2);
}

if (!process.env["LOVABLE_API_KEY"] && !process.env["LOVABLE_AI_API_KEY"]) {
  console.error("LOVABLE_API_KEY is not configured; no teacher candidates were generated.");
  process.exit(2);
}

const candidates = await generateTeacherCandidates(
  category,
  Number.isFinite(countArg) ? countArg : 10,
);
const { validated, quarantined } = partitionTeacherCandidates(candidates);
const directory = resolve("data/mmi/teacher");
mkdirSync(directory, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const files = {
  candidates: resolve(directory, `candidates-${category}-${stamp}.jsonl`),
  validated: resolve(directory, `validated-${category}-${stamp}.jsonl`),
  quarantined: resolve(directory, `quarantined-${category}-${stamp}.jsonl`),
};
writeFileSync(files.candidates, `${candidates.map((item) => JSON.stringify(item)).join("\n")}\n`);
writeFileSync(files.validated, `${validated.map((item) => JSON.stringify(item)).join("\n")}\n`);
writeFileSync(files.quarantined, `${quarantined.map((item) => JSON.stringify(item)).join("\n")}\n`);
console.log(
  JSON.stringify(
    {
      category,
      generated: candidates.length,
      validated: validated.length,
      quarantined: quarantined.length,
      humanVerified: 0,
      files,
      note: "Candidates only. A named human must approve examples before training export.",
    },
    null,
    2,
  ),
);
