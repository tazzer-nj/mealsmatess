export type InAppBrowserName =
  | "Instagram"
  | "Facebook"
  | "Messenger"
  | "WhatsApp"
  | "Telegram"
  | "TikTok"
  | "LinkedIn"
  | "X"
  | "Snapchat"
  | "Pinterest"
  | "Threads"
  | "Line"
  | "WeChat"
  | "In-app browser";

const APP_PATTERNS: Array<{ name: InAppBrowserName; test: RegExp }> = [
  { name: "Instagram", test: /\bInstagram\b/i },
  { name: "Threads", test: /\bBarcelona\b/i },
  { name: "Messenger", test: /\bMessenger\b/i },
  { name: "Facebook", test: /\bFBAN\b|\bFBAV\b|\bFB_IAB\b|\bFB4A\b|\bFBIOS\b/i },
  { name: "WhatsApp", test: /\bWhatsApp\b/i },
  { name: "Telegram", test: /\bTelegram\b|\bTelegramBot\b/i },
  { name: "TikTok", test: /\bBytedanceWebview\b|\bmusical_ly\b|\bTikTok\b|\btrill\b/i },
  { name: "LinkedIn", test: /\bLinkedInApp\b/i },
  { name: "X", test: /\bTwitter\b/i },
  { name: "Snapchat", test: /\bSnapchat\b/i },
  { name: "Pinterest", test: /\bPinterest\b/i },
  { name: "Line", test: /\bLine\/\d/i },
  { name: "WeChat", test: /\bMicroMessenger\b/i },
];

export function detectInAppBrowser(userAgent?: string | null): InAppBrowserName | null {
  const ua = (userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "")) || "";
  if (!ua) return null;

  for (const pattern of APP_PATTERNS) {
    if (pattern.test.test(ua)) return pattern.name;
  }

  // Generic Android WebView (Instagram, Facebook and many native apps use this shell).
  if (/\bwv\b/i.test(ua) && /\bAndroid\b/i.test(ua)) return "In-app browser";

  // iOS WebViews report iPhone/iPad but omit the Safari token.
  const isIos = /\b(iPhone|iPad|iPod)\b/i.test(ua);
  const isSafari = /\bSafari\b/i.test(ua);
  const isIosChrome = /\bCriOS\b|\bFxiOS\b|\bEdgiOS\b/i.test(ua);
  if (isIos && !isSafari && !isIosChrome) return "In-app browser";

  return null;
}

export function isInAppBrowser(userAgent?: string | null): boolean {
  return detectInAppBrowser(userAgent) !== null;
}

export function isAndroid(userAgent?: string | null): boolean {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return /\bAndroid\b/i.test(ua);
}

export function isIOS(userAgent?: string | null): boolean {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return (
    /\b(iPhone|iPad|iPod)\b/i.test(ua) ||
    (/Macintosh/.test(ua) && typeof document !== "undefined" && "ontouchend" in document)
  );
}

/**
 * Returns a URL that asks the OS to reopen the page in a real browser.
 * Android uses an Intent (Chrome first, system chooser as fallback); iOS uses
 * the x-safari scheme understood by most in-app WebViews.
 */
export function buildExternalBrowserUrl(url: string, userAgent?: string | null): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  if (isAndroid(userAgent)) {
    const withoutScheme = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    return `intent://${withoutScheme}#Intent;scheme=${parsed.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(parsed.toString())};end`;
  }

  if (isIOS(userAgent)) {
    return `x-safari-${parsed.toString()}`;
  }

  return null;
}

export function openInExternalBrowser(url?: string, userAgent?: string | null): boolean {
  if (typeof window === "undefined") return false;
  const target = url || window.location.href;
  const external = buildExternalBrowserUrl(target, userAgent);
  if (!external) {
    window.open(target, "_blank", "noopener,noreferrer");
    return true;
  }
  try {
    window.location.href = external;
    return true;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/** True when a link points outside the current origin. */
export function isExternalUrl(href: string, origin?: string): boolean {
  try {
    const target = new URL(
      href,
      origin ?? (typeof window !== "undefined" ? window.location.href : "https://mealsmates.site"),
    );
    const base =
      origin ??
      (typeof window !== "undefined" ? window.location.origin : "https://mealsmates.site");
    return target.origin !== base;
  } catch {
    return false;
  }
}
