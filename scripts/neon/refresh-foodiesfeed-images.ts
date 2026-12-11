// Replaces stock Picjumbo/Wikimedia/Wikibooks images and fills missing images with FoodiesFeed
// photography. Official TheMealDB/TheCocktailDB/MMI images are left untouched.

import { neon } from "@neondatabase/serverless";
import {
  assignFoodiesFeedImages,
  attributionFor,
  loadFoodiesFeedImages,
  type MatchableRecipe,
} from "./foodiesfeed-match";

type Row = MatchableRecipe & {
  image_url: string | null;
  image_source: string | null;
};

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const rows = (await sql`
    select slug, name, category, cuisine, ingredients, image_url, image_source
    from public.recipes
    where image_url is null or image_source in ('Picjumbo', 'Wikimedia Commons', 'Wikibooks Cookbook')
    order by created_at, slug
  `) as Row[];
  console.log(`[FoodiesFeed] recipes to consider: ${rows.length}`);
  if (rows.length === 0) return;

  const images = await loadFoodiesFeedImages();
  console.log(`[FoodiesFeed] loaded ${images.length} photos`);
  const assignments = assignFoodiesFeedImages(rows, images);
  console.log(`[FoodiesFeed] matched ${assignments.size}/${rows.length}`);

  let added = 0;
  let replaced = 0;
  let skipped = 0;
  for (const row of rows) {
    const match = assignments.get(row.slug);
    if (!match) {
      skipped += 1;
      continue;
    }
    const isReplacement = Boolean(row.image_url);
    if (isReplacement && match.score < 7) {
      skipped += 1;
      continue;
    }
    await sql`
      update public.recipes
      set image_url = ${match.image.image_url},
          image_source = 'FoodiesFeed',
          image_attribution = ${JSON.stringify(attributionFor(match.image))}::jsonb
      where slug = ${row.slug}
    `;
    if (isReplacement) replaced += 1;
    else added += 1;
    if ((added + replaced) % 100 === 0) {
      console.log(`[FoodiesFeed] updated ${added + replaced}/${rows.length}`);
    }
  }
  console.log(`[FoodiesFeed] complete: ${added} added, ${replaced} replaced, ${skipped} kept`);
}

main().catch((error) => {
  console.error("[FoodiesFeed] failed", error);
  process.exitCode = 1;
});
