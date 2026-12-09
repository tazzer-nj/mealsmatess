import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPersistedQueryCache,
  hydrateQueryCache,
  persistQueryCache,
} from "@/lib/query-persistence";

describe("offline query cache", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("persists readable recipe data and restores it into a new client", () => {
    const source = new QueryClient();
    source.setQueryData(["recipes", "featured"], [{ id: "r1", name: "Soup" }]);
    source.setQueryData(["recipe", "soup"], { id: "r1", name: "Soup" });

    persistQueryCache(source);

    const restored = new QueryClient();
    hydrateQueryCache(restored);

    expect(restored.getQueryData(["recipes", "featured"])).toEqual([{ id: "r1", name: "Soup" }]);
    expect(restored.getQueryData(["recipe", "soup"])).toEqual({ id: "r1", name: "Soup" });
  });

  it("does not persist authentication, entitlement, or admin data", () => {
    const source = new QueryClient();
    source.setQueryData(["entitlement", "user-1"], { isPremium: true });
    source.setQueryData(["user-flow-progress", "user-1"], { onboardingCompleted: true });
    source.setQueryData(["admin-users", ""], [{ id: "user-1" }]);

    persistQueryCache(source);

    const restored = new QueryClient();
    hydrateQueryCache(restored);

    expect(restored.getQueryData(["entitlement", "user-1"])).toBeUndefined();
    expect(restored.getQueryData(["user-flow-progress", "user-1"])).toBeUndefined();
    expect(restored.getQueryData(["admin-users", ""])).toBeUndefined();
  });

  it("only restores account data for the same signed-in user", () => {
    const source = new QueryClient();
    source.setQueryData(["favorites"], [{ id: "favorite-1" }]);
    persistQueryCache(source, "user-1");

    const otherUser = new QueryClient();
    hydrateQueryCache(otherUser, "user-2");
    expect(otherUser.getQueryData(["favorites"])).toBeUndefined();

    const sameUser = new QueryClient();
    hydrateQueryCache(sameUser, "user-1");
    expect(sameUser.getQueryData(["favorites"])).toEqual([{ id: "favorite-1" }]);
  });

  it("clears saved offline data on sign-out", () => {
    const source = new QueryClient();
    source.setQueryData(["favorites"], [{ id: "favorite-1" }]);
    persistQueryCache(source, "user-1");

    clearPersistedQueryCache();

    const restored = new QueryClient();
    hydrateQueryCache(restored, "user-1");
    expect(restored.getQueryData(["favorites"])).toBeUndefined();
  });
});
