import type { MmiCapability } from "../capabilities";

export function isRetryableParentError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /timeout|timed out|rate.?limit|429|502|503|504|busy|network|fetch failed/i.test(
    `${error.name} ${error.message}`,
  );
}

export function safeFallbackReply(capability: MmiCapability): string {
  if (capability.safetyCritical) {
    return "I can't answer that safely right now. For allergies, raw meat, reheating or storage, check a trusted food-safety source or ask a qualified professional before cooking.";
  }
  if (capability.id === "nutrition.intelligence") {
    return "I can't verify the nutrition data right now, so I won't guess. Check the product label or a traceable nutrition database for this item.";
  }
  return "I couldn't reach Mia's food-intelligence service just now. Please try again in a moment.";
}

export function parentRetryLimit(): number {
  const configured = Number(process.env["MMI_PARENT_MAX_RETRIES"] ?? "1");
  return Number.isInteger(configured) ? Math.min(2, Math.max(0, configured)) : 1;
}
