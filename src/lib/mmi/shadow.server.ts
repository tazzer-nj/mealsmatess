type ShadowMessage = { role: "user" | "assistant"; content: string };

type ShadowInput = {
  messages: ShadowMessage[];
  instructions: string;
};

/**
 * Opt-in shadow traffic for MMI. The production reply is never replaced or
 * delayed: this runs after it, is capped by a short timeout and logs only
 * status/latency metadata, never conversation content.
 */
export function isMmiShadowEnabled(): boolean {
  return (
    process.env.MMI_SHADOW_ENABLED === "true" &&
    Boolean(process.env.MMI_SHADOW_ENDPOINT?.trim())
  );
}

export async function runMiaShadow(input: ShadowInput): Promise<void> {
  if (!isMmiShadowEnabled()) return;
  const endpoint = process.env.MMI_SHADOW_ENDPOINT!.trim();
  const token = process.env.MMI_SHADOW_TOKEN?.trim();
  const timeoutMs = Number(process.env.MMI_SHADOW_TIMEOUT_MS ?? 6_000);
  const started = Date.now();

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        task: "food.qa",
        mode: "shadow",
        messages: input.messages.slice(-8),
        instructions: input.instructions.slice(0, 12_000),
      }),
      signal: AbortSignal.timeout(Number.isFinite(timeoutMs) ? timeoutMs : 6_000),
    });
    const body = await response.text();
    console.info("[MMI shadow]", {
      ok: response.ok,
      status: response.status,
      latencyMs: Date.now() - started,
      responseChars: body.length,
    });
  } catch (error) {
    console.warn("[MMI shadow]", {
      ok: false,
      latencyMs: Date.now() - started,
      name: error instanceof Error ? error.name : "Error",
    });
  }
}
