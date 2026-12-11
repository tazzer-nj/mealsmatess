#!/usr/bin/env tsx
import { neon } from "@neondatabase/serverless";
import { CURATED_SEEDS } from "../../src/lib/curated-recipe-seeds";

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
let seeded = 0;

for (const recipe of CURATED_SEEDS) {
  await sql`
    insert into public.recipes (
      id, slug, name, description, cuisine, category, country, diet_tags, meal_type,
      prep_time_minutes, cook_time_minutes, cooking_time_minutes, difficulty, servings,
      calories, protein_g, carbs_g, fat_g, ingredients, steps, fun_fact, tips,
      created_by, rating, is_premium, image_url, image_source, image_attribution
    ) values (
      ${recipe.id}, ${recipe.slug}, ${recipe.name}, ${recipe.description}, ${recipe.cuisine},
      ${recipe.category}, ${recipe.country}, ${JSON.stringify(recipe.diet_tags)}::jsonb,
      ${recipe.meal_type}, ${null}, ${recipe.cooking_time_minutes},
      ${recipe.cooking_time_minutes}, ${recipe.difficulty}, ${recipe.servings},
      ${recipe.calories}, ${recipe.protein_g}, ${recipe.carbs_g}, ${recipe.fat_g},
      ${JSON.stringify(recipe.ingredients)}::jsonb, ${JSON.stringify(recipe.steps)}::jsonb,
      ${recipe.fun_fact}, ${JSON.stringify([])}::jsonb, ${null}, ${null}, ${false},
      ${null}, ${null}, ${null}
    )
    on conflict (slug) do update set
      name = excluded.name,
      description = excluded.description,
      cuisine = excluded.cuisine,
      category = excluded.category,
      country = excluded.country,
      diet_tags = excluded.diet_tags,
      meal_type = excluded.meal_type,
      cooking_time_minutes = excluded.cooking_time_minutes,
      difficulty = excluded.difficulty,
      servings = excluded.servings,
      calories = excluded.calories,
      protein_g = excluded.protein_g,
      carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g,
      ingredients = excluded.ingredients,
      steps = excluded.steps,
      fun_fact = excluded.fun_fact
  `;
  seeded += 1;
}

console.log(`Seeded ${seeded} recipes into Neon.`);
