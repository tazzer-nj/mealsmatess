import {
  answerMmiRetrieval,
  extractDietaryFilters,
  type MmiRetrievalContext,
  type RetrievalRecipe,
} from "@/lib/mmi/retrieval.server";
import { getNeonSql, isNeonConfigured } from "@/server/neon.server";

type NeonRecipeRow = {
  slug: string;
  name: string;
  description: string | null;
  cuisine: string | null;
  category: string | null;
  meal_type: string | null;
  diet_tags: unknown;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  cooking_time_minutes: number | null;
  difficulty: string | null;
  servings: number | null;
  ingredients: unknown;
  steps: unknown;
};

const STOP_WORDS = new Set(
  `a an and are as at be been but by can could did do does for from had has have he her here him his how i if in into is it its just me more most my no not of on or our out she should so some than that the their them then there these they this those to too up us was we were what when where which who why will with would you your recipe recipes make making cook cooking need want give show find please tell about minute minutes quick easy meal dish dinner lunch breakfast`.split(
    /\s+/,
  ),
);

export function isNeonMmiEnabled(): boolean {
  return process.env["MMI_NEON_RETRIEVAL"] !== "false" && isNeonConfigured();
}

function searchTerms(message: string): string[] {
  return Array.from(
    new Set(
      message
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.filter((token) => token.length > 2 && !STOP_WORDS.has(token)) ?? [],
    ),
  ).slice(0, 8);
}

function mealType(message: string): string | null {
  const match = message.match(/\b(breakfast|brunch|lunch|dinner|supper|snack|dessert)\b/i);
  return match ? match[1].toLowerCase() : null;
}

function maxMinutes(message: string): number | null {
  const match = message.match(/\b(\d{1,3})\s*(?:-|\s)?\s*(?:min|mins|minute|minutes)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 240 ? value : null;
}

const NON_MEAL_CATEGORY_PATTERN =
  /(sauce|dressing|condiment|dip|spread|marinade|seasoning|syrup|jam|salsa|\bside\b)/i;

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function ingredientText(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        const record = item as { name?: unknown; quantity?: unknown };
        const name = typeof record.name === "string" ? record.name.trim() : "";
        const quantity = typeof record.quantity === "string" ? record.quantity.trim() : "";
        return [quantity, name].filter(Boolean).join(" ");
      }
      return "";
    })
    .filter(Boolean);
}

function mapRow(row: NeonRecipeRow): RetrievalRecipe {
  const now = new Date().toISOString();
  return {
    id: row.slug,
    name: row.name,
    description: row.description ?? "",
    cuisine: row.cuisine ?? "International",
    meal_category: [row.meal_type, row.category].filter(Boolean).join(" ") || "main",
    prep_time_minutes: row.prep_time_minutes ?? 0,
    cook_time_minutes: row.cook_time_minutes ?? row.cooking_time_minutes ?? 0,
    time_known:
      row.prep_time_minutes != null ||
      row.cook_time_minutes != null ||
      row.cooking_time_minutes != null,
    servings: row.servings ?? 0,
    difficulty: row.difficulty ?? "medium",
    ingredients: ingredientText(row.ingredients),
    instructions: asStringArray(row.steps),
    dietary_tags: asStringArray(row.diet_tags).map((tag) => tag.toLowerCase().replace(/\s+/g, "-")),
    allergens: [],
    provenance: {
      source_type: "database",
      source_name: "MealMate Neon recipe catalog",
      source_url: null,
      license: "original",
      license_url: null,
      license_status: "original",
      retrieved_at: now,
      generator: "neon-catalog",
      generated_at: now,
      authenticity: "Imported recipe record; verify the source before relying on it.",
      human_verified: false,
    },
    license: "original",
    source_url: null,
  };
}

const SELECT_COLUMNS = `slug, name, description, cuisine, category, meal_type, diet_tags,
  prep_time_minutes, cook_time_minutes, cooking_time_minutes, difficulty, servings, ingredients, steps`;

/**
 * Broadens deterministic MMI retrieval beyond the bundled pilot set. Neon is
 * preferred for recipe/technique lookups once the static FAQ has not answered,
 * and the same allergen, preference and confidence scoring is applied to the
 * returned candidates.
 */
export async function answerMmiFromNeon(
  message: string,
  context: MmiRetrievalContext = {},
): Promise<ReturnType<typeof answerMmiRetrieval>> {
  const sql = getNeonSql();
  if (!sql) return null;

  const terms = searchTerms(message);
  const limit = maxMinutes(message);
  const patterns = terms.map((term) => `%${term}%`);
  const dietFilters = extractDietaryFilters(message);
  const dietPatterns = dietFilters.map((filter) => `%${filter.replace(/-/g, " ")}%`);
  const meal = mealType(message);
  const wantsDrinks =
    /\b(drink|drinks|beverage|beverages|cocktail|mocktail|smoothie|shot|shots|juice|tea|coffee)\b/i.test(
      message,
    );
  const wantsDessert =
    /\b(dessert|desserts|sweet|sweets|pudding|cake|cakes|cookie|cookies|brownie|brownies|ice cream)\b/i.test(
      message,
    );

  let rows: NeonRecipeRow[] = [];
  try {
    if (meal) {
      rows = (await sql`
        select ${sql.unsafe(SELECT_COLUMNS)}
        from public.recipes
        where (meal_type ilike ${meal} or category ilike ${meal})
          and (${meal === "dessert"} or (
            category not ilike 'dessert' and category not ilike 'drinks'
            and name not ilike '%dessert%' and name not ilike '%cup of tea%'
            and name not ilike '%smoothie%' and name not ilike '%cocktail%'
          ))
        order by rating desc nulls last, name
        limit 80
      `) as NeonRecipeRow[];
    }
    if (rows.length === 0 && dietPatterns.length > 0) {
      rows = (await sql`
        select ${sql.unsafe(SELECT_COLUMNS)}
        from public.recipes
        where replace(lower(diet_tags::text), '-', ' ') like any(${dietPatterns})
          and (${wantsDrinks} or (
            category not ilike 'drinks' and name not ilike '%cocktail%'
            and name not ilike '%mocktail%' and name not ilike '%smoothie%'
          ))
          and (${wantsDessert} or (
            category not ilike 'dessert' and name not ilike '%dessert%'
            and name not ilike '%pudding%' and name not ilike '%cake%'
          ))
        order by rating desc nulls last, cooking_time_minutes asc nulls last, name
        limit 200
      `) as NeonRecipeRow[];
    }
    if (rows.length === 0 && terms.length > 0) {
      // PostgreSQL full-text search over name, description and ingredients.
      // Lexical ILIKE remains as a fallback for misspellings and short tokens.
      const searchText = terms.join(" ");
      rows = (
        limit
          ? await sql`
            select ${sql.unsafe(SELECT_COLUMNS)}
            from public.recipes
            where to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ingredients::text, ''))
              @@ websearch_to_tsquery('english', ${searchText})
              and cooking_time_minutes is not null and cooking_time_minutes > 0
              and cooking_time_minutes <= ${limit}
              and (${wantsDrinks} or (
                category not ilike 'drinks' and name not ilike '%cocktail%'
                and name not ilike '%mocktail%' and name not ilike '%smoothie%'
              ))
              and (${wantsDessert} or (
                category not ilike 'dessert' and name not ilike '%dessert%'
                and name not ilike '%pudding%' and name not ilike '%cake%'
              ))
            order by ts_rank_cd(
              to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ingredients::text, '')),
              websearch_to_tsquery('english', ${searchText})
            ) desc, rating desc nulls last, cooking_time_minutes asc, name
            limit 200
          `
          : await sql`
            select ${sql.unsafe(SELECT_COLUMNS)}
            from public.recipes
            where to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ingredients::text, ''))
              @@ websearch_to_tsquery('english', ${searchText})
              and (${wantsDrinks} or (
                category not ilike 'drinks' and name not ilike '%cocktail%'
                and name not ilike '%mocktail%' and name not ilike '%smoothie%'
              ))
              and (${wantsDessert} or (
                category not ilike 'dessert' and name not ilike '%dessert%'
                and name not ilike '%pudding%' and name not ilike '%cake%'
              ))
            order by ts_rank_cd(
              to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ingredients::text, '')),
              websearch_to_tsquery('english', ${searchText})
            ) desc, rating desc nulls last, name
            limit 200
          `
      ) as NeonRecipeRow[];
    }
    if (rows.length < 20 && patterns.length > 0) {
      const lexicalRows = (
        limit
          ? await sql`
            select ${sql.unsafe(SELECT_COLUMNS)}
            from public.recipes
            where (name ilike any(${patterns}) or ingredients::text ilike any(${patterns}))
              and cooking_time_minutes is not null and cooking_time_minutes > 0
              and cooking_time_minutes <= ${limit}
              and (${wantsDrinks} or (
                category not ilike 'drinks' and name not ilike '%cocktail%'
                and name not ilike '%mocktail%' and name not ilike '%smoothie%'
              ))
              and (${wantsDessert} or (
                category not ilike 'dessert' and name not ilike '%dessert%'
                and name not ilike '%pudding%' and name not ilike '%cake%'
              ))
            order by rating desc nulls last, cooking_time_minutes asc, name
            limit 200
          `
          : await sql`
            select ${sql.unsafe(SELECT_COLUMNS)}
            from public.recipes
            where (name ilike any(${patterns}) or ingredients::text ilike any(${patterns}))
              and (${wantsDrinks} or (
                category not ilike 'drinks' and name not ilike '%cocktail%'
                and name not ilike '%mocktail%' and name not ilike '%smoothie%'
              ))
              and (${wantsDessert} or (
                category not ilike 'dessert' and name not ilike '%dessert%'
                and name not ilike '%pudding%' and name not ilike '%cake%'
              ))
            order by rating desc nulls last, name
            limit 200
          `
      ) as NeonRecipeRow[];
      const seen = new Set(rows.map((row) => row.slug));
      rows = [...rows, ...lexicalRows.filter((row) => !seen.has(row.slug))].slice(0, 200);
    }
    if (rows.length === 0 && limit !== null) {
      rows = (await sql`
        select ${sql.unsafe(SELECT_COLUMNS)}
        from public.recipes
        where cooking_time_minutes is not null and cooking_time_minutes > 0
          and cooking_time_minutes <= ${limit}
          and (${wantsDrinks} or (
            category not ilike 'drinks' and name not ilike '%cocktail%'
            and name not ilike '%mocktail%' and name not ilike '%smoothie%'
          ))
          and (${wantsDessert} or (
            category not ilike 'dessert' and name not ilike '%dessert%'
            and name not ilike '%pudding%' and name not ilike '%cake%'
          ))
        order by rating desc nulls last, cooking_time_minutes asc, name
        limit 120
      `) as NeonRecipeRow[];
    }
  } catch (error) {
    console.warn("[MMI Neon] retrieval failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return null;
  }

  if (rows.length > 0) {
    const genericOnly = terms.length === 0 && !wantsDrinks && !wantsDessert;
    const candidates = rows
      .map(mapRow)
      .filter(
        (recipe) =>
          !genericOnly ||
          !NON_MEAL_CATEGORY_PATTERN.test(`${recipe.name} ${recipe.meal_category ?? ""}`),
      );
    const ranked = answerMmiRetrieval(message, context, candidates);
    if (ranked) return ranked;
  }

  return null;
}
