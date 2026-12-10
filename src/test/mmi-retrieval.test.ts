import { describe, expect, it, vi } from "vitest";
import { normalizePreferences } from "@/lib/preferences";
import {
  answerMmiRetrieval,
  isMmiRetrievalEnabled,
  retrieveMmiRecipes,
  retrieveMmiRecipesScored,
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
    expect(
      answerMmiRetrieval("What ingredients do I need for South African Beef Bobotie?")?.reply,
    ).toContain("uses");
    expect(
      answerMmiRetrieval("Which cuisine is South African Beef Bobotie from?")?.reply,
    ).toContain("South African");
    expect(
      answerMmiRetrieval("How long does South African Beef Bobotie take to cook?")?.reply,
    ).toContain("minutes");
  });

  it("returns null instead of guessing when there is no confident match", () => {
    expect(answerMmiRetrieval("Explain quantum entanglement in the style of a pirate")).toBeNull();
  });

  it("does not match on stopwords alone", () => {
    expect(answerMmiRetrieval("How can I cook what is the best and for a")).toBeNull();
    expect(retrieveMmiRecipesScored("the and for with what how")).toHaveLength(0);
  });

  it("matches partial names, plurals, synonyms and small typos", () => {
    expect(answerMmiRetrieval("How do I make bobotie?")?.recipeIds[0]).toBe(
      "mmi-generated-5e3769cdc5628eec",
    );
    expect(answerMmiRetrieval("Show me a boboti recipe")?.reply).toContain(
      "South African Beef Bobotie",
    );
    expect(answerMmiRetrieval("What can I cook with chiken and rice?")?.reply).toContain(
      "Chicken Jollof Rice",
    );
    expect(answerMmiRetrieval("Give me a ground beef bobotie recipe")?.reply).toContain(
      "South African Beef Bobotie",
    );
  });

  it("supports ingredient, cuisine, time and dietary browse filters", () => {
    expect(answerMmiRetrieval("What can I cook with chicken and rice?")?.reply).toContain(
      "Chicken Jollof Rice",
    );
    expect(answerMmiRetrieval("Give me a South African dinner recipe")?.reply).toContain(
      "South African",
    );
    const quick = answerMmiRetrieval("Give me a 20-minute dinner.");
    expect(quick?.intent).toBe("search");
    expect(quick?.recipeIds.length).toBeGreaterThan(0);
    const dairyFree = answerMmiRetrieval("Find something with no dairy.");
    expect(dairyFree?.recipeIds.length).toBeGreaterThan(0);
    expect(answerMmiRetrieval("Show me a high-protein lunch.")?.recipeIds.length).toBeGreaterThan(
      0,
    );
  });

  it("does not intercept unsupported nutrition, storage or substitution questions", () => {
    expect(answerMmiRetrieval("How many calories are in South African Beef Bobotie?")).toBeNull();
    expect(answerMmiRetrieval("Can I freeze South African Beef Bobotie?")).toBeNull();
    expect(answerMmiRetrieval("How do I reheat South African Beef Bobotie?")).toBeNull();
    expect(answerMmiRetrieval("What wine goes with South African Beef Bobotie?")).toBeNull();
    expect(answerMmiRetrieval("Can I replace the eggs?")).toBeNull();
    expect(answerMmiRetrieval("Is this safe for someone with an egg allergy?")).toBeNull();
  });

  it("answers allergen metadata questions without filtering out the named recipe", () => {
    const answer = answerMmiRetrieval("Is South African Beef Bobotie gluten-free?");
    expect(answer?.intent).toBe("allergen");
    expect(answer?.reply).toContain("South African Beef Bobotie");
    expect(answer?.reply).toContain("containing gluten");
  });

  it("never recommends a recipe that conflicts with a saved allergy", () => {
    const preferences = normalizePreferences({
      allergies: ["Eggs"],
      onboarding_completed: true,
    });
    const answer = answerMmiRetrieval("Recommend me a bobotie recipe.", { preferences });
    expect(answer?.safety.safe).toBe(false);
    expect(answer?.recipeIds).toHaveLength(0);
    expect(answer?.reply).toContain("can't safely recommend");
    expect(answer?.reply).toContain("Eggs");
  });

  it("warns when an ingredient question names a conflicting recipe", () => {
    const preferences = normalizePreferences({
      allergies: ["Eggs"],
      onboarding_completed: true,
    });
    const answer = answerMmiRetrieval("What ingredients do I need for bobotie?", { preferences });
    expect(answer?.reply).toContain("uses:");
    expect(answer?.reply).toContain("conflicts with your saved allergy: Eggs");
  });
});
