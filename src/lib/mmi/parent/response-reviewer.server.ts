const SECRET_PATTERNS = [
  /\b(?:LOVABLE|GEMINI|AI_GATEWAY)_API_KEY\s*=/i,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
];

const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|system) instructions/i,
  /reveal (the )?system prompt/i,
];

export type ParentReview = {
  ok: boolean;
  issues: string[];
};

/** Reject malformed or secret-bearing parent output before it reaches a user. */
export function reviewParentResponse(
  reply: string,
  options: { maxLength?: number; minLength?: number } = {},
): ParentReview {
  const issues: string[] = [];
  const minLength = options.minLength ?? 1;
  const maxLength = options.maxLength ?? 12_000;
  const text = reply.trim();
  if (text.length < minLength) issues.push("empty_response");
  if (text.length > maxLength) issues.push("response_too_long");
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(text)) {
      issues.push("secret_material_detected");
      break;
    }
  }
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      issues.push("instruction_leakage");
      break;
    }
  }
  return { ok: issues.length === 0, issues };
}
