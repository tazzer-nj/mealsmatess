import { useEffect } from "react";

type ShellMode = "with-header" | "no-header";

export function useShellMetrics(mode: ShellMode) {
  useEffect(() => {
    const root = document.documentElement;
    let headerObserver: ResizeObserver | null = null;
    let observedHeader: HTMLElement | null = null;
    let navObserver: ResizeObserver | null = null;
    let observedNav: HTMLElement | null = null;
    let frame = 0;

    const update = () => {
      const header = document.getElementById("app-header");
      const nav = document.getElementById("app-nav");

      if (header !== observedHeader) {
        headerObserver?.disconnect();
        observedHeader = header;
        if (header) {
          headerObserver = new ResizeObserver(update);
          headerObserver.observe(header);
        }
      }
      if (nav !== observedNav) {
        navObserver?.disconnect();
        observedNav = nav;
        if (nav) {
          navObserver = new ResizeObserver(update);
          navObserver.observe(nav);
        }
      }

      // Measure the live elements: the header/nav can mount after this effect
      // when auth or the router resolves the shell.
      const headerHeight = header?.getBoundingClientRect().height ?? 0;
      const navHeight = nav?.getBoundingClientRect().height ?? 0;
      root.style.setProperty("--app-header-h", `${headerHeight}px`);
      root.style.setProperty("--app-nav-h", `${navHeight}px`);
    };

    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };

    const viewport = window.visualViewport;
    const updateKeyboard = () => {
      const inset = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      const open = inset > 120;
      root.dataset["keyboard"] = open ? "open" : "closed";
      root.style.setProperty("--keyboard-inset", `${open ? inset : 0}px`);
    };

    update();
    updateKeyboard();
    schedule();

    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });

    viewport?.addEventListener("resize", updateKeyboard);
    viewport?.addEventListener("scroll", updateKeyboard);
    window.addEventListener("resize", schedule);

    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      headerObserver?.disconnect();
      navObserver?.disconnect();
      viewport?.removeEventListener("resize", updateKeyboard);
      viewport?.removeEventListener("scroll", updateKeyboard);
      window.removeEventListener("resize", schedule);
    };
  }, [mode]);
}
