import { useEffect } from "react";
import { enterFullscreen, isFullscreenSupported } from "@/lib/fullscreen";

/**
 * Mobile browsers require a user gesture before entering fullscreen. Use the
 * first touch as that gesture so the installed/browser app opens edge-to-edge.
 */
export function useFullscreenEntry() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const touchDevice = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const alreadyFullscreen =
      window.matchMedia?.("(display-mode: fullscreen), (display-mode: standalone)").matches ??
      false;
    if (!touchDevice || alreadyFullscreen || !isFullscreenSupported()) return;

    let active = true;
    const cleanup = () => {
      window.removeEventListener("pointerdown", request, true);
      window.removeEventListener("keydown", request, true);
    };
    const request = () => {
      if (!active) return;
      active = false;
      cleanup();
      void enterFullscreen();
    };

    window.addEventListener("pointerdown", request, { capture: true, passive: true, once: true });
    window.addEventListener("keydown", request, { capture: true, once: true });

    return () => {
      active = false;
      cleanup();
    };
  }, []);
}
