import { curatedRecipeImageUrl } from "@/lib/recipe-image";
import type { CatalogRecipe } from "@/lib/recipe-catalog";

import { CURATED_SEEDS } from "@/lib/curated-recipe-seeds";

export type { CuratedSeed } from "@/lib/curated-recipe-seeds";

export const CURATED_RECIPES: CatalogRecipe[] = CURATED_SEEDS.map((seed) => ({
  id: seed.id,
  slug: seed.slug,
  name: seed.name,
  description: seed.description,
  cuisine: seed.cuisine,
  category: seed.category,
  country: seed.country,
  diet_tags: seed.diet_tags,
  meal_type: seed.meal_type,
  prep_time_minutes: null,
  cook_time_minutes: seed.cooking_time_minutes,
  cooking_time_minutes: seed.cooking_time_minutes,
  difficulty: seed.difficulty,
  servings: seed.servings,
  calories: seed.calories,
  protein_g: seed.protein_g,
  carbs_g: seed.carbs_g,
  fat_g: seed.fat_g,
  ingredients: seed.ingredients,
  steps: seed.steps,
  ingredient_count: seed.ingredients.length,
  step_count: seed.steps.length,
  fun_fact: seed.fun_fact,
  tips: [],
  created_by: null,
  rating: null,
  is_premium: false,
  image_url: curatedRecipeImageUrl({ slug: seed.slug, name: seed.name }, "hero"),
  image_source: "Curated",
  image_attribution: null,
}));

export function findCuratedRecipeBySlug(slug: string): CatalogRecipe | null {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const exact = CURATED_RECIPES.find((recipe) => recipe.slug.toLowerCase() === clean);
  if (exact) return exact;
  const normalized = clean.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return CURATED_RECIPES.find((recipe) => recipe.slug.toLowerCase() === normalized) ?? null;
}

export function findCuratedRecipeById(id: string): CatalogRecipe | null {
  const clean = id.trim();
  if (!clean) return null;
  return CURATED_RECIPES.find((recipe) => recipe.id === clean) ?? null;
}
