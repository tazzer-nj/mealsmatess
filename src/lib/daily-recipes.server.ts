import { generateRecipeObject, toDbRecipe } from "@/lib/recipe-generation.server";
import { ensureCreatedRecipeImage } from "@/lib/recipe-creation-service.server";
import { invalidateRecipeCatalogCache } from "@/lib/recipe-catalog.functions";
import { loadFirebaseAdmin } from "@/lib/firebase-admin-access";
import { recipeNameKey } from "@/lib/recipe-name-key";

const DAILY_TARGETS = [
  "a comforting South African breakfast with eggs and chakalaka",
  "a creamy Italian chicken alfredo dinner",
  "a fragrant Hyderabadi chicken biryani",
  "a colourful healthy grain bowl for lunch",
  "a budget-friendly South African family dinner with pap and vegetables",
  "a classic malva pudding dessert",
  "a quick high-protein snack",
  "a global vegetarian dinner with seasonal vegetables",
] as const;

export type DailyRecipeResult = {
  batch: string;
  generated: number;
  skipped: number;
  failed: number;
  recipes: Array<{ id: string; slug: string; name: string }>;
};

function batchDate() {
  return new Date().toISOString().slice(0, 10);
}

export async function generateDailyRecipes(): Promise<DailyRecipeResult> {
  const batch = batchDate();
  const { firebaseAdmin } = await loadFirebaseAdmin();

  const { data: existing, error: existingError } = await firebaseAdmin
    .from("recipes")
    .select("id")
    .eq("daily_batch", batch)
    .limit(1);
  if (existingError) throw new Error(existingError.message);
  if (Array.isArray(existing) && existing.length > 0) {
    return { batch, generated: 0, skipped: DAILY_TARGETS.length, failed: 0, recipes: [] };
  }

  const settled = await Promise.allSettled(
    DAILY_TARGETS.map((target) =>
      generateRecipeObject(
        `Create one complete, authentic recipe for ${target}. Make it different from common catalog duplicates. Include exact quantities, clear numbered steps, nutrition estimates, and practical tips.`,
      ),
    ),
  );

  const recipes: DailyRecipeResult["recipes"] = [];
  const imageInputs: Array<{
    id: string;
    input: {
      name: string;
      cuisine?: string | null;
      category?: string | null;
      meal_type?: string | null;
      description: string;
      diet_tags: string[];
      ingredients: Array<{ name: string; quantity: string }>;
      steps: string[];
    };
  }> = [];
  let skipped = 0;
  let failed = 0;

  for (let index = 0; index < settled.length; index += 1) {
    const outcome = settled[index];
    if (!outcome || outcome.status === "rejected") {
      failed += 1;
      continue;
    }
    const generated = outcome.value;
    const { data: keyedDuplicate, error: keyedError } = await firebaseAdmin
      .from("recipes")
      .select("id")
      .eq("name_key", recipeNameKey(generated.name))
      .limit(1);
    if (keyedError) {
      failed += 1;
      continue;
    }
    let duplicate = keyedDuplicate;
    if (!Array.isArray(duplicate) || duplicate.length === 0) {
      // Legacy recipes predate name_key. Fall back to a bounded name scan.
      const { data: legacyDuplicate, error: legacyError } = await firebaseAdmin
        .from("recipes")
        .select("id")
        .ilike("name", generated.name)
        .limit(1);
      if (legacyError) {
        failed += 1;
        continue;
      }
      duplicate = legacyDuplicate;
    }
    if (Array.isArray(duplicate) && duplicate.length > 0) {
      skipped += 1;
      continue;
    }

    const row = {
      ...toDbRecipe(generated, null),
      daily_batch: batch,
      source: "daily",
      is_daily: true,
    };
    const { data: inserted, error: insertError } = await firebaseAdmin
      .from("recipes")
      .insert(row)
      .select("id,slug,name")
      .single();
    if (insertError || !inserted) {
      failed += 1;
      continue;
    }
    const id = String(inserted.id);
    recipes.push({ id, slug: String(inserted.slug), name: String(inserted.name) });
    imageInputs.push({
      id,
      input: {
        name: generated.name,
        cuisine: generated.cuisine,
        category: generated.category,
        meal_type: generated.meal_type,
        description: generated.description,
        diet_tags: generated.diet_tags,
        ingredients: generated.ingredients,
        steps: generated.steps,
      },
    });
  }

  await Promise.allSettled(
    imageInputs.map(({ id, input }) => ensureCreatedRecipeImage(id, input, 12_000)),
  );

  invalidateRecipeCatalogCache();
  return { batch, generated: recipes.length, skipped, failed, recipes };
}
