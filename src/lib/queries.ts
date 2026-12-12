import { queryOptions } from "@tanstack/react-query";
import { auth } from "@/lib/firebase";
import { firebaseData } from "@/lib/firebase-data";

import { listRecipeCatalog, getRecipeCatalogEntry } from "@/lib/recipe-catalog.functions";
export type FirestoreRecord = Record<string, any> & {
  id: string;
  name?: string;
  slug?: string;
  description?: string | null;
  cuisine?: string | null;
  category?: string | null;
  country?: string | null;
  diet_tags?: string[] | null;
  recipe_id?: string;
  image_url?: string | null;
  image_source?: string | null;
  image_attribution?:
    | string
    | { photographer: string | null; photographerUrl: string | null; pageUrl: string | null }
    | null;
  cooking_time_minutes?: number | null;
  servings?: number | null;
  calories?: number | null;
  difficulty?: string | null;
  ingredients?: unknown;
  steps?: unknown;
  fun_fact?: string | null;
  tips?: string[] | null;
  prep_time_minutes?: number | null;
  cook_time_minutes?: number | null;
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
  checked?: boolean;
  quantity?: string | null;
  plan_date?: string;
  meal_type?: string;
  custom_name?: string | null;
  recipes?: RecipeRecord | null;
};
export type RecipeRecord = Omit<
  FirestoreRecord,
  | "name"
  | "slug"
  | "image_url"
  | "cooking_time_minutes"
  | "calories"
  | "servings"
  | "ingredients"
  | "steps"
> & {
  name: string;
  slug: string;
  image_url: string | null;
  cooking_time_minutes: number | null;
  calories: number | null;
  servings: number | null;
  ingredients: unknown;
  steps: unknown;
};
export type FavoriteRecord = FirestoreRecord & { recipe_id: string; recipes?: RecipeRecord | null };
export type MealPlanRecord = FirestoreRecord & {
  plan_date: string;
  meal_type: string;
  recipe_id?: string;
  recipes?: RecipeRecord | null;
};
export type GroceryRecord = FirestoreRecord & {
  name: string;
  checked: boolean;
  quantity?: string | null;
  category?: string | null;
};
export type PantryRecord = FirestoreRecord & {
  name: string;
  expires_at?: string | null;
};

const list = async (
  table: string,
  options: { order?: { field: string; ascending?: boolean }; limit?: number } = {},
): Promise<FirestoreRecord[]> => {
  try {
    let builder = firebaseData.from(table).select("*");
    if (options.order) {
      builder = builder.order(options.order.field, {
        ascending: options.order.ascending !== false,
      });
    }
    if (options.limit != null) builder = builder.limit(options.limit);
    const { data, error } = await builder;
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.error("[data] List failed", {
      table,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
};

const defaultSWROptions = {
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: true,
};

export const featuredRecipesQuery = () =>
  queryOptions({
    queryKey: ["recipes", "featured"],
    queryFn: () => listRecipeCatalog({ data: { limit: 12 } }),
    ...defaultSWROptions,
  });

export const trendingRecipesQuery = () =>
  queryOptions({
    queryKey: ["recipes", "trending"],
    queryFn: async () => {
      const rows = await listRecipeCatalog({ data: { limit: 8 } });
      return Array.isArray(rows) ? rows : [];
    },
    ...defaultSWROptions,
  });

export const southAfricanFavoritesQuery = () =>
  queryOptions({
    queryKey: ["recipes", "south-african"],
    queryFn: async () => {
      const rows = await listRecipeCatalog({ data: { category: "South African", limit: 8 } });
      return Array.isArray(rows) ? rows : [];
    },
    ...defaultSWROptions,
  });

export const recipesByCategoryQuery = (category: string | undefined, search = "") =>
  queryOptions({
    queryKey: ["recipes", "category", "v3", category ?? "all", search.trim().toLowerCase()],
    queryFn: async () => {
      const rows = await listRecipeCatalog({
        data: { category, search, limit: 5000, summary: true },
      });
      return Array.isArray(rows) ? rows : [];
    },
    ...defaultSWROptions,
  });

export const recipeBySlugQuery = (slug: string) =>
  queryOptions({
    queryKey: ["recipe", "v2", slug],
    queryFn: () => getRecipeCatalogEntry({ data: { slug } }),
    ...defaultSWROptions,
  });

async function hydrateLinkedRecipes<
  T extends { recipe_id?: string | null; recipes?: RecipeRecord | null },
>(rows: T[]): Promise<T[]> {
  const missingIds = Array.from(
    new Set(
      rows
        .filter((row) => !row.recipes && typeof row.recipe_id === "string" && row.recipe_id.trim())
        .map((row) => String(row.recipe_id)),
    ),
  );
  if (missingIds.length === 0) return rows;

  const { findCuratedRecipeById } = await import("@/lib/curated-recipes");
  const resolved = new Map<string, RecipeRecord>();
  const toFetch: string[] = [];

  for (const id of missingIds) {
    const curated = findCuratedRecipeById(id);
    if (curated) {
      resolved.set(id, curated as unknown as RecipeRecord);
    } else {
      toFetch.push(id);
    }
  }

  if (toFetch.length > 0) {
    await Promise.all(
      toFetch.map(async (id) => {
        try {
          const { data } = await firebaseData
            .from("recipes")
            .select("*")
            .eq("id", id)
            .maybeSingle();
          if (data) resolved.set(id, data as unknown as RecipeRecord);
        } catch {
          // Ignore individual missing/inaccessible recipe reads
        }
      }),
    );
  }

  return rows.map((row) => {
    if (row.recipes || !row.recipe_id) return row;
    const recipe = resolved.get(String(row.recipe_id)) ?? null;
    return { ...row, recipes: recipe };
  });
}

export const myFavoritesQuery = () =>
  queryOptions({
    queryKey: ["favorites"],
    queryFn: async (): Promise<FavoriteRecord[]> => {
      const user = auth.currentUser;
      if (!user) return [];
      const rows = (await list("favorites", {
        order: { field: "created_at", ascending: false },
      })) as FavoriteRecord[];
      return hydrateLinkedRecipes(Array.isArray(rows) ? rows : []);
    },
    ...defaultSWROptions,
  });

export const myGroceryQuery = () =>
  queryOptions({
    queryKey: ["grocery"],
    queryFn: async (): Promise<GroceryRecord[]> =>
      auth.currentUser
        ? ((await list("grocery_items", {
            order: { field: "created_at", ascending: false },
          })) as GroceryRecord[])
        : [],
    ...defaultSWROptions,
  });

export const myPantryQuery = () =>
  queryOptions<PantryRecord[]>({
    queryKey: ["pantry"],
    queryFn: async (): Promise<PantryRecord[]> =>
      auth.currentUser
        ? (((await list("pantry_items", {
            order: { field: "created_at", ascending: false },
          })) as PantryRecord[]) ?? [])
        : [],
    ...defaultSWROptions,
  });

export const myPlannerQuery = (fromISO: string, toISO: string) =>
  queryOptions({
    queryKey: ["planner", fromISO, toISO],
    queryFn: async (): Promise<MealPlanRecord[]> => {
      if (!auth.currentUser) return [];
      const { data, error } = await firebaseData
        .from("meal_plans")
        .select("*")
        .gte("plan_date", fromISO)
        .lte("plan_date", toISO)
        .order("plan_date");
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as MealPlanRecord[];
      return hydrateLinkedRecipes(rows);
    },
    ...defaultSWROptions,
  });

export const myProfileQuery = () =>
  queryOptions({
    queryKey: ["profile"],
    queryFn: async (): Promise<{
      user: typeof auth.currentUser;
      profile: FirestoreRecord | null;
      roles: string[];
    } | null> => {
      const user = auth.currentUser;
      if (!user) return null;
      const { data: profile } = await firebaseData
        .from("profiles")
        .select("*")
        .eq("id", user.uid)
        .maybeSingle();
      return {
        user,
        profile: profile ?? null,
        roles: [],
      };
    },
    ...defaultSWROptions,
  });

export const announcementsQuery = () =>
  queryOptions({
    queryKey: ["announcements"],
    queryFn: () =>
      list("announcements", {
        order: { field: "created_at", ascending: false },
        limit: 10,
      }),
    ...defaultSWROptions,
  });
