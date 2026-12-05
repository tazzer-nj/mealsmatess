const REDIRECT_KEY = "mealmate.auth.redirect";

/** Only same-origin paths are accepted, so this can never become an open redirect. */
export function sanitizeAuthRedirect(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return null;
  if (path === "/auth" || path.startsWith("/auth?") || path.startsWith("/auth/")) return null;
  for (const char of path) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return null;
  }
  return path;
}

export function rememberAuthRedirect(value: unknown): string | null {
  const path = sanitizeAuthRedirect(value);
  if (!path || typeof window === "undefined") return path;
  try {
    window.sessionStorage.setItem(REDIRECT_KEY, path);
  } catch {
    // Some WebViews block sessionStorage; localStorage is the next best effort.
    try {
      window.localStorage.setItem(REDIRECT_KEY, path);
    } catch {
      // Navigation still falls back to the normal post-auth route.
    }
  }
  return path;
}

export function consumeAuthRedirect(): string | null {
  if (typeof window === "undefined") return null;
  let value: string | null = null;
  try {
    value = window.sessionStorage.getItem(REDIRECT_KEY);
    window.sessionStorage.removeItem(REDIRECT_KEY);
  } catch {
    // Fall through to localStorage.
  }
  if (!value) {
    try {
      value = window.localStorage.getItem(REDIRECT_KEY);
      window.localStorage.removeItem(REDIRECT_KEY);
    } catch {
      return null;
    }
  }
  return sanitizeAuthRedirect(value);
}

export function currentPathWithSearch(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function authRedirectSearch(): { redirect?: string } {
  const redirect = sanitizeAuthRedirect(currentPathWithSearch());
  return redirect ? { redirect } : {};
}
