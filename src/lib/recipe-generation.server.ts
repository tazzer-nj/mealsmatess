import { z } from "zod";
import { generateAiObject } from "@/lib/ai-engine.server";
import { curatedRecipeImageUrl } from "@/lib/recipe-image";
import { recipeNameKey } from "@/lib/recipe-name-key";
import { slugify } from "@/lib/slug";

export const RecipeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(1).max(600),
  cuisine: z.string().nullable().optional(),
  category: z
    .enum(["Breakfast", "Lunch", "Dinner", "Dessert", "Snacks", "Drinks"])
    .nullable()
    .optional(),
  country: z.string().nullable().optional(),
  diet_tags: z.array(z.string()).default([]),
  meal_type: z.string().nullable().optional(),
  prep_time_minutes: z.number().int().min(0).max(720).nullable().optional(),
  cook_time_minutes: z.number().int().min(0).max(720).nullable().optional(),
  cooking_time_minutes: z.number().int().min(1).max(720).nullable().optional(),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).nullable().optional(),
  servings: z.number().int().min(1).max(24).nullable().optional(),
  calories: z.number().int().min(0).max(10000).nullable().optional(),
  protein_g: z.number().min(0).max(1000).nullable().optional(),
  carbs_g: z.number().min(0).max(1000).nullable().optional(),
  fat_g: z.number().min(0).max(1000).nullable().optional(),
  ingredients: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(180),
        quantity: z.string().trim().min(1).max(80),
      }),
    )
    .min(2)
    .max(40),
  steps: z.array(z.string().trim().min(1).max(700)).min(4).max(12),
  fun_fact: z.string().nullable().optional(),
  tips: z.array(z.string().trim().min(1).max(240)).max(6).optional().default([]),
  image_prompt: z.string().nullable().optional(),
});

export type GeneratedRecipe = z.infer<typeof RecipeSchema>;

const SYSTEM = `You are MealMate, an expert global chef and food writer with deep knowledge of South African cuisine (Pap, Chakalaka, Bunny Chow, Kota, Boerewors, Vetkoek, Mogodu, Samp and Beans, Malva Pudding, Bobotie, Umngqusho) as well as world cuisines.

Return ONLY valid JSON matching this shape (no code fences, no commentary). Avoid claiming precision for nutrition: provide conservative rounded estimates per serving; the app labels these values as estimates. Always honor stated allergies and dietary restrictions, and never include an allergen even as a garnish or optional ingredient:
{
  "name": string,
  "description": string (1-2 sentences),
  "cuisine": string,
  "category": one of "Breakfast" | "Lunch" | "Dinner" | "Dessert" | "Snacks" | "Drinks",
  "country": string,
  "diet_tags": string[] (subset of ["Vegan","Vegetarian","High Protein","Low Carb","Gluten Free","Healthy","Quick"]),
  "meal_type": string,
  "prep_time_minutes": number,
  "cook_time_minutes": number,
  "cooking_time_minutes": number,
  "difficulty": "Easy" | "Medium" | "Hard",
  "servings": number,
  "calories": number (rough estimate per serving),
  "protein_g": number, "carbs_g": number, "fat_g": number (rough estimates per serving),
  "ingredients": [{ "name": string, "quantity": string }],
  "steps": string[] (5-10 clear steps),
  "fun_fact": string,
  "tips": string[] (2-4 practical tips or substitutions),
  "image_prompt": string (concise, food-photography style)
}`;

export async function generateRecipeObject(prompt: string): Promise<GeneratedRecipe> {
  return generateAiObject({
    feature: "recipe.generate",
    instructions: SYSTEM,
    prompt,
    schema: RecipeSchema,
    timeoutMs: 30_000,
  });
}

function imageUrlFor(recipe: GeneratedRecipe): string | null {
  return curatedRecipeImageUrl({ slug: slugify(recipe.name), name: recipe.name }, "hero") ?? null;
}

export function toDbRecipe(recipe: GeneratedRecipe, userId: string | null) {
  const slug = `${slugify(recipe.name)}-${Math.random().toString(36).slice(2, 7)}`;
  const curatedUrl = imageUrlFor(recipe);
  return {
    slug,
    name: recipe.name,
    name_key: recipeNameKey(recipe.name),
    description: recipe.description,
    image_url: curatedUrl,
    image_source: curatedUrl ? "Curated" : null,
    cuisine: recipe.cuisine ?? null,
    category: recipe.category ?? null,
    country: recipe.country ?? null,
    diet_tags: recipe.diet_tags ?? [],
    meal_type: recipe.meal_type ?? null,
    prep_time_minutes: recipe.prep_time_minutes ?? null,
    cook_time_minutes: recipe.cook_time_minutes ?? null,
    cooking_time_minutes: recipe.cooking_time_minutes ?? null,
    difficulty: recipe.difficulty ?? null,
    servings: recipe.servings ?? 2,
    calories: recipe.calories ?? null,
    protein_g: recipe.protein_g ?? null,
    carbs_g: recipe.carbs_g ?? null,
    fat_g: recipe.fat_g ?? null,
    ingredients: recipe.ingredients ?? [],
    steps: recipe.steps ?? [],
    fun_fact: recipe.fun_fact ?? null,
    tips: recipe.tips ?? [],
    created_by: userId,
    created_at: new Date().toISOString(),
  };
}
