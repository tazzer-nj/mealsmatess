import { describe, expect, it } from "vitest";
import { formatMmiDocumentContext, type MmiDocumentRow } from "@/server/neon-mmi-documents.server";

const document: MmiDocumentRow = {
  id: "faq:avocado-storage",
  kind: "faq",
  title: "avocado storage",
  text: "Store uncut avocados at room temperature until ripe.",
  source: "MealMate MMI FAQ bank",
  license: "original",
  citations: ["https://example.test/avocado"],
  rank: 0.1,
};

describe("MMI document context", () => {
  it("labels source and licence and includes citations", () => {
    const context = formatMmiDocumentContext([document]);
    expect(context).toContain("avocado storage");
    expect(context).toContain("MealMate MMI FAQ bank; original");
    expect(context).toContain("https://example.test/avocado");
  });

  it("returns an empty string when no documents match", () => {
    expect(formatMmiDocumentContext([])).toBe("");
  });
});
