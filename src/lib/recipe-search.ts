import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { generateRecipe } from "@/lib/ai.functions";
import { withTimeout } from "@/lib/async-timeout";
import { assertServerObject } from "@/lib/server-result";
import { RECIPE_FREE_LIMIT_MESSAGE } from "@/lib/freemium";
import { recipesByCategoryQuery, type RecipeRecord } from "@/lib/queries";
import { loadRecipeSearchImages } from "@/lib/recipe-search-images";
import { isInternalConfigError, toUserFacingError } from "@/lib/user-facing-errors";

export type SearchOrGenerateResult =
  { kind: "matches"; matches: RecipeRecord[] } | { kind: "generated"; slug: string };

export function buildRecipeGenerationPrompt(query: string, category?: string): string {
  const trimmed = query.trim();
  if (category && category !== "All") {
    const normalizedCat = category.trim().toLowerCase();
    if (!trimmed.toLowerCase().includes(normalizedCat)) {
      return `${category.trim()} ${trimmed}`;
    }
  }
  return trimmed;
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Prefer the one recipe the user clearly asked for; keep broad searches as a list. */
export function pickDirectSearchMatch(matches: RecipeRecord[], query: string): RecipeRecord | null {
  const term = normalizeSearchText(query);
  if (!term) return null;
  const exact = matches.find(
    (recipe) =>
      normalizeSearchText(recipe.name) === term || normalizeSearchText(recipe.slug) === term,
  );
  if (exact) return exact;
  if (matches.length === 1) return matches[0];
  return null;
}

export type RecipeSearchDestination = { kind: "recipe"; slug: string } | { kind: "list" };

export function searchResultDestination(
  result: SearchOrGenerateResult,
  query: string,
): RecipeSearchDestination {
  if (result.kind === "generated") return { kind: "recipe", slug: result.slug };
  const direct = pickDirectSearchMatch(result.matches, query);
  return direct ? { kind: "recipe", slug: direct.slug } : { kind: "list" };
}

export async function searchOrGenerateRecipe({
  query,
  category,
  queryClient,
  fetchCatalog,
  generateFn,
  loadImagesFn,
  loadImages = true,
  onGenerating,
}: {
  query: string;
  category?: string;
  queryClient: QueryClient;
  fetchCatalog?: (category: string | undefined, search: string) => Promise<RecipeRecord[]>;
  generateFn?: (promptQuery: string) => Promise<{ slug: string }>;
  loadImagesFn?: (matches: RecipeRecord[], qc: QueryClient) => void | Promise<void>;
  loadImages?: boolean;
  onGenerating?: (query: string) => void;
}): Promise<SearchOrGenerateResult> {
  const term = query.trim();
  const activeCategory = category && category !== "All" ? category : undefined;

  const catalogFetcher =
    fetchCatalog ?? ((cat, search) => queryClient.fetchQuery(recipesByCategoryQuery(cat, search)));
  const matches = await catalogFetcher(activeCategory, term);

  if (matches.length > 0) {
    if (loadImages) {
      const imageLoader = loadImagesFn ?? loadRecipeSearchImages;
      void imageLoader(matches, queryClient);
    }
    return { kind: "matches", matches };
  }

  onGenerating?.(term);
  const promptQuery = buildRecipeGenerationPrompt(term, activeCategory);
  const generator: (query: string) => Promise<{ slug: string }> =
    generateFn ?? ((q) => generateRecipe({ data: { query: q } }));
  const result = assertServerObject<{ slug: string }>(
    await withTimeout(
      generator(promptQuery),
      60_000,
      "Recipe generation took too long. Please try again.",
    ),
    "Recipe generation failed. Please try again.",
  );
  if (!result.slug) throw new Error("Recipe generation failed. Please try again.");
  void queryClient.invalidateQueries({ queryKey: ["recipes"] }).catch(() => undefined);
  return { kind: "generated", slug: result.slug };
}

export function toastRecipeGenerationError(err: unknown) {
  const message = err instanceof Error ? err.message : "";
  if (/AUTH_REQUIRED|Unauthorized|Invalid user session|No authorization/i.test(message)) {
    toast.error("Your session expired", {
      description: "Please sign in again to generate a recipe.",
    });
    return;
  }
  if (/free recipe generations|MEALMATE_LIMIT_RECIPE/i.test(message)) {
    toast.message("Daily recipe limit reached", {
      description: RECIPE_FREE_LIMIT_MESSAGE,
      action: { label: "Upgrade", onClick: () => (window.location.href = "/premium") },
    });
    return;
  }
  if (/MEALMATE_LIMIT_AI_/i.test(message)) {
    toast.message("Mia AI allowance reached", {
      description: message.replace(/^MEALMATE_LIMIT_AI_(DAILY|MONTHLY):\s*/i, ""),
    });
    return;
  }
  if (/Too many requests|rate limit|slow down|429/i.test(message)) {
    toast.error("Too many recipe requests", {
      description: "Please wait a few seconds before asking Mia for another recipe.",
    });
    return;
  }
  if (/allergy/i.test(message)) {
    toast.error("Allergy safety check triggered", {
      description: toUserFacingError(err, "Mia could not verify that recipe safely."),
    });
    return;
  }
  if (/402|premium|subscription/i.test(message)) {
    toast.error("Premium required to generate recipes", {
      description: "Upgrade to MealMate Premium to let Mia create custom recipes on demand.",
    });
    return;
  }
  if (isInternalConfigError(err) || /MealMate AI /i.test(message)) {
    toast.error("AI recipe service unavailable", {
      description: "Mia is temporarily unavailable. Please try again in a moment.",
    });
    return;
  }
  if (/timed out|timeout|took too long|AbortError|TimeoutError/i.test(message)) {
    toast.error("Couldn't generate that recipe", {
      description: "Mia took a little too long to finish that recipe. Please try again.",
    });
    return;
  }
  if (/Failed to fetch|NetworkError|offline/i.test(message)) {
    toast.error("Connection issue", {
      description: "Check your internet connection and try generating again.",
    });
    return;
  }
  toast.error("Couldn't generate that recipe", {
    description: "The kitchen assistant is unavailable right now. Please try again.",
  });
}
