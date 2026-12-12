// Imports additional openly licensed recipes so the catalogue reaches 5,000
// image-backed recipes. New rows use Picjumbo food photography, with
// attribution stored on every row.

import { neon } from "@neondatabase/serverless";
import {
  assignPicjumboImages,
  attributionFor,
  loadPicjumboImages,
  type MatchableRecipe,
} from "./picjumbo-match";

const USER_AGENT = "MealMateRecipeImport/1.0 (https://mealsmates.site/support)";

type ImportedRecipe = MatchableRecipe & {
  id: string;
  description: string;
  country: string | null;
  diet_tags: string[];
  meal_type: string;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  cooking_time_minutes: number | null;
  difficulty: string;
  servings: number | null;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  steps: string[];
  fun_fact: string | null;
  tips: string[];
  created_by: string;
  rating: number | null;
  is_premium: boolean;
  image_url: string | null;
  image_source: string | null;
  image_attribution: Record<string, string> | null;
};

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

function appCategory(raw: string | null | undefined): string {
  const value = (raw ?? "").toLowerCase();
  if (/dessert|cake|cookie|sweet|pudding|pie|tart|ice cream|candy/.test(value)) return "Dessert";
  if (/breakfast|brunch|bread|pancake|porridge|egg/.test(value)) return "Breakfast";
  if (/drink|beverage|cocktail|smoothie|juice|tea|coffee/.test(value)) return "Drinks";
  if (/snack|starter|side|appetizer|appetiser|salad|soup|sauce/.test(value)) return "Snack";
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

function parseTableIngredients(block: string): { name: string; quantity: string }[] {
  const table = block.match(/\{\|[\s\S]*?\|\}/)?.[0];
  if (!table) return [];
  return table
    .split(/\n\|-/)
    .slice(1)
    .map((row) => {
      const cells = row
        .split(/\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|/.test(line) && !/^\|[-+}]/.test(line))
        .flatMap((line) => line.replace(/^\|/, "").split("||"))
        .map((cell) => stripWiki(cell))
        .filter(Boolean);
      return { quantity: cells.slice(1).join(" ").trim(), name: cells[0] ?? "" };
    })
    .filter(
      (item) =>
        item.name.length > 1 &&
        !/^(total|ingredient|count|volume|weight|baker'?s? %)$/i.test(item.name) &&
        !/^[\d.,/½¼¾%\s-]+$/.test(item.name),
    )
    .slice(0, 40);
}

function parseWikibooks(page: Record<string, unknown>): ImportedRecipe | null {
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

  const ingredientsBlock = raw.match(/==\s*ingredients?\s*==([\s\S]*?)(?=\n==(?!=)|$)/i)?.[1] ?? "";
  const procedureBlock =
    raw.match(
      /==\s*(?:procedure|directions|method|instructions|preparation)\s*==([\s\S]*?)(?=\n==(?!=)|$)/i,
    )?.[1] ?? "";

  const bulletIngredients = ingredientsBlock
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

  const tableIngredients = parseTableIngredients(ingredientsBlock);

  const ingredients =
    tableIngredients.length > bulletIngredients.length ? tableIngredients : bulletIngredients;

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
  const pageUrl = `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  const category = appCategory(categoryRaw);

  return {
    id: `wikibooks-${pageId}`,
    slug: `wikibooks-${slugify(name)}-${pageId}`,
    name,
    description,
    cuisine,
    category,
    country: cuisine,
    diet_tags: [],
    meal_type: category,
    prep_time_minutes: time,
    cook_time_minutes: time,
    cooking_time_minutes: time,
    difficulty: "Medium",
    servings,
    calories: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    ingredients,
    steps,
    fun_fact: null,
    tips: [],
    created_by: "Wikibooks Cookbook",
    rating: null,
    is_premium: false,
    image_url: null,
    image_source: null,
    image_attribution: null,
  };
}

function parseCocktail(drink: Record<string, unknown>): ImportedRecipe | null {
  const id = String(drink["idDrink"] ?? "").trim();
  const name = String(drink["strDrink"] ?? "").trim();
  if (!id || !name) return null;
  const ingredients: { name: string; quantity: string }[] = [];
  for (let index = 1; index <= 15; index += 1) {
    const ingredient = String(drink[`strIngredient${index}`] ?? "").trim();
    const measure = String(drink[`strMeasure${index}`] ?? "").trim();
    if (ingredient) ingredients.push({ name: ingredient, quantity: measure });
  }
  const steps = instructionSteps(String(drink["strInstructions"] ?? ""));
  if (ingredients.length === 0 || steps.length === 0) return null;
  const category = "Drinks";
  const alcoholic = String(drink["strAlcoholic"] ?? "").trim();
  const glass = String(drink["strGlass"] ?? "").trim();
  const description =
    steps[0]?.slice(0, 180) ||
    `A ${alcoholic.toLowerCase() || "classic"} cocktail served in a ${glass || "glass"}.`;
  return {
    id: `cocktaildb-${id}`,
    slug: `cocktaildb-${slugify(name)}-${id}`,
    name,
    description,
    cuisine: String(drink["strCategory"] ?? "").trim() || null,
    category,
    country: null,
    diet_tags: [],
    meal_type: category,
    prep_time_minutes: 5,
    cook_time_minutes: 0,
    cooking_time_minutes: 5,
    difficulty: "Easy",
    servings: 1,
    calories: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    ingredients,
    steps,
    fun_fact: null,
    tips: [],
    created_by: "TheCocktailDB",
    rating: null,
    is_premium: false,
    image_url: null,
    image_source: null,
    image_attribution: null,
  };
}

async function fetchJson<T>(url: string, attempts = 5): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(45_000),
      });
      if (response.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 4_000 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1_500 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function wikibooksSearchTitles(): Promise<{ title: string; pageid: number }[]> {
  const out: { title: string; pageid: number }[] = [];
  let offset: number | undefined;
  do {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: 'deepcat:"Recipes"',
      srnamespace: "102",
      srlimit: "500",
      format: "json",
      formatversion: "2",
    });
    if (offset) params.set("sroffset", String(offset));
    const data = await fetchJson<{
      continue?: { sroffset?: number };
      query?: { search?: { title: string; pageid: number }[] };
    }>(`https://en.wikibooks.org/w/api.php?${params.toString()}`);
    for (const hit of data.query?.search ?? []) out.push({ title: hit.title, pageid: hit.pageid });
    offset = data.continue?.sroffset;
    console.log(`[Wikibooks] search titles ${out.length}`);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  } while (offset);
  return out;
}

async function fetchWikibooksRecipes(existingIds: Set<string>, limit: number) {
  const titles = (await wikibooksSearchTitles()).filter(
    (item) => !existingIds.has(`wikibooks-${item.pageid}`),
  );
  console.log(`[Wikibooks] new candidate pages: ${titles.length}`);
  const results: ImportedRecipe[] = [];
  for (let index = 0; index < titles.length && results.length < limit; index += 50) {
    const batch = titles.slice(index, index + 50);
    const params = new URLSearchParams({
      action: "query",
      titles: batch.map((item) => item.title).join("|"),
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
        if (process.env.DEBUG_WIKI) {
          const revision = (page["revisions"] as Array<Record<string, any>> | undefined)?.[0];
          const raw = String(revision?.slots?.main?.content ?? "");
          console.log(
            "[Wikibooks][debug]",
            String(page["title"]),
            "raw=" + raw.length,
            "ing=" + /==\s*ingredients?\s*==/i.test(raw),
            "proc=" +
              /==\s*(?:procedure|directions|method|instructions|preparation)\s*==/i.test(raw),
            "parsed=" + Boolean(recipe),
          );
        }
        if (recipe) results.push(recipe);
      }
      console.log(`[Wikibooks] batch ${Math.floor(index / 50) + 1}: ${results.length} parsed`);
    } catch (error) {
      console.warn(
        `[Wikibooks] batch ${Math.floor(index / 50) + 1} failed`,
        error instanceof Error ? error.message : error,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 1_200));
  }
  return results.slice(0, limit);
}

async function fetchCocktails(existingIds: Set<string>, limit: number) {
  const results: ImportedRecipe[] = [];
  const letters = "abcdefghijklmnopqrstuvwxyz".split("");
  for (const letter of letters) {
    if (results.length >= limit) break;
    try {
      const data = await fetchJson<{ drinks: Record<string, unknown>[] | null }>(
        `https://www.thecocktaildb.com/api/json/v1/1/search.php?f=${letter}`,
      );
      for (const drink of data.drinks ?? []) {
        const recipe = parseCocktail(drink);
        if (!recipe || existingIds.has(recipe.id)) continue;
        results.push(recipe);
        if (results.length >= limit) break;
      }
      console.log(`[TheCocktailDB] ${letter}: ${results.length}`);
    } catch (error) {
      console.warn(
        `[TheCocktailDB] ${letter} failed`,
        error instanceof Error ? error.message : error,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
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
  "calories",
  "protein_g",
  "carbs_g",
  "fat_g",
  "ingredients",
  "steps",
  "fun_fact",
  "tips",
  "created_by",
  "rating",
  "is_premium",
  "image_url",
  "image_source",
  "image_attribution",
] as const;

function rowValues(recipe: ImportedRecipe): unknown[] {
  return [
    recipe.id,
    recipe.slug,
    recipe.name,
    recipe.description,
    recipe.cuisine,
    recipe.category,
    recipe.country,
    JSON.stringify(recipe.diet_tags),
    recipe.meal_type,
    recipe.prep_time_minutes,
    recipe.cook_time_minutes,
    recipe.cooking_time_minutes,
    recipe.difficulty,
    recipe.servings,
    recipe.calories,
    recipe.protein_g,
    recipe.carbs_g,
    recipe.fat_g,
    JSON.stringify(recipe.ingredients),
    JSON.stringify(recipe.steps),
    recipe.fun_fact,
    JSON.stringify(recipe.tips),
    recipe.created_by,
    recipe.rating,
    recipe.is_premium,
    recipe.image_url,
    recipe.image_source,
    recipe.image_attribution ? JSON.stringify(recipe.image_attribution) : null,
  ];
}

async function insertRecipes(sql: ReturnType<typeof neon>, recipes: ImportedRecipe[]) {
  const batchSize = 50;
  let inserted = 0;
  for (let index = 0; index < recipes.length; index += batchSize) {
    const batch = recipes.slice(index, index + batchSize);
    const params: unknown[] = [];
    const rows = batch.map((recipe, rowIndex) => {
      const values = rowValues(recipe);
      const placeholders = COLUMNS.map((_, columnIndex) => {
        params.push(values[columnIndex]);
        return `$${rowIndex * COLUMNS.length + columnIndex + 1}`;
      });
      return `(${placeholders.join(",")})`;
    });
    await sql.query(
      `insert into public.recipes (${COLUMNS.join(",")})
       values ${rows.join(",")}
       on conflict (slug) do nothing`,
      params,
    );
    inserted += batch.length;
    console.log(`[DB] inserted batch ${inserted}/${recipes.length}`);
  }
}

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const target = Math.max(1, Number(process.argv[2] ?? 1023));
  const [{ total, with_image }] = (await sql`
    select count(*)::int total, count(image_url)::int with_image from public.recipes
  `) as { total: number; with_image: number }[];
  const needed = Math.max(0, 5000 - total);
  const imageGap = Math.max(0, 5000 - with_image);
  const want = Math.min(target, Math.max(needed, imageGap));
  console.log(`[Import] total=${total} with_image=${with_image}; adding ${want} recipes`);
  if (want === 0) return;

  const existing = (await sql`select id from public.recipes`) as { id: string }[];
  const existingIds = new Set(existing.map((row) => row.id));

  let recipes = await fetchWikibooksRecipes(existingIds, want);
  console.log(`[Import] Wikibooks usable: ${recipes.length}`);
  if (recipes.length < want) {
    const cocktails = await fetchCocktails(existingIds, want - recipes.length);
    console.log(`[Import] CocktailDB usable: ${cocktails.length}`);
    recipes = recipes.concat(cocktails);
  }

  const unique = new Map<string, ImportedRecipe>();
  for (const recipe of recipes) if (!unique.has(recipe.slug)) unique.set(recipe.slug, recipe);
  const finalRecipes = [...unique.values()].slice(0, want);
  console.log(`[Import] unique recipes to insert: ${finalRecipes.length}`);

  const images = await loadPicjumboImages();
  const assignments = assignPicjumboImages(finalRecipes, images);
  for (const recipe of finalRecipes) {
    const image = assignments.get(recipe.slug);
    if (!image) continue;
    recipe.image_url = image.image_url;
    recipe.image_source = "Picjumbo";
    recipe.image_attribution = attributionFor(image);
  }
  console.log(`[Import] images assigned: ${assignments.size}/${finalRecipes.length}`);

  await insertRecipes(sql, finalRecipes);
  const [after] = (await sql`
    select count(*)::int total, count(image_url)::int with_image from public.recipes
  `) as { total: number; with_image: number }[];
  console.log(`[Import] complete: total=${after.total} with_image=${after.with_image}`);
}

main().catch((error) => {
  console.error("[Import] failed", error);
  process.exitCode = 1;
});
