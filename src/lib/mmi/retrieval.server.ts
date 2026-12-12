import { evaluateRecipeAllergens, preferenceScore, type FoodPreferences } from "@/lib/preferences";
import recipes from "./retrieval-recipes.json";

export type RetrievalRecipe = (typeof recipes)[number] & { time_known?: boolean };

export type MmiRetrievalIntent =
  "ingredients" | "cuisine" | "time" | "recipe" | "about" | "search" | "allergen";

export type MmiRetrievalContext = {
  preferences?: FoodPreferences | null;
  pantry?: string[];
  recipe?: {
    name?: string;
    servings?: number;
    ingredients?: string[];
  } | null;
};

export type MmiRetrievalSafety = {
  safe: boolean;
  matchedAllergens: string[];
  uncertainIngredients: string[];
  warning: string | null;
};

export type MmiRetrievalAnswer = {
  reply: string;
  recipeIds: string[];
  intent: MmiRetrievalIntent;
  confidence: number;
  safety: MmiRetrievalSafety;
  warnings: string[];
  citations: string[];
};

export type ScoredRetrievalRecipe = {
  recipe: RetrievalRecipe;
  score: number;
  confidence: number;
  safety: MmiRetrievalSafety;
};

const STOPWORDS = new Set(
  `a an and are as at be been but by can could did do does for from had has have he her here him his how i if in into is it its just me more most my no not of on or our out she should so some than that the their them then there these they this those to too up us was we were what when where which who why will with would you your recipe recipes make making cook cooking need want give show find please tell about minute minutes quick easy meal dish dinner lunch breakfast`.split(
    /\s+/,
  ),
);

const PHRASE_SYNONYMS: Array<[RegExp, string]> = [
  [/\bground beef\b/g, "beef mince"],
  [/\bground meat\b/g, "mince"],
  [/\bgroundnut(s)?\b/g, "peanut"],
  [/\beggplant\b/g, "aubergine"],
  [/\bcilantro\b/g, "coriander"],
  [/\bshrimp\b/g, "prawn"],
  [/\bsausage\b/g, "wors"],
  [/\bmilk tart\b/g, "melktert"],
  [/\bmaize meal\b/g, "pap"],
  [/\bdumpling(s)?\b/g, "dombolo"],
];

const TOKEN_SYNONYMS: Record<string, string[]> = {
  beef: ["mince"],
  mince: ["beef"],
  chicken: ["poultry"],
  poultry: ["chicken"],
  aubergine: ["eggplant"],
  eggplant: ["aubergine"],
  coriander: ["cilantro"],
  cilantro: ["coriander"],
  prawn: ["shrimp"],
  shrimp: ["prawn"],
  wors: ["sausage"],
  sausage: ["wors"],
  melktert: ["milk", "tart"],
  pap: ["maize", "meal"],
  dombolo: ["dumpling"],
  morogo: ["spinach"],
  spinach: ["morogo"],
  chakalaka: ["relish"],
  potjie: ["potjiekos"],
  potjiekos: ["potjie"],
  bredie: ["stew"],
  jollof: ["rice"],
  shiro: ["chickpea"],
  sukuma: ["kale"],
  wiki: ["kale"],
  umphokoqo: ["maize", "meal"],
};

const ALLERGEN_LABEL_PATTERNS: Array<[RegExp, string]> = [
  [/\b(peanut|groundnut)s?\b/i, "peanut"],
  [/\b(tree nuts?|almond|cashew|walnut|pecan|pistachio|hazelnut|macadamia)\b/i, "tree nuts"],
  [/\b(milk|lactose|dairy|cheese|butter|cream|yogurt|yoghurt)\b/i, "dairy"],
  [/\b(egg|eggs)\b/i, "egg"],
  [/\b(wheat|gluten|flour|bread)\b/i, "gluten"],
  [/\bsoy(a)?\b/i, "soy"],
  [/\bfish\b/i, "fish"],
  [/\b(shellfish|prawn|shrimp|crab|lobster)\b/i, "shellfish"],
  [/\bsesame\b/i, "sesame"],
];

function normalise(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stem(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith("oes") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("ses") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function tokenise(value: string): string[] {
  const normalised = PHRASE_SYNONYMS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    normalise(value),
  );
  return normalised
    .split(" ")
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token) && !/^\d+$/.test(token))
    .map(stem);
}

function expandToken(token: string): string[] {
  return [token, ...(TOKEN_SYNONYMS[token] ?? []).map(stem)];
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j]!;
      previous[j] = Math.min(
        previous[j]! + 1,
        previous[j - 1]! + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

function fuzzyMatch(token: string, candidates: Set<string>): boolean {
  if (token.length < 5) return false;
  for (const candidate of candidates) {
    if (candidate.length < 5) continue;
    if (levenshtein(token, candidate) <= (token.length >= 7 ? 2 : 1)) return true;
  }
  return false;
}

export function extractDietaryFilters(message: string): string[] {
  const filters: string[] = [];
  if (/\bvegetarian\b/i.test(message)) filters.push("vegetarian");
  if (/\bvegan\b/i.test(message)) filters.push("vegan");
  if (/\b(gluten[- ]free|no gluten)\b/i.test(message)) filters.push("gluten-free");
  if (/\b(dairy[- ]free|no dairy)\b/i.test(message)) filters.push("dairy-free");
  if (/\bhigh[- ]protein\b/i.test(message)) filters.push("high-protein");
  if (/\blow[- ]carb\b/i.test(message)) filters.push("low-carb");
  return filters;
}

export function extractMaxMinutes(message: string): number | null {
  const match = message.match(/\b(\d{1,3})\s*(?:-|\s)?\s*(?:minute|min|minutes)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 240 ? value : null;
}

function allergenFromMessage(message: string): string | null {
  for (const [pattern, label] of ALLERGEN_LABEL_PATTERNS) {
    if (pattern.test(message)) return label;
  }
  return null;
}

function safetyFor(
  recipe: RetrievalRecipe,
  preferences: FoodPreferences | null | undefined,
): MmiRetrievalSafety {
  if (!preferences) {
    return { safe: true, matchedAllergens: [], uncertainIngredients: [], warning: null };
  }
  const result = evaluateRecipeAllergens(preferences, {
    name: recipe.name,
    description: recipe.description,
    ingredients: recipe.ingredients,
  });
  return {
    safe: result.safe,
    matchedAllergens: result.matchedAllergens,
    uncertainIngredients: result.uncertainIngredients,
    warning: result.warningSummary,
  };
}

const NON_MEAL_PATTERN =
  /\b(dessert|drink|cocktail|mocktail|smoothie|sauce|dressing|condiment|dip|spread|marinade|seasoning|syrup|jam)\b/;

function mealCategoryMatches(recipe: RetrievalRecipe, meal: string): boolean {
  const category = normalise(recipe.meal_category ?? "");
  const isBreakfast = /\b(breakfast|brunch)\b/.test(category);
  const isDessert = /\b(dessert|baking|sweet|pudding|cake)\b/.test(category);
  const isMain = /\b(main|dinner|lunch|supper|entree)\b/.test(category);
  const isSoupOrSalad = /\b(soup|salad)\b/.test(category);
  const isSnack = /\b(snack|side)\b/.test(category);

  if (meal === "breakfast" || meal === "brunch") return isBreakfast || isMain;
  if (meal === "dessert") return isDessert;
  if (meal === "snack") return isSnack || isDessert || isMain;
  return isMain || isSoupOrSalad;
}

/** Time/diet-only requests need a meal, not an alphabetically convenient condiment. */
function genericMealScore(recipe: RetrievalRecipe): number {
  const haystack = normalise(`${recipe.name} ${recipe.meal_category ?? ""}`);
  let score = 0;
  if (/\b(dinner|lunch|supper|main|entree)\b/.test(haystack)) score += 3;
  else if (/\b(breakfast|brunch)\b/.test(haystack)) score += 2;
  else if (/\b(snack|side)\b/.test(haystack)) score += 1;
  if (NON_MEAL_PATTERN.test(haystack)) score -= 4;
  return score;
}

function scoreRecipe(
  recipe: RetrievalRecipe,
  message: string,
  filters: string[],
  maxMinutes: number | null,
  pantry: string[],
): number {
  const queryNormalised = normalise(message);
  const nameNormalised = normalise(recipe.name);
  if (!queryNormalised) return 0;

  if (recipe.dietary_tags) {
    for (const filter of filters) {
      if (!recipe.dietary_tags.includes(filter)) return 0;
    }
  } else if (filters.length > 0) {
    return 0;
  }

  const hasKnownTime =
    recipe.time_known ?? (recipe.prep_time_minutes != null || recipe.cook_time_minutes != null);
  const totalMinutes = (recipe.prep_time_minutes ?? 0) + (recipe.cook_time_minutes ?? 0);
  if (maxMinutes !== null && (!hasKnownTime || totalMinutes > maxMinutes)) return 0;

  let score = filters.length > 0 || maxMinutes !== null ? 2 : 0;
  if (queryNormalised === nameNormalised) score += 120;
  else if (nameNormalised.length >= 4 && queryNormalised.includes(nameNormalised)) score += 80;
  else if (queryNormalised.length >= 4 && nameNormalised.includes(queryNormalised)) score += 50;

  const requestedMeal = queryNormalised.match(
    /\b(breakfast|brunch|lunch|dinner|supper|snack|dessert)\b/,
  )?.[0];
  if (requestedMeal) {
    if (!mealCategoryMatches(recipe, requestedMeal)) return 0;
    score += 4;
  }

  const queryTokens = tokenise(message);
  const asksForNonMeal = /\b(dessert|drink|cocktail|mocktail|smoothie|beverage)\b/i.test(message);
  if (queryTokens.length === 0 && !asksForNonMeal) score += genericMealScore(recipe);

  const nameTokens = new Set(tokenise(recipe.name));
  const ingredientTokens = new Set(tokenise(recipe.ingredients.join(" ")));
  const cuisineTokens = new Set(tokenise(recipe.cuisine ?? ""));
  const tagTokens = new Set(tokenise((recipe.dietary_tags ?? []).join(" ")));
  const pantryTokens = new Set(pantry.flatMap((item) => tokenise(item)));

  for (const token of queryTokens) {
    const variants = expandToken(token);
    const matchesName = variants.some((variant) => nameTokens.has(variant));
    const matchesIngredient = variants.some((variant) => ingredientTokens.has(variant));
    const matchesCuisine = variants.some((variant) => cuisineTokens.has(variant));
    const matchesTag = variants.some((variant) => tagTokens.has(variant));

    if (matchesName) score += 4;
    else if (matchesIngredient) score += 1.5;
    else if (matchesCuisine) score += 2;
    else if (matchesTag) score += 2;
    else if (fuzzyMatch(token, nameTokens)) score += 4;
    else if (fuzzyMatch(token, ingredientTokens)) score += 0.8;

    if (pantryTokens.has(token)) score += 0.75;
  }

  const ingredientText = normalise(recipe.ingredients.join(" "));
  for (const token of queryTokens) {
    if (token.length >= 4 && ingredientText.includes(token)) score += 0.4;
  }

  return score;
}

export function isMmiRetrievalEnabled(): boolean {
  return process.env.MMI_RETRIEVAL_ENABLED !== "false";
}

export function retrieveMmiRecipes(
  query: string,
  limit = 5,
  context: MmiRetrievalContext = {},
): RetrievalRecipe[] {
  return retrieveMmiRecipesScored(query, limit, context).map((entry) => entry.recipe);
}

export function rankMmiRecipes(
  candidates: RetrievalRecipe[],
  query: string,
  limit = 5,
  context: MmiRetrievalContext = {},
): ScoredRetrievalRecipe[] {
  const filters = extractDietaryFilters(query);
  const maxMinutes = extractMaxMinutes(query);
  const pantry = context.pantry ?? [];
  const hasQueryTerms = tokenise(query).length > 0;
  const hasConstraints = filters.length > 0 || maxMinutes !== null || pantry.length > 0;
  if (!hasQueryTerms && !hasConstraints) return [];
  const minimumScore = hasQueryTerms ? (hasConstraints ? 2 : 4) : 0;
  const scored = candidates
    .map((recipe) => {
      const preferenceBonus = context.preferences
        ? Math.max(0, preferenceScore(context.preferences, recipe.name, recipe.ingredients)) / 4
        : 0;
      const score = scoreRecipe(recipe, query, filters, maxMinutes, pantry) + preferenceBonus;
      return {
        recipe,
        score,
        confidence: Math.min(0.99, score / 20),
        safety: safetyFor(recipe, context.preferences),
      };
    })
    .filter((entry) => entry.score >= minimumScore)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.safety.safe) - Number(a.safety.safe) ||
        a.recipe.name.localeCompare(b.recipe.name),
    );

  return scored.slice(0, Math.max(1, Math.min(limit, 10)));
}

export function retrieveMmiRecipesScored(
  query: string,
  limit = 5,
  context: MmiRetrievalContext = {},
): ScoredRetrievalRecipe[] {
  return rankMmiRecipes(recipes, query, limit, context);
}

function detectIntent(message: string): MmiRetrievalIntent | "unsupported" {
  const lower = message.toLowerCase();
  if (
    /\b(calorie|calories|nutrition|macros?)\b/.test(lower) ||
    /\bhow (much|many)\b.*\b(calorie|protein|carb|fat)s?\b/.test(lower)
  ) {
    return "unsupported";
  }
  if (
    /\b(freez(e|ing|er)?|frozen|reheat(ing)?|thaw(ing)?|wine|pairing|leftover|storage|store|safe to eat|food safety|temperature)\b/.test(
      lower,
    )
  ) {
    return "unsupported";
  }
  if (/\b(substitut|substitute|replace|replacement|swap|instead of)\b/.test(lower)) {
    return "unsupported";
  }
  if (/\b(meal plan|weekly plan|seven[- ]day|7[- ]day|plan my meals)\b/.test(lower)) {
    return "unsupported";
  }
  if (/\b(allerg|gluten[- ]free|dairy[- ]free|egg[- ]free|nut[- ]free|safe for)\b/.test(lower)) {
    return "allergen";
  }
  if (/\bingredient/.test(lower)) return "ingredients";
  if (/\b(which cuisine|what cuisine|where .* from)\b/.test(lower)) return "cuisine";
  if (/\b(how long|take to cook|cooking time|prep time)\b/.test(lower)) return "time";
  if (/\b(tell me about|what is)\b/.test(lower)) return "about";
  if (/\bwhat should i (cook|make|eat)\b/.test(lower)) return "search";
  if (/\b(recipe|make|cook)\b/.test(lower)) return "recipe";
  return "search";
}

function formatRecipe(recipe: RetrievalRecipe): string {
  const provenance = recipe.provenance;
  const source = provenance?.source_name ?? "MealMate MMI recipe set";
  const verification = provenance?.human_verified ? "human-verified" : "not human-verified";
  return [
    `**${recipe.name}**`,
    recipe.description ?? "",
    `**Cuisine:** ${recipe.cuisine ?? "not recorded"}`,
    `**Time:** ${recipe.prep_time_minutes ?? "?"} min prep + ${recipe.cook_time_minutes ?? "?"} min cook`,
    `**Serves:** ${recipe.servings ?? "not recorded"}`,
    `**Allergens declared:** ${(recipe.allergens ?? []).join(", ") || "none declared"}`,
    `**Source:** ${source} (${verification})`,
    "**Ingredients**",
    ...recipe.ingredients.map((ingredient) => `- ${ingredient}`),
    "**Method**",
    ...recipe.instructions.map((step, index) => `${index + 1}. ${step}`),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function answerAllergen(
  message: string,
  matches: ScoredRetrievalRecipe[],
  context: MmiRetrievalContext,
): MmiRetrievalAnswer | null {
  const top = matches[0];
  if (!top) return null;
  const requested = allergenFromMessage(message);
  const declared = (top.recipe.allergens ?? []).map((item) => item.toLowerCase());
  const contains = requested
    ? declared.some((item) => item.includes(requested) || requested.includes(item))
    : top.safety.matchedAllergens.length > 0;
  const conflict = top.safety.matchedAllergens;
  const warnings = [
    "Allergen answers use stored recipe metadata only. Check packaging, sauces and cross-contamination.",
  ];
  if (top.recipe.provenance?.human_verified !== true) {
    warnings.push("This recipe record is generated and has not been human-verified.");
  }

  const label = requested ?? conflict[0] ?? "your saved allergies";
  const conflictNote =
    conflict.length > 0
      ? ` It also conflicts with your saved allergy: ${conflict.join(", ")}.`
      : "";
  const reply = contains
    ? `${top.recipe.name} is listed as containing ${label}. Do not treat it as safe for a ${label} allergy.${conflictNote}`
    : conflict.length > 0
      ? `${top.recipe.name} conflicts with your saved allergy: ${conflict.join(", ")}. I cannot recommend it as safe.`
      : `${top.recipe.name} is not listed as containing ${label} in its stored allergen metadata, but this is not an allergen guarantee. Check labels and ask the manufacturer when unsure.`;

  return {
    reply,
    recipeIds: [top.recipe.id],
    intent: "allergen",
    confidence: top.confidence,
    safety: top.safety,
    warnings,
    citations: top.recipe.source_url ? [top.recipe.source_url] : [],
  };
}

/**
 * Answers only high-confidence, source-backed recipe requests. Returning null
 * leaves Mia's existing model route untouched.
 */
export function answerMmiRetrieval(
  message: string,
  context: MmiRetrievalContext = {},
  candidates?: RetrievalRecipe[],
): MmiRetrievalAnswer | null {
  const intent = detectIntent(message);
  if (intent === "unsupported") return null;

  // "Gluten-free" in an allergen question asks about the recipe, not a browse filter.
  const retrievalMessage =
    intent === "allergen" ? message.replace(/\b(gluten|dairy|egg|nut)[- ]free\b/gi, "$1") : message;
  const matches = candidates
    ? rankMmiRecipes(candidates, retrievalMessage, 5, context)
    : retrieveMmiRecipesScored(retrievalMessage, 5, context);
  if (matches.length === 0) return null;

  if (intent === "allergen") return answerAllergen(message, matches, context);

  const safeMatches = matches.filter((entry) => entry.safety.safe);
  const unsafeMatches = matches.filter((entry) => !entry.safety.safe);
  const recommendation = intent === "recipe" || intent === "search";
  if (recommendation && safeMatches.length === 0 && unsafeMatches.length > 0) {
    const blocked = unsafeMatches[0]!;
    return {
      reply: `I can't safely recommend ${blocked.recipe.name} because it conflicts with your saved allergy: ${blocked.safety.matchedAllergens.join(", ")}. I don't have a verified safe alternative in the accepted recipe set.`,
      recipeIds: [],
      intent,
      confidence: blocked.confidence,
      safety: blocked.safety,
      warnings: [
        "No safe recipe was returned rather than risking an allergen conflict.",
        "This recipe set is generated and not human-verified.",
      ],
      citations: [],
    };
  }

  const top = (recommendation ? safeMatches[0] : matches[0])!;
  const recipeIds = (recommendation ? safeMatches : matches).map((entry) => entry.recipe.id);
  const warnings: string[] = [];
  if (top.safety.warning) warnings.push(top.safety.warning);
  if (top.recipe.provenance?.human_verified !== true) {
    warnings.push("Recipe record is generated and not human-verified.");
  }
  const citations = top.recipe.source_url ? [top.recipe.source_url] : [];
  const base = {
    recipeIds,
    intent,
    confidence: top.confidence,
    safety: top.safety,
    warnings,
    citations,
  };

  if (intent === "ingredients") {
    const conflictNote = top.safety.matchedAllergens.length
      ? `\n\nWarning: this recipe conflicts with your saved allergy: ${top.safety.matchedAllergens.join(", ")}.`
      : "";
    return {
      ...base,
      reply: `${top.recipe.name} uses:\n${top.recipe.ingredients.map((item) => `- ${item}`).join("\n")}${conflictNote}`,
    };
  }
  if (intent === "cuisine") {
    return {
      ...base,
      reply: `${top.recipe.name} is recorded as ${top.recipe.cuisine ?? "an international"} cuisine in the accepted MealMate recipe set.`,
    };
  }
  if (intent === "time") {
    return {
      ...base,
      reply: `${top.recipe.name} takes about ${top.recipe.prep_time_minutes ?? "?"} minutes to prepare and ${top.recipe.cook_time_minutes ?? "?"} minutes to cook.`,
    };
  }
  if (intent === "about") {
    return {
      ...base,
      reply: `${top.recipe.name}: ${top.recipe.description ?? "No description is recorded."}`,
    };
  }
  if (intent === "recipe") {
    return { ...base, reply: formatRecipe(top.recipe) };
  }
  return {
    ...base,
    reply: `I found these accepted recipes:\n${(safeMatches.length > 0 ? safeMatches : matches)
      .map((entry) => `- ${entry.recipe.name} (${entry.recipe.cuisine ?? "International"})`)
      .join("\n")}`,
  };
}
