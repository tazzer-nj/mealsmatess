import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: [], error: null, count: null }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
);

vi.mock("@/lib/firebase", () => ({
  auth: {
    currentUser: {
      uid: "user-1",
      getIdToken: vi.fn(async () => "test-token"),
    },
  },
}));

function lastBody() {
  const call = fetchMock.mock.calls.at(-1);
  return JSON.parse(String((call?.[1] as RequestInit | undefined)?.body));
}

describe("firebaseData data API", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });

  it.each(["eq", "neq", "gt", "gte", "lt", "lte", "in", "is"] as const)(
    "sends the %s filter to /api/data",
    async (method) => {
      const { firebaseData } = await import("@/lib/firebase-data");
      const builder = firebaseData.from("pantry_items").select("*") as any;
      builder[method]("name", method === "in" ? ["Rice"] : method === "is" ? null : "Rice");
      await builder;

      expect(lastBody().filters[0]).toEqual({
        field: "name",
        op: method,
        value: method === "in" ? ["Rice"] : method === "is" ? null : "Rice",
      });
    },
  );

  it("deletes personal records by document ID", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    await firebaseData.from("favorites").deleteById("fav-1");

    const body = lastBody();
    expect(body).toMatchObject({
      table: "favorites",
      action: "deleteById",
      targetId: "fav-1",
    });
  });

  it("updates personal records by document ID", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    await firebaseData.from("grocery_items").updateById("item-1", { checked: true });

    const body = lastBody();
    expect(body).toMatchObject({
      table: "grocery_items",
      action: "updateById",
      targetId: "item-1",
      values: { checked: true },
    });
  });

  it("leaves owner scoping to the authenticated server", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    await firebaseData.from("restaurant_orders").select("*").limit(5);

    const body = lastBody();
    expect(body.filters).toEqual([]);
    expect(body.limit).toBe(5);
  });
});
