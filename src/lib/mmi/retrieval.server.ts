import recipes from "./retrieval-recipes.json";

type RetrievalRecipe = (typeof recipes)[number];

export type MmiRetrievalAnswer = {
  reply: string;
  recipeIds: string[];
  intent: "ingredients" | "cuisine" | "time" | "recipe" | "about" | "search";
};

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return normalise(value)
    .split(" ")
    .filter((token) => token.length >= 3);
}

function score(recipe: RetrievalRecipe, query: string): number {
  const name = normalise(recipe.name);
  const queryNormalised = normalise(query);
  if (queryNormalised.includes(name)) return 100;
  const queryTokens = new Set(tokens(query));
  const nameTokens = new Set(tokens(recipe.name));
  let overlap = 0;
  for (const token of queryTokens) if (nameTokens.has(token)) overlap += 1;
  const ingredientText = normalise(recipe.ingredients.join(" "));
  for (const token of queryTokens) if (ingredientText.includes(token)) overlap += 0.25;
  return overlap;
}

export function isMmiRetrievalEnabled(): boolean {
  return process.env.MMI_RETRIEVAL_ENABLED !== "false";
}

export function retrieveMmiRecipes(query: string, limit = 5): RetrievalRecipe[] {
  return recipes
    .map((recipe) => ({ recipe, score: score(recipe, query) }))
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name))
    .slice(0, Math.max(1, Math.min(limit, 10)))
    .map((entry) => entry.recipe);
}

function formatRecipe(recipe: RetrievalRecipe): string {
  return [
    recipe.name,
    recipe.description ?? "",
    `Cuisine: ${recipe.cuisine ?? "not recorded"}`,
    `Time: ${recipe.prep_time_minutes ?? "?"} min prep + ${recipe.cook_time_minutes ?? "?"} min cook`,
    `Serves: ${recipe.servings ?? "not recorded"}`,
    "Ingredients:",
    ...recipe.ingredients.map((ingredient) => `- ${ingredient}`),
    "Method:",
    ...recipe.instructions.map((step, index) => `${index + 1}. ${step}`),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Answers only high-confidence, source-backed recipe requests. Returning null
 * leaves Mia's existing model route untouched.
 */
export function answerMmiRetrieval(message: string): MmiRetrievalAnswer | null {
  const lower = message.toLowerCase();
  const intent: MmiRetrievalAnswer["intent"] = /ingredient/.test(lower)
    ? "ingredients"
    : /which cuisine|where .* from|what cuisine/.test(lower)
      ? "cuisine"
      : /how long|take to cook|cooking time|prep time/.test(lower)
        ? "time"
        : /tell me about|what is/.test(lower)
          ? "about"
          : /recipe|make|cook/.test(lower)
            ? "recipe"
            : "search";
  const matches = retrieveMmiRecipes(message, 3);
  const top = matches[0];
  if (!top) return null;
  const recipeIds = matches.map((recipe) => recipe.id);
  if (intent === "ingredients") {
    return { intent, recipeIds, reply: `${top.name} uses:\n${top.ingredients.map((item) => `- ${item}`).join("\n")}` };
  }
  if (intent === "cuisine") {
    return { intent, recipeIds, reply: `${top.name} is recorded as ${top.cuisine ?? "an international"} cuisine in the accepted MealMate recipe set.` };
  }
  if (intent === "time") {
    return {
      intent,
      recipeIds,
      reply: `${top.name} takes about ${top.prep_time_minutes ?? "?"} minutes to prepare and ${top.cook_time_minutes ?? "?"} minutes to cook.`,
    };
  }
  if (intent === "about") {
    return { intent, recipeIds, reply: `${top.name}: ${top.description ?? "No description is recorded."}` };
  }
  if (intent === "recipe") {
    return { intent, recipeIds, reply: formatRecipe(top) };
  }
  return {
    intent,
    recipeIds,
    reply: `I found these accepted recipes:\n${matches.map((recipe) => `- ${recipe.name} (${recipe.cuisine ?? "International"})`).join("\n")}`,
  };
}
