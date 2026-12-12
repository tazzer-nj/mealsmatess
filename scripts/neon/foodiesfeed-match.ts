import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

export type FoodiesFeedImage = {
  title: string;
  page_url: string;
  image_url: string;
  master_url: string;
  keywords: string[];
};

export type MatchableRecipe = {
  slug: string;
  name: string;
  category?: string | null;
  cuisine?: string | null;
  ingredients?: { name?: string }[] | null;
};

const INDEX_PATH = path.join(process.cwd(), "scripts/neon/data/foodiesfeed-images.json");
const SITEMAP_URL = "https://www.foodiesfeed.com/sitemaps/photos-0.xml";
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const STOP_WORDS = new Set([
  "with",
  "and",
  "the",
  "for",
  "from",
  "into",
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
  "baked",
  "fried",
  "roasted",
  "grilled",
  "boiled",
  "steamed",
  "serving",
  "servings",
  "cup",
  "cups",
  "tablespoon",
  "tablespoons",
  "teaspoon",
  "teaspoons",
  "gram",
  "grams",
  "ounce",
  "ounces",
  "pound",
  "pounds",
  "ml",
  "liter",
  "litre",
  "salt",
  "pepper",
  "water",
  "optional",
  "taste",
  "chopped",
  "diced",
  "sliced",
  "minced",
  "large",
  "small",
  "medium",
]);

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  dessert: [
    "cake",
    "dessert",
    "cookie",
    "cookies",
    "chocolate",
    "pie",
    "tart",
    "pudding",
    "cheesecake",
    "ice cream",
    "pastry",
    "donut",
    "doughnut",
    "muffin",
    "brownie",
    "cupcake",
    "sweet",
    "fruit",
    "berries",
    "candy",
  ],
  breakfast: [
    "breakfast",
    "egg",
    "eggs",
    "pancake",
    "pancakes",
    "waffle",
    "waffles",
    "toast",
    "croissant",
    "oatmeal",
    "porridge",
    "cereal",
    "coffee",
    "brunch",
    "omelet",
    "omelette",
  ],
  drinks: [
    "drink",
    "drinks",
    "beverage",
    "coffee",
    "tea",
    "juice",
    "smoothie",
    "cocktail",
    "wine",
    "beer",
    "lemonade",
    "water",
    "latte",
    "cappuccino",
  ],
  snack: [
    "snack",
    "salad",
    "soup",
    "appetizer",
    "starter",
    "fries",
    "chips",
    "dip",
    "sandwich",
    "bread",
    "toast",
    "side",
    "fritter",
    "fritters",
  ],
  dinner: [
    "dinner",
    "lunch",
    "meal",
    "dish",
    "pasta",
    "rice",
    "chicken",
    "beef",
    "fish",
    "steak",
    "curry",
    "pizza",
    "burger",
    "vegetables",
    "casserole",
    "stew",
    "roast",
  ],
  lunch: ["lunch", "sandwich", "wrap", "salad", "soup", "pasta", "rice", "bowl", "burger"],
};

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return normalize(value)
    .split(" ")
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

function imageHaystack(image: FoodiesFeedImage): string {
  return normalize(`${image.title} ${image.keywords.join(" ")}`);
}

function categoryFor(recipe: MatchableRecipe): string {
  const value = normalize(`${recipe.category ?? ""} ${recipe.name}`);
  if (
    /dessert|cake|cookie|biscotti|macaron|muffin|cupcake|sweet|pudding|pie|tart|ice cream|brownie|candy|drops|toffee|fudge|pastry|donut|doughnut|cheesecake/.test(
      value,
    )
  )
    return "dessert";
  if (/breakfast|brunch|pancake|porridge|omelet|omelette|waffle/.test(value)) return "breakfast";
  if (/smoothie|juice|lemonade|latte|cappuccino/.test(value)) return "drinks";
  if (/drink|beverage|cocktail|smoothie|juice|tea|coffee/.test(value)) return "drinks";
  if (/snack|starter|side|appetizer|salad|soup|dip|sandwich|fritter|fritters|fried/.test(value))
    return "snack";
  if (/lunch|wrap|bowl/.test(value)) return "lunch";
  return "dinner";
}

function scoreMatch(recipe: MatchableRecipe, image: FoodiesFeedImage): number {
  const hay = imageHaystack(image);
  const titleTokens = new Set(tokens(image.title));
  const nameTokens = tokens(recipe.name);
  const ingredientTokens = new Set(
    (recipe.ingredients ?? []).flatMap((item) => tokens(item.name ?? "")).slice(0, 40),
  );
  const cuisineTokens = tokens(recipe.cuisine ?? "");
  let nameScore = 0;
  for (const token of nameTokens) {
    if (titleTokens.has(token)) nameScore += 6;
    else if (hay.includes(token)) nameScore += 4;
  }
  const fullName = normalize(recipe.name);
  if (fullName.length > 6 && hay.includes(fullName)) nameScore += 14;
  const category = categoryFor(recipe);
  const hints = CATEGORY_KEYWORDS[category] ?? [];
  let categoryHits = 0;
  for (const hint of hints) {
    if (hay.includes(hint)) categoryHits += 1;
  }
  const categoryScore = Math.min(categoryHits, 3) * 3;
  if (nameScore === 0) return categoryScore;
  let score = nameScore + categoryScore;
  for (const token of ingredientTokens) {
    if (titleTokens.has(token)) score += 1;
    else if (hay.includes(token)) score += 0.5;
  }
  for (const token of cuisineTokens) {
    if (hay.includes(token)) score += 2;
  }
  return score;
}

function fallbackScore(recipe: MatchableRecipe, image: FoodiesFeedImage): number {
  const hay = imageHaystack(image);
  const category = categoryFor(recipe);
  const hints = CATEGORY_KEYWORDS[category] ?? [];
  let score = 0;
  for (const hint of hints) {
    if (hay.includes(hint)) score += 2;
  }
  const name = normalize(recipe.name);
  const dishHints = [
    ["porridge", ["porridge", "oatmeal", "soup", "bowl"]],
    ["fritter", ["fritter", "fried", "fries", "snack"]],
    ["drops", ["candy", "sweet", "dessert"]],
    ["soup", ["soup", "broth", "stew"]],
    ["smoothie", ["smoothie", "juice", "drink"]],
    ["macaroni", ["macaroni", "pasta", "cheese"]],
    ["dumpling", ["dumpling", "dumplings"]],
    ["burger", ["burger", "hamburger"]],
    ["pizza", ["pizza"]],
    ["salad", ["salad"]],
    ["cake", ["cake", "dessert"]],
    ["bread", ["bread", "bakery"]],
    ["rice", ["rice"]],
    ["fish", ["fish", "salmon", "seafood"]],
    ["chicken", ["chicken"]],
    ["beef", ["beef", "steak"]],
    ["pasta", ["pasta", "noodle"]],
    ["cheese", ["cheese"]],
  ] as const;
  for (const [needle, values] of dishHints) {
    if (!name.includes(needle)) continue;
    for (const value of values) if (hay.includes(value)) score += 3;
  }
  return score;
}

function parseSitemap(xml: string): FoodiesFeedImage[] {
  const images: FoodiesFeedImage[] = [];
  for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = match[1] ?? "";
    const pageUrl = block.match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    const masterUrl = block.match(/<image:loc>([^<]+)<\/image:loc>/)?.[1]?.trim();
    if (!pageUrl || !masterUrl) continue;
    const slug = pageUrl.split("/").filter(Boolean).pop() ?? "";
    if (!slug) continue;
    const title = slug.replace(/-/g, " ");
    const imageUrl = masterUrl.replace("/masters/", "/webp/").replace(/\.jpe?g$/i, ".webp");
    images.push({
      title,
      page_url: pageUrl,
      image_url: imageUrl,
      master_url: masterUrl,
      keywords: tokens(title),
    });
  }
  return images;
}

export async function loadFoodiesFeedImages(): Promise<FoodiesFeedImage[]> {
  try {
    const cached = JSON.parse(await readFile(INDEX_PATH, "utf8")) as FoodiesFeedImage[];
    if (cached.length > 100) return cached;
  } catch {
    // Fetch and cache the sitemap on first use.
  }
  const response = await fetch(SITEMAP_URL, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`FoodiesFeed sitemap ${response.status}`);
  const images = parseSitemap(await response.text());
  if (images.length === 0) throw new Error("FoodiesFeed sitemap contained no photos");
  await mkdir(path.dirname(INDEX_PATH), { recursive: true });
  await writeFile(INDEX_PATH, JSON.stringify(images, null, 2));
  return images;
}

/**
 * Greedy assignment: recipes with the strongest matches claim unique photos
 * first, then remaining recipes get the best unused photo for their category.
 */
export function assignFoodiesFeedImages(
  recipes: MatchableRecipe[],
  images: FoodiesFeedImage[],
): Map<string, { image: FoodiesFeedImage; score: number }> {
  const assigned = new Map<string, { image: FoodiesFeedImage; score: number }>();
  const used = new Set<string>();
  const scored: { recipe: MatchableRecipe; image: FoodiesFeedImage; score: number }[] = [];

  for (const recipe of recipes) {
    for (const image of images) {
      const score = scoreMatch(recipe, image);
      if (score >= 7) scored.push({ recipe, image, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  for (const entry of scored) {
    if (assigned.has(entry.recipe.slug) || used.has(entry.image.page_url)) continue;
    assigned.set(entry.recipe.slug, { image: entry.image, score: entry.score });
    used.add(entry.image.page_url);
  }

  for (const recipe of recipes) {
    if (assigned.has(recipe.slug)) continue;
    let best: { image: FoodiesFeedImage; score: number } | null = null;
    for (const image of images) {
      const score = fallbackScore(recipe, image) + (used.has(image.page_url) ? -1 : 0);
      if (!best || score > best.score) best = { image, score };
    }
    if (best) assigned.set(recipe.slug, best);
  }

  return assigned;
}

export function attributionFor(image: FoodiesFeedImage, storedUrl = image.image_url) {
  return {
    source: "FoodiesFeed",
    title: image.title,
    page_url: image.page_url,
    image_url: storedUrl,
    creator: "FoodiesFeed",
    license: "CC0 / public domain",
    license_url: "https://www.foodiesfeed.com/license",
  };
}
