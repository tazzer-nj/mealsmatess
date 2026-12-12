import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CURATED_RECIPES, findCuratedRecipeBySlug } from "@/lib/curated-recipes";
import { requireFirebaseAuth } from "@/lib/firebase-auth-middleware";
import {
  filterRecipeCatalog,
  mergeRecipeCatalog,
  recipeCatalogRecord,
  type CatalogRecipe,
} from "@/lib/recipe-catalog";

const CATALOG_CACHE_TTL_MS = 60_000;
const FIRESTORE_COOLDOWN_MS = 10 * 60_000;
let cachedCatalog: { expiresAt: number; recipes: CatalogRecipe[] } | null = null;
let inFlightCatalogRead: Promise<CatalogRecipe[]> | null = null;
let firestoreCooldownUntil = 0;

export function invalidateRecipeCatalogCache() {
  cachedCatalog = null;
}

async function loadMergedRecipeCatalog(firebase: {
  from: (table: string) => any;
}): Promise<CatalogRecipe[]> {
  const now = Date.now();
  if (!process.env["VITEST"] && cachedCatalog && cachedCatalog.expiresAt > now) {
    return cachedCatalog.recipes;
  }

  if (!process.env["VITEST"] && inFlightCatalogRead) {
    return inFlightCatalogRead;
  }

  const load = (async (): Promise<CatalogRecipe[]> => {
    let firestoreRecipes: CatalogRecipe[] = [];
    const firestoreAvailable = Date.now() >= firestoreCooldownUntil;
    try {
      if (firestoreAvailable) {
        const { data: rows, error } = await firebase
          .from("recipes")
          .select("*")
          .order("created_at", { ascending: false, nullsFirst: false })
          .limit(200);
        if (error) {
          if (/quota|resource-exhausted|too many requests|429/i.test(error.message)) {
            firestoreCooldownUntil = Date.now() + FIRESTORE_COOLDOWN_MS;
          }
          console.warn(
            "[RecipeCatalog] Firestore read failed; serving curated and Neon catalog:",
            error.message,
          );
        } else if (Array.isArray(rows)) {
          firestoreRecipes = (rows as Record<string, unknown>[])
            .map(recipeCatalogRecord)
            .filter((recipe): recipe is CatalogRecipe => recipe !== null);
        }
      }
    } catch (err) {
      console.warn(
        "[RecipeCatalog] Unexpected catalog read error; serving curated and Neon catalog:",
        err instanceof Error ? err.message : String(err),
      );
    }

    let neonRecipes: CatalogRecipe[] = [];
    try {
      const { listNeonRecipes } = await import("@/server/neon-recipes.server");
      neonRecipes = await listNeonRecipes();
    } catch (err) {
      console.warn(
        "[RecipeCatalog] Neon catalog read failed; continuing without Neon:",
        err instanceof Error ? err.message : String(err),
      );
    }

    const merged = mergeRecipeCatalog(firestoreRecipes, [...CURATED_RECIPES, ...neonRecipes]);
    if (!process.env["VITEST"]) {
      cachedCatalog = { expiresAt: Date.now() + CATALOG_CACHE_TTL_MS, recipes: merged };
    }
    return merged;
  })();

  if (process.env["VITEST"]) return load;

  inFlightCatalogRead = load.finally(() => {
    if (inFlightCatalogRead === load) inFlightCatalogRead = null;
  });
  return inFlightCatalogRead;
}

export const listRecipeCatalog = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        category: z.string().trim().max(80).optional(),
        search: z.string().trim().max(200).default(""),
        limit: z.number().int().min(1).max(5000).default(60),
        offset: z.number().int().min(0).max(100_000).default(0),
        summary: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const recipes = await loadMergedRecipeCatalog(context.firebase);
    // Apply matching before the result limit, including older rows without created_at.
    return filterRecipeCatalog(recipes, data);
  });

export const getRecipeCatalogEntry = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((input: unknown) => z.object({ slug: z.string().trim().min(1).max(300) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { data: row, error } = await context.firebase
        .from("recipes")
        .select("*")
        .eq("slug", data.slug)
        .limit(1)
        .maybeSingle();
      if (!error && row) {
        const record = recipeCatalogRecord(row as Record<string, unknown>);
        if (record) return record;
      }
      if (error) {
        console.warn("[RecipeCatalog] Firestore slug read failed:", error.message);
      }
    } catch (err) {
      console.warn(
        "[RecipeCatalog] Unexpected slug lookup error:",
        err instanceof Error ? err.message : String(err),
      );
    }
    const curated = findCuratedRecipeBySlug(data.slug);
    if (curated) return curated;
    try {
      const { findNeonRecipeBySlug } = await import("@/server/neon-recipes.server");
      const neonRecipe = await findNeonRecipeBySlug(data.slug);
      if (neonRecipe) return neonRecipe;
    } catch (err) {
      console.warn(
        "[RecipeCatalog] Neon slug lookup failed; continuing without Neon:",
        err instanceof Error ? err.message : String(err),
      );
    }
    return null;
  });
