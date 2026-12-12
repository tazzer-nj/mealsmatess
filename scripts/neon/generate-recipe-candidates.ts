// Generates original MealMate recipe candidates into a review-only staging
// table. It never publishes to the live `recipes` catalog: every row starts as
// `pending_review`, carries generated provenance, and uses FoodiesFeed images.
//
// Usage: npx tsx --env-file=.env.local scripts/neon/generate-recipe-candidates.ts --count 30000

import { neon } from "@neondatabase/serverless";
import { attributionFor, loadFoodiesFeedImages, type FoodiesFeedImage } from "./foodiesfeed-match";

const CUISINES = [
  "South African",
  "Nigerian",
  "Kenyan",
  "Ghanaian",
  "Moroccan",
  "Ethiopian",
  "Indian",
  "Thai",
  "Japanese",
  "Italian",
  "Mexican",
  "Mediterranean",
  "Caribbean",
  "Middle Eastern",
  "French",
  "Korean",
  "Vietnamese",
  "Turkish",
  "Greek",
  "Brazilian",
];

const PROTEINS = [
  { name: "chicken", vegan: false, vegetarian: false, safeTemp: "74°C (165°F)" },
  { name: "beef", vegan: false, vegetarian: false, safeTemp: "63°C (145°F) after a 3-minute rest" },
  { name: "lamb", vegan: false, vegetarian: false, safeTemp: "63°C (145°F) after a 3-minute rest" },
  { name: "pork", vegan: false, vegetarian: false, safeTemp: "63°C (145°F) after a 3-minute rest" },
  { name: "fish", vegan: false, vegetarian: false, safeTemp: "63°C (145°F) or until it flakes" },
  { name: "prawns", vegan: false, vegetarian: false, safeTemp: "until pink and opaque" },
  { name: "eggs", vegan: false, vegetarian: true, safeTemp: "until the whites are fully set" },
  { name: "chickpeas", vegan: true, vegetarian: true, safeTemp: "until tender" },
  { name: "lentils", vegan: true, vegetarian: true, safeTemp: "until tender" },
  { name: "black beans", vegan: true, vegetarian: true, safeTemp: "until tender" },
  { name: "tofu", vegan: true, vegetarian: true, safeTemp: "until golden and heated through" },
  { name: "mushrooms", vegan: true, vegetarian: true, safeTemp: "until browned and tender" },
];

const VEGETABLES = [
  "spinach",
  "kale",
  "tomatoes",
  "bell peppers",
  "green beans",
  "carrots",
  "butternut",
  "cabbage",
  "cauliflower",
  "broccoli",
  "peas",
  "zucchini",
];

const STARCHES = [
  "rice",
  "couscous",
  "quinoa",
  "pasta",
  "potatoes",
  "sweet potatoes",
  "maize meal",
  "bread",
  "noodles",
  "bulgur",
  "barley",
  "farro",
];

const METHODS = [
  "grilled",
  "roasted",
  "braised",
  "stewed",
  "stir-fried",
  "baked",
  "steamed",
  "one-pot",
];

const FLAVOURS = [
  "smoky paprika",
  "garlic and herb",
  "coconut curry",
  "tomato and basil",
  "lemon and thyme",
  "chilli and lime",
  "honey and mustard",
  "peanut and ginger",
];

type Candidate = {
  slug: string;
  name: string;
  description: string;
  cuisine: string;
  category: string;
  country: string;
  diet_tags: string[];
  meal_type: string;
  prep_time_minutes: number;
  cook_time_minutes: number;
  cooking_time_minutes: number;
  difficulty: string;
  servings: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ingredients: { name: string; quantity: string }[];
  steps: string[];
  fun_fact: string | null;
  tips: string[];
  created_by: string;
  rating: number | null;
  is_premium: boolean;
  image_url: string | null;
  image_source: string | null;
  image_attribution: Record<string, string> | null;
  provenance: Record<string, unknown>;
  status: string;
};

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function pick<T>(items: T[], index: number): T {
  return items[index % items.length]!;
}

function buildSteps(
  method: string,
  protein: string,
  vegetable: string,
  starch: string,
  safeTemp: string,
): string[] {
  const prep = `Pat the ${protein} dry and season it with salt and pepper.`;
  const base = `Heat a little oil in a heavy pan over medium-high heat.`;
  const veg = `Add the onion, garlic and ${vegetable} and cook until just tender.`;
  const finish = `Serve with the cooked ${starch} and spoon over the pan juices.`;
  const safe = `Cook the ${protein} until ${safeTemp}.`;
  switch (method) {
    case "grilled":
      return [
        prep,
        `Heat a grill or griddle until hot.`,
        `Grill the ${protein} for 4–6 minutes per side.`,
        safe,
        `Rest 5 minutes, then slice.`,
        finish,
      ];
    case "roasted":
      return [
        prep,
        `Heat the oven to 200°C (400°F).`,
        `Toss the ${vegetable} with oil, salt and pepper on a tray.`,
        `Roast the ${protein} and vegetables for 20–30 minutes.`,
        safe,
        finish,
      ];
    case "braised":
      return [
        prep,
        base,
        `Brown the ${protein} on all sides, then set it aside.`,
        veg,
        `Return the ${protein}, add stock, cover and simmer 25–35 minutes.`,
        safe,
        finish,
      ];
    case "stewed":
      return [
        prep,
        base,
        `Brown the ${protein}, then add the onion, garlic and ${vegetable}.`,
        `Add stock and simmer gently for 25–35 minutes.`,
        safe,
        finish,
      ];
    case "stir-fried":
      return [
        prep,
        `Slice the ${protein} thinly and mix with a little oil.`,
        `Heat a wok until very hot.`,
        `Stir-fry the ${protein} for 3–5 minutes, then remove it.`,
        veg,
        `Return the ${protein} and toss with the sauce.`,
        safe,
        finish,
      ];
    case "baked":
      return [
        prep,
        `Heat the oven to 190°C (375°F).`,
        `Put the ${protein} and ${vegetable} in a baking dish.`,
        `Bake for 20–30 minutes.`,
        safe,
        finish,
      ];
    case "steamed":
      return [
        prep,
        `Set up a steamer with simmering water.`,
        `Steam the ${protein} and ${vegetable} for 10–18 minutes.`,
        safe,
        finish,
      ];
    default:
      return [
        prep,
        base,
        `Brown the ${protein}, then add the onion, garlic and ${vegetable}.`,
        `Add the ${starch} and enough stock to cover.`,
        `Cover and simmer for 20–30 minutes.`,
        safe,
        finish,
      ];
  }
}

export function buildRecipeCandidates(count: number): Candidate[] {
  const total =
    CUISINES.length *
    PROTEINS.length *
    VEGETABLES.length *
    STARCHES.length *
    METHODS.length *
    FLAVOURS.length;
  if (count > total) throw new Error(`count must be <= ${total}`);
  const seen = new Set<string>();
  const results: Candidate[] = [];
  let cursor = 0;
  while (results.length < count) {
    // Vary cuisine and protein fastest so early batches are diverse rather than
    // spending millions of iterations in a single cuisine.
    const cuisine = pick(CUISINES, cursor % CUISINES.length);
    const protein = pick(PROTEINS, Math.floor(cursor / CUISINES.length) % PROTEINS.length);
    const vegetable = pick(
      VEGETABLES,
      Math.floor(cursor / (CUISINES.length * PROTEINS.length)) % VEGETABLES.length,
    );
    const starch = pick(
      STARCHES,
      Math.floor(cursor / (CUISINES.length * PROTEINS.length * VEGETABLES.length)) %
        STARCHES.length,
    );
    const method = pick(
      METHODS,
      Math.floor(
        cursor / (CUISINES.length * PROTEINS.length * VEGETABLES.length * STARCHES.length),
      ) % METHODS.length,
    );
    const flavour = pick(
      FLAVOURS,
      Math.floor(
        cursor /
          (CUISINES.length *
            PROTEINS.length *
            VEGETABLES.length *
            STARCHES.length *
            METHODS.length),
      ) % FLAVOURS.length,
    );
    cursor += 1;
    const name = `${cuisine} ${method} ${protein.name} with ${vegetable} and ${starch}`;
    const slug = slugify(name);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const cook = 20 + (cursor % 25);
    const diet = new Set<string>();
    if (protein.vegan) diet.add("vegan");
    if (protein.vegetarian) diet.add("vegetarian");
    diet.add("dairy-free");
    if (!["couscous", "pasta", "bread", "noodles", "barley", "farro"].includes(starch))
      diet.add("gluten-free");
    diet.add("egg-free");
    if (!["peanut and ginger"].includes(flavour)) diet.add("nut-free");
    results.push({
      slug,
      name,
      description: `A ${flavour} ${method} ${protein.name} dish from ${cuisine} cooking, served with ${vegetable} and ${starch}.`,
      cuisine,
      category: "Dinner",
      country: cuisine,
      diet_tags: Array.from(diet),
      meal_type: "dinner",
      prep_time_minutes: 10 + (cursor % 15),
      cook_time_minutes: cook,
      cooking_time_minutes: 10 + (cursor % 15) + cook,
      difficulty: "easy",
      servings: 4,
      calories: 380 + (cursor % 220),
      protein_g: protein.vegan ? 12 + (cursor % 10) : 24 + (cursor % 18),
      carbs_g: 35 + (cursor % 30),
      fat_g: 10 + (cursor % 14),
      ingredients: [
        { name: protein.name, quantity: "500 g" },
        { name: vegetable, quantity: "2 cups, chopped" },
        { name: starch, quantity: "2 cups, cooked" },
        { name: "onion", quantity: "1, chopped" },
        { name: "garlic", quantity: "2 cloves, minced" },
        { name: flavour, quantity: "2 tbsp" },
        { name: "olive oil", quantity: "2 tbsp" },
        { name: "vegetable stock", quantity: "1 cup" },
        { name: "salt", quantity: "to taste" },
        { name: "black pepper", quantity: "to taste" },
      ],
      steps: buildSteps(method, protein.name, vegetable, starch, protein.safeTemp),
      fun_fact: `This is an original MealMate template recipe combining ${cuisine} flavours with ${protein.name} and ${vegetable}.`,
      tips: [
        "Taste and adjust the seasoning before serving.",
        `Cook the ${protein.name} to a safe internal temperature and rest it before slicing.`,
      ],
      created_by: "mealmate-generated",
      rating: null,
      is_premium: false,
      image_url: null,
      image_source: null,
      image_attribution: null,
      provenance: {
        source_type: "generated",
        source_name: "MealMate recipe candidate generator",
        generator: "candidate-matrix-v1",
        generated_at: new Date().toISOString(),
        human_verified: false,
        status: "pending_review",
      },
      status: "pending_review",
    });
  }
  return results;
}

function assignCandidateImages(
  candidates: Candidate[],
  images: FoodiesFeedImage[],
): Map<string, FoodiesFeedImage> {
  const byToken = new Map<string, FoodiesFeedImage[]>();
  for (const image of images) {
    const tokens = new Set(
      `${image.title} ${image.keywords.join(" ")}`
        .toLowerCase()
        .match(/[a-z]+/g)
        ?.filter((token) => token.length > 2) ?? [],
    );
    for (const token of tokens) {
      const list = byToken.get(token) ?? [];
      list.push(image);
      byToken.set(token, list);
    }
  }

  const assigned = new Map<string, FoodiesFeedImage>();
  const used = new Set<string>();
  let fallback = 0;
  for (const candidate of candidates) {
    const preferred = [
      candidate.ingredients[0]?.name,
      candidate.ingredients[1]?.name,
      candidate.cuisine,
    ]
      .filter((value): value is string => Boolean(value))
      .flatMap((value) => value.toLowerCase().match(/[a-z]+/g) ?? []);
    let match: FoodiesFeedImage | undefined;
    for (const token of preferred) {
      match = byToken.get(token)?.find((image) => !used.has(image.page_url));
      if (match) break;
    }
    if (!match) {
      match = images[fallback % images.length];
      fallback += 1;
    }
    if (!match) continue;
    used.add(match.page_url);
    assigned.set(candidate.slug, match);
  }
  return assigned;
}

async function main() {
  const url = (
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_URL ||
    ""
  ).trim();
  if (!url) throw new Error("DATABASE_URL is required");
  const countArg = process.argv.find((arg) => arg.startsWith("--count="));
  const count = Number(countArg?.split("=")[1] ?? 30000);
  if (!Number.isInteger(count) || count < 1) throw new Error("--count must be a positive integer");

  const sql = neon(url);
  await sql`
    create table if not exists public.recipe_candidates (
      slug text primary key,
      name text not null,
      description text,
      cuisine text,
      category text,
      country text,
      diet_tags jsonb not null default '[]'::jsonb,
      meal_type text,
      prep_time_minutes integer,
      cook_time_minutes integer,
      cooking_time_minutes integer,
      difficulty text,
      servings integer,
      calories double precision,
      protein_g double precision,
      carbs_g double precision,
      fat_g double precision,
      ingredients jsonb not null default '[]'::jsonb,
      steps jsonb not null default '[]'::jsonb,
      fun_fact text,
      tips jsonb not null default '[]'::jsonb,
      created_by text,
      rating double precision,
      is_premium boolean not null default false,
      image_url text,
      image_source text,
      image_attribution jsonb,
      provenance jsonb not null default '{}'::jsonb,
      status text not null default 'pending_review',
      created_at timestamptz not null default now()
    )
  `;

  console.log(`Generating ${count.toLocaleString()} candidates...`);
  const candidates = buildRecipeCandidates(count);
  const images = await loadFoodiesFeedImages();
  const assigned = assignCandidateImages(candidates, images);
  for (const candidate of candidates) {
    const match = assigned.get(candidate.slug);
    if (!match) continue;
    candidate.image_url = match.image_url;
    candidate.image_source = "FoodiesFeed";
    candidate.image_attribution = attributionFor(match);
  }

  const batchSize = 250;
  let inserted = 0;
  for (let index = 0; index < candidates.length; index += batchSize) {
    const batch = candidates.slice(index, index + batchSize);
    await sql`
      insert into public.recipe_candidates (
        slug, name, description, cuisine, category, country, diet_tags, meal_type,
        prep_time_minutes, cook_time_minutes, cooking_time_minutes, difficulty, servings,
        calories, protein_g, carbs_g, fat_g, ingredients, steps, fun_fact, tips,
        created_by, rating, is_premium, image_url, image_source, image_attribution,
        provenance, status
      )
      select
        x.slug, x.name, x.description, x.cuisine, x.category, x.country, x.diet_tags, x.meal_type,
        x.prep_time_minutes, x.cook_time_minutes, x.cooking_time_minutes, x.difficulty, x.servings,
        x.calories, x.protein_g, x.carbs_g, x.fat_g, x.ingredients, x.steps, x.fun_fact, x.tips,
        x.created_by, x.rating, x.is_premium, x.image_url, x.image_source, x.image_attribution,
        x.provenance, x.status
      from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as x(
        slug text, name text, description text, cuisine text, category text, country text,
        diet_tags jsonb, meal_type text, prep_time_minutes integer, cook_time_minutes integer,
        cooking_time_minutes integer, difficulty text, servings integer, calories double precision,
        protein_g double precision, carbs_g double precision, fat_g double precision,
        ingredients jsonb, steps jsonb, fun_fact text, tips jsonb, created_by text,
        rating double precision, is_premium boolean, image_url text, image_source text,
        image_attribution jsonb, provenance jsonb, status text
      )
      on conflict (slug) do nothing
    `;
    inserted += batch.length;
    if (index % 2500 === 0)
      console.log(`  staged ${inserted.toLocaleString()}/${count.toLocaleString()}`);
  }

  const [row] = (await sql`
    select count(*)::int as total, count(image_url)::int as with_image
    from public.recipe_candidates
  `) as { total: number; with_image: number }[];
  console.log(`Done. Candidates: ${row?.total ?? 0}, with image: ${row?.with_image ?? 0}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
