import { recipeCatalogRecord, type CatalogRecipe } from "@/lib/recipe-catalog";
import { getNeonSql } from "@/server/neon.server";

/**
 * Optional read-through recipe store. Firebase remains the primary source;
 * a missing or failing Neon database must never block the catalog.
 */
export async function listNeonRecipes(limit = 5000): Promise<CatalogRecipe[]> {
  const sql = getNeonSql();
  if (!sql) return [];
  try {
    const rows = await sql`
      select * from public.recipes
      order by created_at desc nulls last
      limit ${Math.min(Math.max(limit, 1), 5000)}
    `;
    return (rows as Record<string, unknown>[])
      .map(recipeCatalogRecord)
      .filter((recipe): recipe is CatalogRecipe => recipe !== null);
  } catch (error) {
    console.warn(
      "[Neon] Recipe catalog read failed; continuing without Neon:",
      error instanceof Error ? error.message.slice(0, 180) : "UnknownError",
    );
    return [];
  }
}

export async function findNeonRecipeBySlug(slug: string): Promise<CatalogRecipe | null> {
  const sql = getNeonSql();
  if (!sql || !slug.trim()) return null;
  try {
    const rows = await sql`
      select * from public.recipes
      where slug = ${slug.trim()}
      limit 1
    `;
    const row = (rows as Record<string, unknown>[])[0];
    return row ? recipeCatalogRecord(row) : null;
  } catch (error) {
    console.warn(
      "[Neon] Recipe lookup failed; continuing without Neon:",
      error instanceof Error ? error.message.slice(0, 180) : "UnknownError",
    );
    return null;
  }
}
