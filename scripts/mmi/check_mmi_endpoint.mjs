#!/usr/bin/env node
/**
 * Verify an independently hosted MMI / OpenAI-compatible inference endpoint.
 *
 * Usage:
 *   MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
 *     --base-url https://mmi.example.com/v1 --model qwen2.5-7b-instruct
 *
 * The script never prints the API key. It checks health, readiness, model
 * listing, one real chat completion and one real SSE stream. Exit code 0 means
 * all required checks passed. Remote endpoints must use HTTPS; pass
 * --allow-http-localhost (or --allow-insecure-localhost) only for local tests.
 */
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};

const baseUrl = String(value("--base-url", process.env.MMI_BASE_URL ?? ""))
  .replace(/\/+$/, "")
  .replace(/\/chat\/completions$/, "");
const model = String(value("--model", process.env.MMI_MODEL ?? "")).trim();
const apiKey = (process.env.MMI_API_KEY ?? process.env.OPEN_SOURCE_AI_API_KEY ?? "").trim();
const timeoutMs = Number(value("--timeout-ms", "30000"));
const output = value("--output", "");
const allowHttpLocalhost =
  args.includes("--allow-http-localhost") || args.includes("--allow-insecure-localhost");
const skipStream = args.includes("--skip-stream");

if (!baseUrl) {
  console.error("Provide --base-url or MMI_BASE_URL.");
  process.exit(2);
}
if (!model) {
  console.error("Provide --model or MMI_MODEL.");
  process.exit(2);
}

const origin = (() => {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return "";
  }
})();
const localhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(baseUrl);
if (!baseUrl.startsWith("https://") && !(allowHttpLocalhost && localhost)) {
  console.error(
    "The MMI inference endpoint must use HTTPS. Use --allow-http-localhost (or --allow-insecure-localhost) only for local tests.",
  );
  process.exit(2);
}

const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

async function request(url, init = {}) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      url,
      status: response.status,
      ok: response.ok,
      latencyMs: Date.now() - started,
      response,
    };
  } catch (error) {
    return {
      url,
      status: 0,
      ok: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.name : "UnknownError",
    };
  }
}

const checks = [];

const healthUrls = [...new Set([`${origin}/health`, `${baseUrl}/health`].filter(Boolean))];
let health;
for (const url of healthUrls) {
  health = await request(url);
  if (health.ok) break;
}
checks.push({
  name: "health",
  ok: Boolean(health?.ok),
  status: health?.status ?? 0,
  latencyMs: health?.latencyMs ?? 0,
  url: health?.url,
  ...(health?.error ? { error: health.error } : {}),
});

const modelsUrl = `${baseUrl}/models`;
const models = await request(modelsUrl);
let listedModels = [];
if (models.ok) {
  const payload = await models.response.json().catch(() => null);
  listedModels = Array.isArray(payload?.data)
    ? payload.data.map((item) => String(item?.id ?? "")).filter(Boolean)
    : [];
}
checks.push({
  name: "models",
  ok: models.ok && listedModels.length > 0 && listedModels.includes(model),
  status: models.status,
  latencyMs: models.latencyMs,
  url: modelsUrl,
  modelListed: listedModels.includes(model),
  modelCount: listedModels.length,
  ...(models.error ? { error: models.error } : {}),
});

const readinessUrl = `${origin}/ready`;
const readiness = await request(readinessUrl);
const readinessFallback = readiness.status === 404;
checks.push({
  name: "readiness",
  ok: readinessFallback ? health.ok && models.ok : readiness.ok,
  status: readinessFallback ? models.status : readiness.status,
  latencyMs: readiness.latencyMs,
  url: readinessFallback ? modelsUrl : readinessUrl,
  fallback: readinessFallback,
  ...(readiness.error && !readinessFallback ? { error: readiness.error } : {}),
});

const chat = await request(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model,
    messages: [
      { role: "system", content: "Reply with exactly one word: ok" },
      { role: "user", content: "Health check." },
    ],
    max_tokens: 8,
    temperature: 0,
  }),
});
let reply = "";
if (chat.ok) {
  const payload = await chat.response.json().catch(() => null);
  const content = payload?.choices?.[0]?.message?.content;
  reply = typeof content === "string" ? content.trim() : "";
}
checks.push({
  name: "chat",
  ok: chat.ok && reply.length > 0,
  status: chat.status,
  latencyMs: chat.latencyMs,
  url: `${baseUrl}/chat/completions`,
  replyPreview: reply.slice(0, 80),
  ...(chat.error ? { error: chat.error } : {}),
});

if (!skipStream) {
  const stream = await request(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "Reply with exactly one word: ok" }],
      max_tokens: 16,
      temperature: 0,
      stream: true,
    }),
  });
  let streamText = "";
  let sawDone = false;
  if (stream.ok && stream.response.body) {
    const reader = stream.response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") {
            sawDone = true;
            continue;
          }
          if (!payload) continue;
          try {
            const parsed = JSON.parse(payload);
            const content =
              parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content;
            if (typeof content === "string") streamText += content;
          } catch {
            // Ignore non-JSON SSE comments and partial frames.
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  checks.push({
    name: "stream",
    ok: stream.ok && streamText.length > 0 && sawDone,
    status: stream.status,
    latencyMs: stream.latencyMs,
    url: `${baseUrl}/chat/completions`,
    sawDone,
    replyPreview: streamText.slice(0, 80),
    ...(stream.error ? { error: stream.error } : {}),
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  model,
  apiKeyConfigured: Boolean(apiKey),
  passed: checks.every((check) => check.ok),
  checks,
};

if (output) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { dirname } = await import("node:path");
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(summary, null, 2)}\n`);
}
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.passed ? 0 : 1);
