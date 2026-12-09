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

/**
 * Detection only chooses the safest OAuth presentation (redirect vs popup).
 * It never blocks access to MealMate or requires another browser.
 */
export function detectInAppBrowser(userAgent?: string | null): InAppBrowserName | null {
  const ua = (userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "")) || "";
  if (!ua) return null;

  for (const pattern of APP_PATTERNS) {
    if (pattern.test.test(ua)) return pattern.name;
  }

  if (/\bwv\b/i.test(ua) && /\bAndroid\b/i.test(ua)) return "In-app browser";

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
