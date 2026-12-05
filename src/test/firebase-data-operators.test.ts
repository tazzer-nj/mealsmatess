import { beforeEach, describe, expect, it, vi } from "vitest";

const whereMock = vi.fn((field: string, op: string, value: unknown) => ({ field, op, value }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({ id: "collection" })),
  deleteDoc: vi.fn(),
  doc: vi.fn(() => ({ id: "doc" })),
  getDoc: vi.fn(),
  getDocs: vi.fn(async () => ({ docs: [] })),
  limit: vi.fn((value: number) => ({ value })),
  orderBy: vi.fn((field: string, direction: string) => ({ field, direction })),
  query: vi.fn((...constraints: unknown[]) => constraints),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: whereMock,
}));

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { uid: "user-1" } },
  db: { id: "db" },
}));

describe("firebaseData Firestore operators", () => {
  beforeEach(() => {
    whereMock.mockClear();
  });

  it.each([
    ["eq", "=="],
    ["neq", "!="],
    ["gt", ">"],
    ["gte", ">="],
    ["lt", "<"],
    ["lte", "<="],
    ["in", "in"],
    ["is", "=="],
  ] as const)("maps %s to the Firestore %s operator", async (method, expected) => {
    const { firebaseData } = await import("@/lib/firebase-data");
    const builder = firebaseData.from("pantry_items").select("*") as any;
    builder[method]("name", method === "in" ? ["Rice"] : method === "is" ? null : "Rice");
    await builder;

    expect(whereMock.mock.calls[0]?.[0]).toBe("name");
    expect(whereMock.mock.calls[0]?.[1]).toBe(expected);
  });

  it("deletes personal records by document ID without a query", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    const { deleteDoc, doc, getDocs } = await import("firebase/firestore");

    const queriesBefore = (getDocs as any).mock.calls.length;
    await firebaseData.from("favorites").deleteById("fav-1");

    expect(doc).toHaveBeenCalledWith(expect.any(Object), "fav-1");
    expect(deleteDoc).toHaveBeenCalled();
    expect((getDocs as any).mock.calls.length).toBe(queriesBefore);
  });

  it("updates personal records by document ID without a query", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    const { updateDoc, doc, getDocs } = await import("firebase/firestore");
    const queriesBefore = (getDocs as any).mock.calls.length;
    await firebaseData.from("grocery_items").updateById("item-1", { checked: true });
    expect(doc).toHaveBeenCalledWith(expect.any(Object), "item-1");
    expect(updateDoc).toHaveBeenCalledWith(expect.any(Object), { checked: true });
    expect((getDocs as any).mock.calls.length).toBe(queriesBefore);
  });

  it("adds the owner scope using a valid equality operator", async () => {
    const { firebaseData } = await import("@/lib/firebase-data");
    await firebaseData.from("restaurant_orders").select("*").limit(5);

    expect(whereMock).toHaveBeenCalledWith("customer_id", "==", "user-1");
  });
});
