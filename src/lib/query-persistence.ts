import type { QueryClient, QueryKey } from "@tanstack/react-query";

const STORAGE_KEY = "mealmate.query-cache.v3";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 80;
const MAX_BYTES = 2_500_000;

const PUBLIC_ROOTS = new Set([
  "recipes",
  "recipe",
  "community",
  "restaurants",
  "restaurant",
  "restaurant-menu",
  "marketplace-feed",
  "locale",
]);

// These queries are keyed by account in Firestore but not always in the query
// key, so only restore them when the persisted owner matches the signed-in user.
const USER_ROOTS = new Set([
  "favorites",
  "grocery",
  "pantry",
  "planner",
  "cookbook",
  "collections",
  "profile",
  "profile-prefs",
  "continue-cooking",
  "weekly-goal",
  "gamification",
  "rewards",
  "currency",
]);

let activeOwner: string | null = null;

export function setQueryCacheOwner(userId: string | null | undefined): void {
  activeOwner = userId || null;
}

type PersistedQuery = {
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
};

type PersistedPayload = {
  version: 3;
  owner: string | null;
  entries: PersistedQuery[];
};

function rootOf(key: QueryKey): string | undefined {
  return Array.isArray(key) && typeof key[0] === "string" ? key[0] : undefined;
}

function canPersist(key: QueryKey, owner: string | null): boolean {
  const root = rootOf(key);
  if (!root) return false;
  return PUBLIC_ROOTS.has(root) || (!!owner && USER_ROOTS.has(root));
}

function readPayload(owner: string | null): PersistedQuery[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersistedPayload;
    if (parsed?.version !== 3 || !Array.isArray(parsed.entries)) return [];
    const canUseUserData = !!owner && parsed.owner === owner;
    const now = Date.now();
    return parsed.entries.filter(
      (entry) =>
        entry &&
        Array.isArray(entry.queryKey) &&
        typeof entry.updatedAt === "number" &&
        now - entry.updatedAt <= MAX_AGE_MS &&
        (PUBLIC_ROOTS.has(rootOf(entry.queryKey) ?? "") ||
          (canUseUserData && USER_ROOTS.has(rootOf(entry.queryKey) ?? ""))),
    );
  } catch {
    return [];
  }
}

export function hydrateQueryCache(queryClient: QueryClient, userId?: string | null): void {
  if (typeof window === "undefined") return;
  const owner = userId || null;
  for (const entry of readPayload(owner)) {
    queryClient.setQueryData(entry.queryKey, entry.data, { updatedAt: entry.updatedAt });
  }
}

export function persistQueryCache(queryClient: QueryClient, userId = activeOwner): void {
  if (typeof window === "undefined") return;
  const owner = userId || null;
  try {
    const entries = queryClient
      .getQueryCache()
      .getAll()
      .filter(
        (query) =>
          query.state.status === "success" &&
          query.state.data !== undefined &&
          canPersist(query.queryKey, owner),
      )
      .map((query): PersistedQuery => ({
        queryKey: query.queryKey,
        data: query.state.data,
        updatedAt: query.state.dataUpdatedAt || Date.now(),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_ENTRIES);

    for (let count = entries.length; count >= 0; count -= 1) {
      const payload = JSON.stringify({
        version: 3,
        owner,
        entries: entries.slice(0, count),
      } satisfies PersistedPayload);
      if (payload.length <= MAX_BYTES) {
        window.localStorage.setItem(STORAGE_KEY, payload);
        return;
      }
    }
  } catch {
    // Storage may be unavailable or full. Offline support degrades gracefully.
  }
}

export function attachQueryCachePersistence(queryClient: QueryClient): () => void {
  if (typeof window === "undefined") return () => undefined;

  let timer: number | undefined;
  const schedule = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      persistQueryCache(queryClient);
    }, 250);
  };
  const onPageHide = () => persistQueryCache(queryClient);

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.query.state.status === "success") schedule();
  });
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("visibilitychange", onPageHide);

  return () => {
    if (timer !== undefined) window.clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("visibilitychange", onPageHide);
  };
}

export function clearPersistedQueryCache(): void {
  activeOwner = null;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
