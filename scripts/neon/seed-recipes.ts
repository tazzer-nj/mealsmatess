#!/usr/bin/env tsx
import { existsSync } from "node:fs";
import { join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { CURATED_SEEDS } from "../../src/lib/curated-recipe-seeds";
import mmiRecipes from "../../src/lib/mmi/retrieval-recipes.json";
import mmiImageAttribution from "../../src/lib/mmi/recipe-image-attribution.json";

type Ingredient = { name: string; quantity: string };

type SeedRecipe = {
  id: string;
  slug: string;
  name: string;
  description: string;
  cuisine: string | null;
  category: string;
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
  ingredients: Ingredient[];
  steps: string[];
  fun_fact: string | null;
  tips: string[];
  created_by: string | null;
  rating: number | null;
  is_premium: boolean;
  image_url: string | null;
  image_source: string | null;
  image_attribution: Record<string, string | null> | null;
};

const connectionString = (
  process.env["DATABASE_URL"] ||
  process.env["NEON_DATABASE_URL"] ||
  process.env["POSTGRES_URL"] ||
  ""
).trim();

if (!connectionString) {
  console.error("Set DATABASE_URL (or NEON_DATABASE_URL) before seeding Neon.");
  process.exit(1);
}

const sql = neon(connectionString);

function publicImage(slug: string): string | null {
  const relative = `recipe-images/${slug}.webp`;
  return existsSync(join(process.cwd(), "public", relative)) ? `/${relative}` : null;
}

const MMI_IMAGES: Record<string, string> = {
  "Nigerian Chicken Jollof Rice": "west-african-jollof-rice",
  "Apricot Malva Pudding": "malva-pudding",
  "South African Beef Bobotie": "cape-malay-bobotie",
  "South African Bunny Chow Bread Bowl": "chicken-bunny-chow",
  "South African Kota Bread Sandwich": "kota-south-african-spatlo-7rwhl",
  "South African Beef Potjiekos": "beef-potjiekos",
  "South African Maize Meal Pap with Chakalaka": "chakalaka-with-pap",
};

const MMI_CATEGORY: Record<string, string> = {
  breakfast: "Breakfast",
  dessert: "Dessert",
  baking: "Snacks",
  salad: "Lunch",
  side: "Lunch",
  soup: "Dinner",
  main: "Dinner",
};

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function splitIngredient(raw: string): Ingredient {
  const match = raw.match(
    /^((?:\d+(?:[.,/]\d+)?|[¼½¾⅓⅔⅛])(?:\s*(?:cups?|tbsp|tsp|g|kg|ml|l|oz|lb|cloves?|cans?|slices?|pieces?|whole|large|medium|small))?)\s+(.+)$/i,
  );
  return match
    ? { quantity: match[1]!.trim(), name: match[2]!.trim() }
    : { name: raw, quantity: "" };
}

function titleCase(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
}

const curated: SeedRecipe[] = CURATED_SEEDS.map((recipe) => ({
  id: recipe.id,
  slug: recipe.slug,
  name: recipe.name,
  description: recipe.description,
  cuisine: recipe.cuisine,
  category: recipe.category,
  country: recipe.country,
  diet_tags: recipe.diet_tags,
  meal_type: recipe.meal_type,
  prep_time_minutes: null,
  cook_time_minutes: recipe.cooking_time_minutes,
  cooking_time_minutes: recipe.cooking_time_minutes,
  difficulty: recipe.difficulty,
  servings: recipe.servings,
  calories: recipe.calories,
  protein_g: recipe.protein_g,
  carbs_g: recipe.carbs_g,
  fat_g: recipe.fat_g,
  ingredients: recipe.ingredients,
  steps: recipe.steps,
  fun_fact: recipe.fun_fact,
  tips: [],
  created_by: null,
  rating: null,
  is_premium: false,
  image_url: publicImage(recipe.slug),
  image_source: "Curated",
  image_attribution: null,
}));

const mmi: SeedRecipe[] = mmiRecipes.map((recipe) => {
  const category = MMI_CATEGORY[recipe.meal_category] ?? "Dinner";
  const mmiSlug = `mmi-${slugify(recipe.name)}`;
  const imageSlug = MMI_IMAGES[recipe.name] ?? mmiSlug;
  const imageUrl = publicImage(imageSlug);
  const imageAttribution =
    (mmiImageAttribution as Record<string, Record<string, string | null>>)[mmiSlug] ?? null;
  const cookTime = recipe.cook_time_minutes;
  const prepTime = recipe.prep_time_minutes;
  return {
    id: recipe.id,
    slug: mmiSlug,
    name: recipe.name,
    description: recipe.description,
    cuisine: recipe.cuisine,
    category,
    country: null,
    diet_tags: recipe.dietary_tags,
    meal_type: category,
    prep_time_minutes: prepTime,
    cook_time_minutes: cookTime,
    cooking_time_minutes:
      prepTime !== null || cookTime !== null ? (prepTime ?? 0) + (cookTime ?? 0) : null,
    difficulty: titleCase(recipe.difficulty),
    servings: recipe.servings,
    calories: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    ingredients: recipe.ingredients.map(splitIngredient),
    steps: recipe.instructions,
    fun_fact: null,
    tips: [],
    created_by: "MMI",
    rating: null,
    is_premium: false,
    image_url: imageUrl,
    image_source: imageUrl ? (imageAttribution?.source ?? "MMI Curated") : null,
    image_attribution: imageAttribution,
  };
});

async function upsert(recipe: SeedRecipe): Promise<void> {
  await sql`
    insert into public.recipes (
      id, slug, name, description, cuisine, category, country, diet_tags, meal_type,
      prep_time_minutes, cook_time_minutes, cooking_time_minutes, difficulty, servings,
      calories, protein_g, carbs_g, fat_g, ingredients, steps, fun_fact, tips,
      created_by, rating, is_premium, image_url, image_source, image_attribution
    ) values (
      ${recipe.id}, ${recipe.slug}, ${recipe.name}, ${recipe.description}, ${recipe.cuisine},
      ${recipe.category}, ${recipe.country}, ${JSON.stringify(recipe.diet_tags)}::jsonb,
      ${recipe.meal_type}, ${recipe.prep_time_minutes}, ${recipe.cook_time_minutes},
      ${recipe.cooking_time_minutes}, ${recipe.difficulty}, ${recipe.servings},
      ${recipe.calories}, ${recipe.protein_g}, ${recipe.carbs_g}, ${recipe.fat_g},
      ${JSON.stringify(recipe.ingredients)}::jsonb, ${JSON.stringify(recipe.steps)}::jsonb,
      ${recipe.fun_fact}, ${JSON.stringify(recipe.tips)}::jsonb, ${recipe.created_by},
      ${recipe.rating}, ${recipe.is_premium}, ${recipe.image_url}, ${recipe.image_source},
      ${recipe.image_attribution ? JSON.stringify(recipe.image_attribution) : null}::jsonb
    )
    on conflict (slug) do update set
      name = excluded.name,
      description = excluded.description,
      cuisine = excluded.cuisine,
      category = excluded.category,
      country = excluded.country,
      diet_tags = excluded.diet_tags,
      meal_type = excluded.meal_type,
      prep_time_minutes = excluded.prep_time_minutes,
      cook_time_minutes = excluded.cook_time_minutes,
      cooking_time_minutes = excluded.cooking_time_minutes,
      difficulty = excluded.difficulty,
      servings = excluded.servings,
      calories = excluded.calories,
      protein_g = excluded.protein_g,
      carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g,
      ingredients = excluded.ingredients,
      steps = excluded.steps,
      fun_fact = excluded.fun_fact,
      tips = excluded.tips,
      created_by = excluded.created_by,
      rating = excluded.rating,
      is_premium = excluded.is_premium,
      image_url = excluded.image_url,
      image_source = excluded.image_source,
      image_attribution = excluded.image_attribution
  `;
}

for (const recipe of [...curated, ...mmi]) await upsert(recipe);

console.log(
  `Seeded ${curated.length} curated recipes and ${mmi.length} MMI recipes into Neon ` +
    `(${curated.filter((recipe) => recipe.image_url).length + mmi.filter((recipe) => recipe.image_url).length} with images).`,
);
