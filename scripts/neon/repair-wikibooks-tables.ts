// One-off repair for Wikibooks recipes imported before table rows were grouped.
// It re-fetches only the affected pages and replaces fragmented cell ingredients.

import { neon } from "@neondatabase/serverless";

type Ingredient = { name: string; quantity: string };

const QUANTITY_ONLY = /^[\d.,/½¼¾%\s-]+$|^(cups?|tbsp|tsp|g|kg|ml|l|oz|lb|pounds?)$/i;

function stripWiki(value: string): string {
  return value
    .replace(/<ref[\s\S]*?<\/ref>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTableIngredients(block: string): Ingredient[] {
  const table = block.match(/\{\|[\s\S]*?\|\}/)?.[0];
  if (!table) return [];
  return table
    .split(/\n\|-/)
    .slice(1)
    .map((row) => {
      const cells = row
        .split(/\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|/.test(line) && !/^\|[-+}]/.test(line))
        .flatMap((line) => line.replace(/^\|/, "").split("||"))
        .map(stripWiki)
        .filter(Boolean);
      return { quantity: cells.slice(1).join(" ").trim(), name: cells[0] ?? "" };
    })
    .filter(
      (item) =>
        item.name.length > 1 &&
        !/^(total|ingredient|count|volume|weight|baker'?s? %)$/i.test(item.name) &&
        !QUANTITY_ONLY.test(item.name),
    )
    .slice(0, 40);
}

async function fetchContent(pageIds: string[]): Promise<Map<string, string>> {
  const url = new URL("https://en.wikibooks.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    pageids: pageIds.join("|"),
    prop: "revisions",
    rvprop: "content",
    rvslots: "main",
    format: "json",
    formatversion: "2",
  }).toString();
  const response = await fetch(url, {
    headers: { "User-Agent": "MealMateRecipeRepair/1.0 (contact: support@mealmate.app)" },
  });
  if (!response.ok) throw new Error(`Wikibooks API ${response.status}`);
  const payload = (await response.json()) as {
    query?: {
      pages?: Array<{
        pageid: number;
        revisions?: Array<{ slots?: { main?: { content?: string } } }>;
      }>;
    };
  };
  const result = new Map<string, string>();
  for (const page of payload.query?.pages ?? []) {
    const content = page.revisions?.[0]?.slots?.main?.content;
    if (content) result.set(String(page.pageid), content);
  }
  return result;
}

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const rows = (await sql`
    select id, slug, name, ingredients
    from public.recipes
    where created_by = 'Wikibooks Cookbook'
    order by id
  `) as Array<{ id: string; slug: string; name: string; ingredients: Ingredient[] }>;
  const affected = rows.filter((row) =>
    (row.ingredients ?? []).some((item) => QUANTITY_ONLY.test(String(item.name ?? "").trim())),
  );
  console.log(`[Repair] ${affected.length}/${rows.length} recipes need table repair`);
  let fixed = 0;
  for (let index = 0; index < affected.length; index += 50) {
    const batch = affected.slice(index, index + 50);
    const pageIds = batch.map((row) => row.id.replace(/^wikibooks-/, ""));
    const content = await fetchContent(pageIds);
    for (const row of batch) {
      const raw = content.get(row.id.replace(/^wikibooks-/, ""));
      const block = raw?.match(/==\s*ingredients?\s*==([\s\S]*?)(?=\n==(?!=)|$)/i)?.[1];
      if (!block) continue;
      const ingredients = parseTableIngredients(block);
      if (ingredients.length < 2) continue;
      await sql`
        update public.recipes
        set ingredients = ${JSON.stringify(ingredients)}::jsonb
        where id = ${row.id} and created_by = 'Wikibooks Cookbook'
      `;
      fixed += 1;
    }
    console.log(`[Repair] ${Math.min(index + 50, affected.length)}/${affected.length}`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.log(`[Repair] complete: ${fixed} recipes updated`);
}

main().catch((error) => {
  console.error("[Repair] failed", error);
  process.exitCode = 1;
});
