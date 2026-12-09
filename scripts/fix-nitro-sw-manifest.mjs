import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";

// VitePWA writes the final service worker in closeBundle, after Nitro has
// already fingerprinted the public directory. Nitro then serves a truncated
// copy because its manifest still has the previous byte length. Keep the
// generated manifest in sync so the browser can evaluate /sw.js.
const swPath = ".output/public/sw.js";
const serverPath = ".output/server/index.mjs";

// Vercel serves the static output directly, so there is no Nitro asset
// manifest to correct there.
if (process.env.NITRO_PRESET === "vercel") {
  if (existsSync(".vercel/output/static/sw.js")) {
    console.log("[MealMate] Vercel static /sw.js is ready.");
  }
  process.exit(0);
}

if (!existsSync(swPath) || !existsSync(serverPath)) {
  process.exit(0);
}

const sw = readFileSync(swPath);
const stat = statSync(swPath);
const etag = `"${sw.length.toString(16)}-${createHash("sha1").update(sw).digest("base64").replace(/=+$/, "")}"`;
const server = readFileSync(serverPath, "utf8");
const blockPattern = /("\/sw\.js":\s*\{)([\s\S]*?)(\n\s*\},)/;

if (!blockPattern.test(server)) {
  console.warn("[MealMate] /sw.js was not found in the Nitro manifest.");
  process.exit(0);
}

const updated = server.replace(blockPattern, (_match, open, body, close) => {
  const nextBody = body
    .replace(/"etag":\s*"(?:\\.|[^"\\])*"/, `"etag": ${JSON.stringify(etag)}`)
    .replace(/"mtime":\s*"[^"]*"/, `"mtime": ${JSON.stringify(stat.mtime.toISOString())}`)
    .replace(/"size":\s*\d+/, `"size": ${sw.length}`);
  return `${open}${nextBody}${close}`;
});

if (updated === server) {
  console.log("[MealMate] /sw.js manifest already synced.");
  process.exit(0);
}

writeFileSync(serverPath, updated);
console.log(`[MealMate] Synced /sw.js manifest (${sw.length} bytes).`);
