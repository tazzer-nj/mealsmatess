// Repairs obvious Picjumbo mismatches (for example a dessert paired with a
// seafood photo) without touching curated or source-owned images.

import { neon } from "@neondatabase/serverless";
import { attributionFor, loadPicjumboImages, type PicjumboImage } from "./picjumbo-match";

type Row = {
  slug: string;
  name: string;
  category: string | null;
  image_url: string;
  title: string | null;
};

const HINTS: Array<{ test: RegExp; words: RegExp }> = [
  {
    test: /biscotti|cookie|cake|macaron|pie|tart|pudding|dessert|brownie|muffin|cupcake|sweet|toffee|fudge|candy|chocolate|cheesecake|pastry|doughnut|donut/i,
    words:
      /\b(cake|biscotti|cookie|macaron|pie|tart|pudding|dessert|brownie|muffin|cupcake|sweet|toffee|fudge|candy|chocolate|cheesecake|pastry|doughnut|donut)\b/i,
  },
  {
    test: /salad/i,
    words: /\b(salad|greens|vegetable|lettuce|tomato)\b/i,
  },
  {
    test: /soup|stew|broth|porridge/i,
    words: /\b(soup|broth|stew|porridge|bowl)\b/i,
  },
  {
    test: /bread|loaf|baguette|focaccia|bagel|bun|roll|dough|croissant/i,
    words: /\b(bread|loaf|baguette|focaccia|bagel|bun|roll|dough|bakery|croissant)\b/i,
  },
  {
    test: /smoothie|juice|drink|tea|coffee|latte|cocktail|lemonade/i,
    words: /\b(smoothie|juice|drink|tea|coffee|latte|cocktail|lemonade|beverage)\b/i,
  },
  {
    test: /pasta|spaghetti|lasagna|lasagne|macaroni|noodle|penne|fettuccine|ravioli/i,
    words: /\b(pasta|spaghetti|lasagna|lasagne|macaroni|noodle|penne|fettuccine|ravioli)\b/i,
  },
  {
    test: /rice|risotto|paella|biryani|jollof/i,
    words: /\b(rice|risotto|paella|biryani|jollof)\b/i,
  },
  {
    test: /chicken|poultry|turkey/i,
    words: /\b(chicken|poultry|turkey)\b/i,
  },
  {
    test: /fish|salmon|tuna|prawn|shrimp|seafood|hake|snoek/i,
    words: /\b(fish|salmon|tuna|prawn|shrimp|seafood|hake|snoek)\b/i,
  },
  {
    test: /burger|hamburger/i,
    words: /\b(burger|hamburger)\b/i,
  },
  {
    test: /pizza/i,
    words: /\b(pizza)\b/i,
  },
  {
    test: /egg|omelet|omelette|frittata/i,
    words: /\b(egg|omelet|omelette|frittata)\b/i,
  },
  {
    test: /potato|fries|chips/i,
    words: /\b(potato|fries|chips)\b/i,
  },
  {
    test: /cheese/i,
    words: /\b(cheese)\b/i,
  },
];

function haystack(image: PicjumboImage): string {
  return `${image.title} ${image.keywords.join(" ")}`;
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 3);
}

function bestReplacement(row: Row, images: PicjumboImage[]): PicjumboImage | null {
  const hint = HINTS.find((entry) => entry.test.test(row.name));
  if (!hint) return null;
  const nameTokens = new Set(tokens(row.name));
  let best: { image: PicjumboImage; score: number } | null = null;
  for (const image of images) {
    const hay = haystack(image);
    if (!hint.words.test(image.title)) continue;
    let score = 0;
    for (const token of nameTokens) if (hay.toLowerCase().includes(token)) score += 1;
    if (score === 0) score = 1;
    if (!best || score > best.score) best = { image, score };
  }
  return best?.image ?? null;
}

async function main() {
  const url = process.env["DATABASE_URL"] || process.env["NEON_DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is required");
  const sql = neon(url);
  const rows = (await sql`
    select slug, name, category, image_url, image_attribution->>'title' as title
    from public.recipes
    where image_source = 'Picjumbo'
  `) as Row[];
  const images = await loadPicjumboImages();
  const byUrl = new Map(images.map((image) => [image.image_url, image]));
  let changed = 0;
  for (const row of rows) {
    const hint = HINTS.find((entry) => entry.test.test(row.name));
    if (!hint) continue;
    const current = byUrl.get(row.image_url);
    if (current && hint.words.test(current.title)) continue;
    const replacement = bestReplacement(row, images);
    if (!replacement || replacement.image_url === row.image_url) continue;
    await sql`
      update public.recipes
      set image_url = ${replacement.image_url},
          image_attribution = ${JSON.stringify(attributionFor(replacement))}::jsonb
      where slug = ${row.slug} and image_source = 'Picjumbo'
    `;
    changed += 1;
    if (changed % 50 === 0) console.log(`[Rematch] updated ${changed}`);
  }
  console.log(`[Rematch] complete: ${changed}/${rows.length} images improved`);
}

main().catch((error) => {
  console.error("[Rematch] failed", error);
  process.exitCode = 1;
});
