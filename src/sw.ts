import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst, NetworkFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

declare const self: {
  __WB_MANIFEST: Array<{ url: string; revision?: string | null }>;
  skipWaiting: () => Promise<void>;
};

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

const offlineFallback = async () => {
  const cached = (await matchPrecache("offline.html")) ?? (await matchPrecache("/offline.html"));
  return (
    cached ??
    new Response(
      "<!doctype html><html><body><h1>You are offline</h1><p>Reconnect to load MealMate.</p></body></html>",
      { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 503 },
    )
  );
};

const pageStrategy = new NetworkFirst({
  cacheName: "mealmate-pages-v1",
  networkTimeoutSeconds: 4,
  plugins: [
    new CacheableResponsePlugin({ statuses: [0, 200] }),
    new ExpirationPlugin({
      maxEntries: 40,
      maxAgeSeconds: 7 * 24 * 60 * 60,
      purgeOnQuotaError: true,
    }),
  ],
});

registerRoute(
  ({ request }) => request.mode === "navigate",
  async ({ event, request }) => {
    try {
      return await pageStrategy.handle({ event, request });
    } catch {
      return offlineFallback();
    }
  },
);

// Keep authenticated API traffic out of every cache, including image caches.
registerRoute(/\/(api|_serverFn|__\/auth)\/.*/i, new NetworkOnly());

registerRoute(
  ({ request }) => request.destination === "image",
  new CacheFirst({
    cacheName: "mealmate-images-v1",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 30 * 24 * 60 * 60,
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: "google-fonts-cache",
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 365 * 24 * 60 * 60 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: "gstatic-fonts-cache",
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 365 * 24 * 60 * 60 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);
