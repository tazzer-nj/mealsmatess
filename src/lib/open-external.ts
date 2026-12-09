import { isAndroid, isInAppBrowser, isIOS } from "@/lib/in-app-browser";

/**
 * In-app WebViews (especially Instagram and Facebook) often keep links inside
 * the app and block OAuth or checkout. Hand http(s) links to the system browser
 * when possible, with a same-tab fallback if the intent is not handled.
 */
export function openExternalUrl(url: string): void {
  if (typeof window === "undefined") return;
  if (!/^https?:\/\//i.test(url)) {
    window.location.assign(url);
    return;
  }

  if (isInAppBrowser() && isAndroid()) {
    const withoutProtocol = url.replace(/^https?:\/\//i, "");
    const scheme = url.startsWith("http://") ? "http" : "https";
    const intent = `intent://${withoutProtocol}#Intent;scheme=${scheme};package=com.android.chrome;end`;
    window.location.assign(intent);
    window.setTimeout(() => {
      window.open(url, "_blank", "noopener,noreferrer");
    }, 1200);
    return;
  }

  if (isInAppBrowser() && isIOS()) {
    window.location.assign(url.replace(/^https:/i, "x-safari-https:"));
    return;
  }

  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) window.location.assign(url);
}
