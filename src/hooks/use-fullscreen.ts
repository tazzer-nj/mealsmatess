import { useCallback, useEffect, useState } from "react";
import { getFullscreenElement, isFullscreenSupported, toggleFullscreen } from "@/lib/fullscreen";

export function useFullscreen() {
  const [active, setActive] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    const sync = () => setActive(Boolean(getFullscreenElement()));
    setSupported(isFullscreenSupported());
    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);

  const toggle = useCallback(async () => {
    const next = await toggleFullscreen();
    setActive(next);
    return next;
  }, []);

  return { active, supported, toggle };
}
