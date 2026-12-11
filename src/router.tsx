import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { attachQueryCachePersistence, hydrateQueryCache } from "@/lib/query-persistence";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Cache-first: avoids duplicate refetches when navigating between tabs.
        staleTime: 5 * 60 * 1000,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        retry: 1,
      },
    },
  });

  if (typeof window !== "undefined") {
    hydrateQueryCache(queryClient);
    attachQueryCachePersistence(queryClient);
  }

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: false,
    defaultPreload: "intent",
    defaultPreloadDelay: 0,
    defaultPendingMs: 250,
    defaultPendingMinMs: 0,
    // Keep link preloads warm briefly so hover/tap navigation is instant without stale data lingering.
    defaultPreloadStaleTime: 30_000,
  });

  return router;
};
