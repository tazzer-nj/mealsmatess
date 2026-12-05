/**
 * Server functions can resolve with a plain-text error body instead of throwing
 * (for example when middleware rejects a request). Normalize that shape so the
 * UI shows the real reason instead of rendering `undefined`.
 */
export function assertServerObject<T extends object>(value: unknown, fallback: string): T {
  if (value && typeof value === "object") return value as T;
  if (typeof value === "string" && value.trim()) throw new Error(value.trim());
  throw new Error(fallback);
}
