// Backfills missing recipe photos from Wikimedia Commons.
// Only accepts a result when its file name shares at least two meaningful
// tokens with the recipe name (or the whole name), which keeps unrelated
// search hits out of the catalog. Attribution is stored with each image.

import { neon } from "@neondatabase/serverless";

const USER_AGENT = "MealMateImageBackfill/1.0 (https://mealmate.app; support@mealmate.app)";
const STOP_WORDS = new Set([
  "with",
  "and",
  "the",
  "for",
  "from",
  "style",
  "easy",
  "quick",
  "homemade",
  "classic",
  "best",
  "simple",
  "recipe",
  "recipes",
  "dish",
  "food",
  "cooked",
  "fresh",
  "spicy",
  "sweet",
  "savoury",
  "savory",
]);
const BAD_WORDS = /logo|map|diagram|chart|sign|poster|book|cover|label|building|person|portrait|statue|monument|patvelia/i;

type SearchPage = {
  pageid: number;
  title: string;
  imageinfo?: {
    thumburl?: string;
    url?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
};

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameTokens(name: string): string[] {
  return normalize(name)
    .split(" ")
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJson<T>(url: string, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function findImage(name: string): Promise<Record<string, string> | null> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `${name} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "8",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "900",
    format: "json",
    formatversion: "2",
  });
  const data = await fetchJson<{ query?: { pages?: SearchPage[] } }>(
    `https://commons.wikimedia.org/w/api.php?${params.toString()}`,
  );
  const tokens = nameTokens(name);
  const fullName = normalize(name);
  let best: { page: SearchPage; score: number } | null = null;
  for (const page of data.query?.pages ?? []) {
    const title = normalize(page.title.replace(/^File:/i, ""));
    if (BAD_WORDS.test(title)) continue;
    const score =
      tokens.filter((token) => title.includes(token)).length +
      (fullName.length > 6 && title.includes(fullName) ? 3 : 0);
    const accepted = score >= 2 || (tokens.length === 1 && score >= 1);
    if (accepted && (!best || score > best.score)) best = { page, score };
  }
  if (!best) return null;
  const info = best.page.imageinfo?.[0];
  const imageUrl = info?.thumburl || info?.url;
  if (!imageUrl) return null;
  const metadata = info?.extmetadata ?? {};
  return {
    image_url: imageUrl,
    page_url: info?.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(best.page.title)}`,
    title: best.page.title,
    creator: stripHtml(metadata["Artist"]?.value ?? ""),
    license: stripHtml(metadata["LicenseShortName"]?.value ?? "See Commons page"),
    license_url: stripHtml(metadata["LicenseUrl"]?.value ?? ""),
  };
}

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const limit = Math.max(1, Number(process.argv[2] ?? 500));
  const rows = (await sql`
    select slug, name from public.recipes
    where image_url is null
    order by random()
    limit ${limit}
  `) as { slug: string; name: string }[];
  console.log(`[Commons] checking ${rows.length} recipes`);
  let updated = 0;
  const concurrency = 1;
  let cursor = 0;
  async function worker() {
    while (cursor < rows.length) {
      const row = rows[cursor];
      cursor += 1;
      try {
        const image = await findImage(row.name);
        if (!image) continue;
        await sql`
          update public.recipes
          set image_url = ${image.image_url},
              image_source = 'Wikimedia Commons',
              image_attribution = ${JSON.stringify({
                source: "Wikimedia Commons",
                title: image.title,
                page_url: image.page_url,
                image_url: image.image_url,
                creator: image.creator || null,
                license: image.license,
                license_url: image.license_url || null,
              })}::jsonb
          where slug = ${row.slug}
        `;
        updated += 1;
        if (updated % 25 === 0) console.log(`[Commons] updated ${updated}`);
      } catch (error) {
        console.warn(
          `[Commons] ${row.name} failed`,
          error instanceof Error ? error.message : error,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(`[Commons] complete: ${updated}/${rows.length} images added`);
}

main().catch((error) => {
  console.error("[Commons] failed", error);
  process.exitCode = 1;
});
