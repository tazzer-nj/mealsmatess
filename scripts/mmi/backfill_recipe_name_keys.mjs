#!/usr/bin/env node
/**
 * One-time backfill for recipes created before name_key existed.
 *
 * Requires FIREBASE_SERVICE_ACCOUNT_JSON (the same service account used by the
 * server) and should be run with --dry-run first. This script only writes the
 * derived name_key field; it does not change recipe content.
 */
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const dryRun = process.argv.includes("--dry-run");
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) {
  console.error("Set FIREBASE_SERVICE_ACCOUNT_JSON before running this backfill.");
  process.exit(2);
}

function recipeNameKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(raw)) });
const db = getFirestore(app);
let last = null;
let scanned = 0;
let updated = 0;
for (;;) {
  let query = db.collection("recipes").orderBy("__name__").limit(500);
  if (last) query = query.startAfter(last);
  const snapshot = await query.get();
  if (snapshot.empty) break;
  const batch = db.batch();
  let batchWrites = 0;
  for (const doc of snapshot.docs) {
    scanned += 1;
    const data = doc.data();
    const key = recipeNameKey(data.name);
    if (!key || data.name_key === key) continue;
    if (!dryRun) batch.update(doc.ref, { name_key: key });
    updated += 1;
    batchWrites += 1;
  }
  if (!dryRun && batchWrites > 0) await batch.commit();
  last = snapshot.docs.at(-1);
  console.log(`Scanned ${scanned}; ${dryRun ? "would update" : "updated"} ${updated}.`);
}
console.log(
  JSON.stringify({ dryRun, scanned, updated, table: "recipes" }, null, 2),
);
