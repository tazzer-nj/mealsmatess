// One-time, idempotent import of openly licensed public recipes.
// Sources: TheMealDB (free API) and Wikibooks Cookbook (CC BY-SA 4.0).
// Images stay on the source CDN; attribution is stored with each row.

import { neon } from "@neondatabase/serverless";

type PublicRecipe = {
  id: string;
  slug: string;
  name: string;
  description: string;
  cuisine: string | null;
  category: string;
  country: string | null;
  difficulty: string;
  cooking_time_minutes: number | null;
  servings: number | null;
  ingredients: { name: string; quantity: string }[];
  steps: string[];
  created_by: string;
  image_url: string | null;
  image_source: string | null;
  image_attribution: Record<string, string> | null;
};

const USER_AGENT = "MealMateRecipeImport/1.0 (https://mealmate.app; support@mealmate.app)";

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

async function fetchJson<T>(url: string, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError;
}

function appCategory(raw: string | null | undefined): string {
  const value = (raw ?? "").toLowerCase();
  if (/dessert|cake|cookie|sweet|pudding|pie|tart|ice cream/.test(value)) return "Dessert";
  if (/breakfast|brunch|bread|pancake|porridge|egg/.test(value)) return "Breakfast";
  if (/drink|beverage|cocktail|smoothie|juice|tea|coffee/.test(value)) return "Drinks";
  if (/snack|starter|side|appetizer|appetiser|salad|soup/.test(value)) return "Snack";
  if (/lunch|sandwich|wrap/.test(value)) return "Lunch";
  return "Dinner";
}

function instructionSteps(text: string): string[] {
  const cleaned = text
    .replace(/\r/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
  const normalizeStep = (line: string) =>
    line.replace(/^\s*(?:step\s*\d+\s*[:.)-]?|\d+[.)]|[-*#])\s*/i, "").trim();
  const byLine = cleaned
    .split(/\n+/)
    .map(normalizeStep)
    .filter((line) => line.length > 3);
  if (byLine.length > 1) return byLine.slice(0, 40);
  return cleaned
    .split(/(?:^|\s)step\s*\d+\s*[:.)-]?\s*/i)
    .map(normalizeStep)
    .filter((line) => line.length > 3)
    .slice(0, 40);
}

function parseMealDb(meal: Record<string, unknown>): PublicRecipe | null {
  const id = String(meal["idMeal"] ?? "").trim();
  const name = String(meal["strMeal"] ?? "").trim();
  if (!id || !name) return null;
  const ingredients: { name: string; quantity: string }[] = [];
  for (let index = 1; index <= 20; index += 1) {
    const ingredient = String(meal[`strIngredient${index}`] ?? "").trim();
    const measure = String(meal[`strMeasure${index}`] ?? "").trim();
    if (ingredient) ingredients.push({ name: ingredient, quantity: measure });
  }
  const steps = instructionSteps(String(meal["strInstructions"] ?? ""));
  if (ingredients.length === 0 || steps.length === 0) return null;
  const area = String(meal["strArea"] ?? "").trim() || null;
  const category = appCategory(String(meal["strCategory"] ?? ""));
  const image = String(meal["strMealThumb"] ?? "").trim() || null;
  const description =
    steps[0]?.slice(0, 180) ||
    `A ${area ?? "global"} ${String(meal["strCategory"] ?? "dish").toLowerCase()} recipe.`;
  return {
    id: `themealdb-${id}`,
    slug: `themealdb-${slugify(name)}-${id}`,
    name,
    description,
    cuisine: area,
    category,
    country: area,
    difficulty: "Medium",
    cooking_time_minutes: 35,
    servings: 4,
    ingredients,
    steps,
    created_by: "TheMealDB",
    image_url: image,
    image_source: image ? "TheMealDB" : null,
    image_attribution: image
      ? {
          source: "TheMealDB",
          page_url: `https://www.themealdb.com/meal/${id}`,
          image_url: image,
          license: "TheMealDB free API terms",
        }
      : null,
  };
}

function stripWiki(value: string): string {
  return value
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/\{\{convert\|([^|}]+)\|([^|}]+)[^}]*\}\}/gi, "$1 $2")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return stripWiki(match[1]);
  }
  return null;
}

function parseMinutes(raw: string | null): number | null {
  if (!raw) return null;
  const hours = raw.match(/([\d.½¼¾]+)\s*(?:hours?|hrs?)/i);
  const minutes = raw.match(/([\d.]+)\s*(?:minutes?|mins?)/i);
  const total =
    (hours ? Number(hours[1].replace("½", ".5").replace("¼", ".25").replace("¾", ".75")) * 60 : 0) +
    (minutes ? Number(minutes[1]) : 0);
  return total > 0 ? Math.round(total) : null;
}

function parseWikibooks(page: Record<string, unknown>): PublicRecipe | null {
  const pageId = String(page["pageid"] ?? "").trim();
  const title = String(page["title"] ?? "").trim();
  if (
    !pageId ||
    !title ||
    /^Cookbook:(?:Table of Contents|Recipes|Ingredients|Equipment)/i.test(title)
  ) {
    return null;
  }
  const revision = (page["revisions"] as Array<Record<string, any>> | undefined)?.[0];
  const raw = String(revision?.slots?.main?.content ?? revision?.["*"] ?? "");
  if (!raw || /^#redirect/i.test(raw.trim())) return null;
  if (!/==\s*ingredients?\s*==/i.test(raw)) return null;

  const ingredientsBlock = raw.match(/==\s*ingredients?\s*==([\s\S]*?)(?=\n==|$)/i)?.[1] ?? "";
  const procedureBlock =
    raw.match(
      /==\s*(?:procedure|directions|method|instructions|preparation)\s*==([\s\S]*?)(?=\n==|$)/i,
    )?.[1] ?? "";

  const ingredients = ingredientsBlock
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => /^[*#]/.test(line))
    .map((line) => stripWiki(line.replace(/^[*#:]+\s*/, "")))
    .filter((line) => line.length > 1)
    .slice(0, 40)
    .map((line) => {
      const match = line.match(
        /^([\d.,/½¼¾\s-]+(?:cups?|tbsp|tsp|g|kg|ml|l|oz|lb|pounds?|cloves?|cans?|slices?|pieces?)?)\s+(.*)$/i,
      );
      return match
        ? { quantity: match[1].trim(), name: match[2].trim() }
        : { quantity: "", name: line };
    })
    .filter((item) => item.name.length > 1);

  const steps = procedureBlock
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => /^[#*]/.test(line))
    .map((line) => stripWiki(line.replace(/^[#*:]+\s*/, "")))
    .filter((line) => line.length > 3)
    .slice(0, 40);

  if (ingredients.length < 2 || steps.length < 1) return null;

  const name = title.replace(/^Cookbook:/i, "").trim();
  const summary = raw.match(/\{\{\s*recipesummary([\s\S]*?)\}\}/i)?.[1] ?? "";
  const categoryRaw =
    summary.match(/\|\s*category\s*=\s*([^\n|]+)/i)?.[1] ??
    raw.match(/\[\[Category:([^|\]]+)/)?.[1] ??
    "";
  const cuisine = firstMatch(raw, [
    /\[\[Cookbook:Cuisine of ([^|\]]+)/i,
    /\|\s*cuisine\s*=\s*([^\n|}]+)/i,
  ]);
  const descriptionRaw = raw
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .split(/\n==/)[0]
    .split(/\n/)
    .map((line) => stripWiki(line))
    .filter((line) => line.length > 40 && !line.startsWith("|"))
    .join(" ");
  const description =
    descriptionRaw.slice(0, 240) ||
    `A ${cuisine ?? "traditional"} recipe from the Wikibooks Cookbook.`;
  const time = parseMinutes(firstMatch(summary, [/\|\s*time\s*=\s*([^\n|}]+)/i]));
  const servingsRaw = firstMatch(summary, [/\|\s*servings\s*=\s*([^\n|}]+)/i]);
  const servings = servingsRaw ? Number(servingsRaw.match(/\d+/)?.[0] ?? 0) || null : null;
  const image = String((page["thumbnail"] as { source?: string } | undefined)?.source ?? "")
    .replace(/\?utm_[^#]*$/, "")
    .trim();
  const pageUrl = `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

  return {
    id: `wikibooks-${pageId}`,
    slug: `wikibooks-${slugify(name)}-${pageId}`,
    name,
    description,
    cuisine,
    category: appCategory(categoryRaw),
    country: cuisine,
    difficulty: "Medium",
    cooking_time_minutes: time,
    servings,
    ingredients,
    steps,
    created_by: "Wikibooks Cookbook",
    image_url: image || null,
    image_source: image ? "Wikibooks Cookbook" : null,
    image_attribution: image
      ? {
          source: "Wikibooks Cookbook",
          page_url: pageUrl,
          image_url: image,
          license: "CC BY-SA 4.0",
        }
      : null,
  };
}

async function fetchMealDb(): Promise<PublicRecipe[]> {
  const letters = "abcdefghijklmnopqrstuvwxyz".split("");
  const results: PublicRecipe[] = [];
  for (const letter of letters) {
    try {
      const data = await fetchJson<{ meals: Record<string, unknown>[] | null }>(
        `https://www.themealdb.com/api/json/v1/1/search.php?f=${letter}`,
      );
      for (const meal of data.meals ?? []) {
        const recipe = parseMealDb(meal);
        if (recipe) results.push(recipe);
      }
      console.log(`[TheMealDB] ${letter}: ${results.length} total`);
    } catch (error) {
      console.warn(`[TheMealDB] ${letter} failed`, error instanceof Error ? error.message : error);
    }
  }
  return results;
}

async function wikibooksTitles(): Promise<string[]> {
  const titles: string[] = [];
  let continuation: string | undefined;
  do {
    const params = new URLSearchParams({
      action: "query",
      list: "categorymembers",
      cmtitle: "Category:Recipes",
      cmnamespace: "102",
      cmlimit: "500",
      format: "json",
      formatversion: "2",
    });
    if (continuation) params.set("cmcontinue", continuation);
    const data = await fetchJson<{
      continue?: { cmcontinue?: string };
      query?: { categorymembers?: { title: string }[] };
    }>(`https://en.wikibooks.org/w/api.php?${params.toString()}`);
    for (const member of data.query?.categorymembers ?? []) titles.push(member.title);
    continuation = data.continue?.cmcontinue;
  } while (continuation);
  return titles;
}

async function fetchWikibooks(limit?: number): Promise<PublicRecipe[]> {
  const titles = (await wikibooksTitles()).slice(0, limit ?? undefined);
  console.log(`[Wikibooks] ${titles.length} pages`);
  const results: PublicRecipe[] = [];
  const batches: string[][] = [];
  for (let index = 0; index < titles.length; index += 50) {
    batches.push(titles.slice(index, index + 50));
  }
  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    const params = new URLSearchParams({
      action: "query",
      titles: batch.join("|"),
      prop: "revisions|pageimages|categories",
      rvprop: "content",
      rvslots: "main",
      piprop: "thumbnail",
      pithumbsize: "960",
      cllimit: "max",
      format: "json",
      formatversion: "2",
    });
    try {
      const data = await fetchJson<{ query?: { pages?: Record<string, unknown>[] } }>(
        `https://en.wikibooks.org/w/api.php?${params.toString()}`,
      );
      for (const page of data.query?.pages ?? []) {
        const recipe = parseWikibooks(page);
        if (recipe) results.push(recipe);
      }
      console.log(`[Wikibooks] batch ${index + 1}/${batches.length}: ${results.length} recipes`);
    } catch (error) {
      console.warn(
        `[Wikibooks] batch ${index + 1} failed`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return results;
}

const COLUMNS = [
  "id",
  "slug",
  "name",
  "description",
  "cuisine",
  "category",
  "country",
  "diet_tags",
  "meal_type",
  "prep_time_minutes",
  "cook_time_minutes",
  "cooking_time_minutes",
  "difficulty",
  "servings",
  "ingredients",
  "steps",
  "tips",
  "created_by",
  "rating",
  "is_premium",
  "image_url",
  "image_source",
  "image_attribution",
] as const;

function rowValues(recipe: PublicRecipe): unknown[] {
  return [
    recipe.id,
    recipe.slug,
    recipe.name,
    recipe.description,
    recipe.cuisine,
    recipe.category,
    recipe.country,
    JSON.stringify([]),
    recipe.category,
    recipe.cooking_time_minutes,
    recipe.cooking_time_minutes,
    recipe.cooking_time_minutes,
    recipe.difficulty,
    recipe.servings,
    JSON.stringify(recipe.ingredients),
    JSON.stringify(recipe.steps),
    JSON.stringify([]),
    recipe.created_by,
    null,
    false,
    recipe.image_url,
    recipe.image_source,
    recipe.image_attribution ? JSON.stringify(recipe.image_attribution) : null,
  ];
}

async function insertRecipes(recipes: PublicRecipe[]) {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const batchSize = 50;
  let inserted = 0;
  for (let index = 0; index < recipes.length; index += batchSize) {
    const batch = recipes.slice(index, index + batchSize);
    const params: unknown[] = [];
    const rows = batch.map((recipe, rowIndex) => {
      const placeholders = COLUMNS.map((_, columnIndex) => {
        params.push(rowValues(recipe)[columnIndex]);
        return `$${rowIndex * COLUMNS.length + columnIndex + 1}`;
      });
      return `(${placeholders.join(",")})`;
    });
    const updates = COLUMNS.filter((column) => column !== "id" && column !== "slug")
      .map((column) => `${column} = excluded.${column}`)
      .join(", ");
    const query = `
      insert into public.recipes (${COLUMNS.join(",")})
      values ${rows.join(",")}
      on conflict (slug) do update set ${updates}
    `;
    await sql.query(query, params);
    inserted += batch.length;
    console.log(`[DB] upserted ${inserted}/${recipes.length}`);
  }
}

async function main() {
  const source = process.argv[2] ?? "all";
  const limit = process.argv[3] ? Number(process.argv[3]) : undefined;
  const recipes: PublicRecipe[] = [];
  if (source === "themealdb" || source === "all") recipes.push(...(await fetchMealDb()));
  if (source === "wikibooks" || source === "all") recipes.push(...(await fetchWikibooks(limit)));
  const unique = new Map<string, PublicRecipe>();
  for (const recipe of recipes) unique.set(recipe.slug, recipe);
  console.log(`[Import] ${unique.size} unique recipes`);
  await insertRecipes([...unique.values()]);
  console.log("[Import] complete");
}

main().catch((error) => {
  console.error("[Import] failed", error);
  process.exitCode = 1;
});
