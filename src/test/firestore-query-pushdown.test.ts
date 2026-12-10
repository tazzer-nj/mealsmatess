import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Doc = { id: string; data: Record<string, unknown> };
const state = vi.hoisted(() => ({
  rows: [] as Doc[],
  calls: [] as string[],
  failOrderBy: false,
}));

function makeQuery(rows: Doc[]) {
  let current = rows;
  const api = {
    where(field: string, operator: string, value: unknown) {
      state.calls.push(`where:${field}:${operator}`);
      current = current.filter((doc) => {
        const left = doc.data[field];
        if (operator === "==") return left === value;
        if (operator === "!=") return left !== value;
        if (operator === ">") return (left as number) > (value as number);
        if (operator === ">=") return (left as number) >= (value as number);
        if (operator === "<") return (left as number) < (value as number);
        if (operator === "<=") return (left as number) <= (value as number);
        if (operator === "in") return Array.isArray(value) && value.includes(left);
        return true;
      });
      return api;
    },
    orderBy(field: string, direction: "asc" | "desc") {
      state.calls.push(`orderBy:${field}:${direction}`);
      if (state.failOrderBy) throw new Error("missing composite index");
      current = [...current].sort((a, b) => {
        const av = a.data[field] as string;
        const bv = b.data[field] as string;
        return (av < bv ? -1 : av > bv ? 1 : 0) * (direction === "asc" ? 1 : -1);
      });
      return api;
    },
    offset(count: number) {
      state.calls.push(`offset:${count}`);
      current = current.slice(count);
      return api;
    },
    limit(count: number) {
      state.calls.push(`limit:${count}`);
      current = current.slice(0, count);
      return api;
    },
    count() {
      state.calls.push("count");
      return {
        get: async () => ({ data: () => ({ count: current.length }) }),
      };
    },
    get: async () => ({
      docs: current.map((doc) => ({
        id: doc.id,
        ref: { id: doc.id },
        data: () => doc.data,
        get: (field: string) => doc.data[field],
      })),
    }),
    doc(id: string) {
      return {
        get: async () => ({
          exists: false,
          id,
          ref: { id },
          data: () => ({}),
        }),
      };
    },
  };
  return api;
}

vi.mock("firebase-admin/app", () => ({
  cert: vi.fn(),
  getApps: () => [],
  initializeApp: () => ({}),
}));
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({}) }));
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) => {
      state.calls.push(`collection:${name}`);
      return makeQuery(state.rows);
    },
  }),
  Timestamp: class Timestamp {},
}));
vi.mock("firebase-admin/messaging", () => ({ getMessaging: () => ({}) }));
vi.mock("firebase-admin/storage", () => ({
  getStorage: () => ({ bucket: () => ({}) }),
  getDownloadURL: vi.fn(),
}));

beforeEach(() => {
  state.rows = [
    { id: "1", data: { id: "1", name: "Old", created_at: "2026-01-01" } },
    { id: "2", data: { id: "2", name: "Middle", created_at: "2026-02-01" } },
    { id: "3", data: { id: "3", name: "New", created_at: "2026-03-01" } },
  ];
  state.calls = [];
  state.failOrderBy = false;
  vi.stubEnv(
    "FIREBASE_SERVICE_ACCOUNT_JSON",
    JSON.stringify({
      project_id: "mealmate-d2e53",
      client_email: "synthetic@example.test",
      private_key: "synthetic-test-key",
    }),
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("Firestore native query pushdown", () => {
  it("pushes order and limit into Firestore instead of reading the whole collection", async () => {
    const { firebaseAdmin } = await import("@/server/firebase-admin");
    const { data } = await firebaseAdmin
      .from("recipes")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(2);
    expect(data).toHaveLength(2);
    expect(data?.[0]).toMatchObject({ id: "3" });
    expect(state.calls).toContain("orderBy:created_at:desc");
    expect(state.calls).toContain("limit:2");
  });

  it("uses the count aggregation for exact count queries", async () => {
    const { firebaseAdmin } = await import("@/server/firebase-admin");
    const { data, count } = await firebaseAdmin
      .from("recipes")
      .select("*", { count: "exact", head: true });
    expect(data).toBeNull();
    expect(count).toBe(3);
    expect(state.calls).toContain("count");
  });

  it("pushes equality and range filters with a native limit", async () => {
    const { firebaseAdmin } = await import("@/server/firebase-admin");
    const { data } = await firebaseAdmin
      .from("recipes")
      .select("id,name")
      .eq("name", "New")
      .gte("created_at", "2026-02-01")
      .limit(1);
    expect(data).toHaveLength(1);
    expect(state.calls).toContain("where:name:==");
    expect(state.calls).toContain("where:created_at:>=");
    expect(state.calls).toContain("limit:1");
  });

  it("falls back to filtered reads when a native ordering index is missing", async () => {
    state.failOrderBy = true;
    const { firebaseAdmin } = await import("@/server/firebase-admin");
    const { data } = await firebaseAdmin
      .from("recipes")
      .select("id,name")
      .eq("name", "New")
      .order("created_at", { ascending: false });
    expect(data).toHaveLength(1);
    expect(data?.[0]).toMatchObject({ id: "3" });
    expect(state.calls).toContain("where:name:==");
    expect(state.calls).toContain("limit:2000");
  });

  it("bounds substring searches instead of scanning the entire collection", async () => {
    const { firebaseAdmin } = await import("@/server/firebase-admin");
    const { data } = await firebaseAdmin
      .from("recipes")
      .select("id,name")
      .ilike("name", "%new%")
      .limit(1);
    expect(data).toHaveLength(1);
    expect(state.calls).not.toContain("where:name:==");
    expect(state.calls).toContain("limit:2000");
  });
});
