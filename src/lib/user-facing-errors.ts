const INTERNAL_PATTERNS = [
  /Firebase Admin is not configured/i,
  /FIREBASE_SERVICE_ACCOUNT_JSON/i,
  /not configured on this server runtime/i,
  /server runtime/i,
  /service[- ]account/i,
  /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i,
  /stack trace/i,
];

/** Internal setup/configuration details must never reach consumer-facing copy. */
export function isInternalConfigError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return INTERNAL_PATTERNS.some((pattern) => pattern.test(message));
}

export function toUserFacingError(error: unknown, fallback: string): string {
  if (isInternalConfigError(error)) return fallback;
  const message = error instanceof Error ? error.message.trim() : "";
  return message || fallback;
}
