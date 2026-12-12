import { describe, expect, it } from "vitest";
import { answerMmiFaq, listMmiFaqEntries } from "@/lib/mmi/faq";
import { routeMmiRequest } from "@/lib/mmi/router.server";

describe("MMI kitchen FAQ", () => {
  it("keeps a broad, non-trivial question bank", () => {
    expect(listMmiFaqEntries().length).toBeGreaterThanOrEqual(100);
  });

  it.each([
    ["How long do I boil eggs?", "hard-boiled-eggs"],
    ["What temperature is chicken safe?", "chicken-safe-temperature"],
    ["How much protein should I eat per meal?", "protein"],
    ["How do I fix too salty soup?", "salt-fix"],
    ["How long can I keep leftovers in the fridge?", "leftover-storage"],
    ["Can I substitute butter with oil?", "butter-substitute"],
    ["What is bobotie?", "bobotie"],
    ["Is it safe to refreeze chicken?", "refreezing-chicken"],
    ["What can I use instead of buttermilk?", "buttermilk-substitute"],
    ["How long can I keep cooked chicken in the fridge?", "cooked-chicken-fridge"],
    ["How do I know if chicken has gone bad?", "chicken-spoilage"],
    ["How do I get crispy roast potatoes?", "crispy-roast-potatoes"],
    ["How should I store avocados?", "avocado-storage"],
  ])("answers %s without an AI call", (question, id) => {
    const answer = answerMmiFaq(question);
    expect(answer?.id).toBe(id);
    expect(answer?.reply.length).toBeGreaterThan(40);
  });

  it("routes common kitchen questions deterministically", () => {
    const result = routeMmiRequest("How long do I boil eggs?");
    expect(result.intercept).toBe(true);
    expect(result.status).toBe("answered");
    expect(result.engine).toBe("deterministic");
    expect(result.reply).toContain("9–12 minutes");
  });

  it("does not invent an answer for unrelated conversation", () => {
    expect(answerMmiFaq("Tell me a joke")).toBeNull();
    expect(routeMmiRequest("Tell me a joke").intercept).toBe(false);
  });
});
