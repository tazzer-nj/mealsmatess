// Assigns Picjumbo food photography to recipes that have no image.
// Picjumbo serves images through the i0.wp.com CDN, which allows <img> loads
// without a local copy; attribution is stored with every row.

import { neon } from "@neondatabase/serverless";
import {
  assignPicjumboImages,
  attributionFor,
  loadPicjumboImages,
  type MatchableRecipe,
} from "./picjumbo-match";

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const limit = Number(process.argv[2] ?? 0);
  const rows = (await sql`
    select slug, name, category, cuisine, ingredients
    from public.recipes
    where image_url is null
    order by created_at, slug
    ${limit > 0 ? sql`limit ${limit}` : sql``}
  `) as MatchableRecipe[];
  console.log(`[Picjumbo] recipes missing images: ${rows.length}`);
  if (rows.length === 0) return;

  const images = await loadPicjumboImages();
  console.log(`[Picjumbo] loaded ${images.length} food photos`);
  const assignments = assignPicjumboImages(rows, images);
  console.log(`[Picjumbo] matched ${assignments.size}/${rows.length}`);

  let updated = 0;
  for (const row of rows) {
    const image = assignments.get(row.slug);
    if (!image) continue;
    await sql`
      update public.recipes
      set image_url = ${image.image_url},
          image_source = 'Picjumbo',
          image_attribution = ${JSON.stringify(attributionFor(image))}::jsonb
      where slug = ${row.slug} and image_url is null
    `;
    updated += 1;
    if (updated % 100 === 0) console.log(`[Picjumbo] updated ${updated}/${rows.length}`);
  }
  console.log(`[Picjumbo] complete: ${updated}/${rows.length} images added`);
}

main().catch((error) => {
  console.error("[Picjumbo] failed", error);
  process.exitCode = 1;
});
