import { describe, expect, it, vi } from "vitest";
import {
  answerMmiRetrieval,
  isMmiRetrievalEnabled,
  retrieveMmiRecipes,
} from "@/lib/mmi/retrieval.server";

describe("MMI retrieval bridge", () => {
  it("is enabled by default", () => {
    const previous = process.env.MMI_RETRIEVAL_ENABLED;
    delete process.env.MMI_RETRIEVAL_ENABLED;
    expect(isMmiRetrievalEnabled()).toBe(true);
    if (previous === undefined) delete process.env.MMI_RETRIEVAL_ENABLED;
    else process.env.MMI_RETRIEVAL_ENABLED = previous;
  });

  it("can be disabled explicitly", () => {
    vi.stubEnv("MMI_RETRIEVAL_ENABLED", "false");
    expect(isMmiRetrievalEnabled()).toBe(false);
    vi.unstubAllEnvs();
  });

  it("retrieves an accepted South African recipe", () => {
    const results = retrieveMmiRecipes("South African Beef Bobotie");
    expect(results[0]?.name).toBe("South African Beef Bobotie");
    expect(results[0]?.cuisine).toBe("South African");
  });

  it("answers ingredients, cuisine and time from stored data", () => {
    expect(answerMmiRetrieval("What ingredients do I need for South African Beef Bobotie?")?.reply).toContain("uses");
    expect(answerMmiRetrieval("Which cuisine is South African Beef Bobotie from?")?.reply).toContain(
      "South African",
    );
    expect(answerMmiRetrieval("How long does South African Beef Bobotie take to cook?")?.reply).toContain(
      "minutes",
    );
  });

  it("returns null instead of guessing when there is no confident match", () => {
    expect(answerMmiRetrieval("Explain quantum entanglement in the style of a pirate")).toBeNull();
  });
});
