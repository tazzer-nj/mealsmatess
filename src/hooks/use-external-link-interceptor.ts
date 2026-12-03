import { useEffect } from "react";
import { isExternalUrl, isInAppBrowser, openInExternalBrowser } from "@/lib/in-app-browser";

/**
 * In-app WebViews often trap target="_blank" links and show a blank page.
 * Route external links through the OS browser when we detect one.
 */
export function useExternalLinkInterceptor() {
  useEffect(() => {
    if (typeof document === "undefined" || !isInAppBrowser()) return;

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      if (anchor.dataset["noExternal"] === "true") return;
      if (anchor.getAttribute("href")?.startsWith("mailto:")) return;
      if (!isExternalUrl(anchor.href)) return;

      event.preventDefault();
      openInExternalBrowser(anchor.href);
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}
