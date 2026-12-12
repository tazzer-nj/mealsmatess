#!/usr/bin/env node
/**
 * Human review queue for MMI evaluation cases.
 *
 * This script never marks a case verified automatically. It only writes
 * verifiedBy/verifiedAt when a person types "y" for that case. Use it in small
 * batches and review the expected answer against a source.
 *
 * Usage:
 *   node scripts/mmi/review_eval_cases.mjs --limit 25 --reviewer "Your Name"
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const args = process.argv.slice(2);
const limitIndex = args.indexOf("--limit");
const reviewerIndex = args.indexOf("--reviewer");
const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : 25;
const reviewer = reviewerIndex >= 0 ? args[reviewerIndex + 1] : "human-reviewer";
const path = "data/mmi/eval-candidates.jsonl";

if (!Number.isInteger(limit) || limit < 1) {
  console.error("--limit must be a positive integer");
  process.exit(2);
}
if (!input.isTTY) {
  console.error("This review tool needs an interactive terminal.");
  process.exit(2);
}

const rows = readFileSync(path, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const pending = rows.filter((row) => row.reviewStatus === "pending-human-review").slice(0, limit);
if (pending.length === 0) {
  console.log("No pending cases.");
  process.exit(0);
}

const rl = createInterface({ input, output });
let approved = 0;
let rejected = 0;
try {
  for (const [index, row] of pending.entries()) {
    console.log(`\n[${index + 1}/${pending.length}] ${row.id} (${row.task}, ${row.category})`);
    console.log(`Q: ${row.input}`);
    console.log(`Expected: ${JSON.stringify(row.expected)}`);
    console.log(`Source: ${row.source}`);
    const answer = (await rl.question("Verify this case? [y]es / [n]o / [s]kip / [q]uit: "))
      .trim()
      .toLowerCase();
    if (answer === "q") break;
    if (answer === "s") continue;
    if (answer === "y") {
      row.verifiedBy = reviewer;
      row.verifiedAt = new Date().toISOString();
      row.reviewStatus = "human-verified";
      approved += 1;
    } else if (answer === "n") {
      row.verifiedBy = reviewer;
      row.verifiedAt = new Date().toISOString();
      row.reviewStatus = "rejected";
      rejected += 1;
    }
  }
} finally {
  rl.close();
  writeFileSync(path, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
}

const verified = rows.filter((row) => row.reviewStatus === "human-verified").length;
console.log(
  `\nApproved ${approved}; rejected ${rejected}; verified total ${verified}/${rows.length}.`,
);
