import { describe, expect, it } from "vitest";
import { buildWhere } from "@/server/neon-documents.server";

describe("Neon document filters", () => {
  it("maps Firestore comparison operators to SQL", () => {
    const params: unknown[] = [];
    expect(buildWhere([{ field: "readAt", operator: "==", value: null }], params)).toBe(
      "data->>'readAt' is null",
    );
    expect(buildWhere([{ field: "status", operator: "==", value: "ready" }], params)).toBe(
      "data->>'status' = $1",
    );
    expect(buildWhere([{ field: "score", operator: ">=", value: 10 }], params)).toBe(
      "(data->>'score')::numeric >= $2",
    );
    expect(params).toEqual(["ready", 10]);
  });

  it("maps Firestore array containment operators", () => {
    const params: unknown[] = [];
    expect(
      buildWhere([{ field: "tags", operator: "array-contains", value: "vegan" }], params),
    ).toContain("@>");
    expect(
      buildWhere(
        [{ field: "tags", operator: "array-contains-any", value: ["vegan", "quick"] }],
        params,
      ),
    ).toContain("jsonb_array_elements_text");
  });
});
