const AMBER_PILL =
  "border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300";
const EMERALD_PILL =
  "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300";
const ROSE_PILL =
  "border-stone-300 bg-stone-100 text-stone-800 dark:border-stone-700/60 dark:bg-stone-900/60 dark:text-stone-200";
const ORANGE_PILL =
  "border-orange-200 bg-orange-100 text-orange-800 dark:border-orange-800/60 dark:bg-orange-950/60 dark:text-orange-300";
const VIOLET_PILL =
  "border-teal-200 bg-teal-100 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/60 dark:text-teal-300";
const OLIVE_PILL =
  "border-lime-200 bg-lime-100 text-lime-900 dark:border-lime-800/60 dark:bg-lime-950/60 dark:text-lime-300";

export function mealTagPillClass(tag: string): string {
  const key = tag.trim().toLowerCase();
  if (key.includes("breakfast") || key.includes("brunch")) return AMBER_PILL;
  if (
    key.includes("protein") ||
    key.includes("vegan") ||
    key.includes("vegetarian") ||
    key.includes("healthy")
  ) {
    return EMERALD_PILL;
  }
  if (
    key.includes("quick") ||
    key.includes("15") ||
    key.includes("snack") ||
    key.includes("fast")
  ) {
    return ROSE_PILL;
  }
  if (key.includes("dinner") || key.includes("south african") || key.includes("lunch")) {
    return ORANGE_PILL;
  }
  if (key.includes("dessert") || key.includes("drink") || key.includes("low carb")) {
    return VIOLET_PILL;
  }
  if (key.includes("gluten")) return OLIVE_PILL;
  return "border-border bg-secondary text-secondary-foreground";
}

const RECIPE_PALETTES = [
  {
    bg: "from-primary/10 via-primary/5 to-accent/60",
    border: "border-primary/25",
    badge: "bg-primary/10 text-primary border-primary/25",
    accent: "bg-primary",
  },
  {
    bg: "from-accent/70 via-card to-secondary",
    border: "border-border/80",
    badge: "bg-secondary text-secondary-foreground border-border",
    accent: "bg-accent",
  },
  {
    bg: "from-secondary/80 via-card to-primary/10",
    border: "border-primary/15",
    badge: "bg-primary/10 text-primary border-primary/20",
    accent: "bg-primary/70",
  },
  {
    bg: "from-muted/80 via-card to-accent/50",
    border: "border-border",
    badge: "bg-muted text-foreground border-border",
    accent: "bg-muted-foreground",
  },
  {
    bg: "from-primary/5 via-accent/40 to-secondary",
    border: "border-accent-foreground/15",
    badge: "bg-accent text-accent-foreground border-accent-foreground/20",
    accent: "bg-accent-foreground",
  },
  {
    bg: "from-secondary via-card to-primary/10",
    border: "border-primary/20",
    badge: "bg-primary/10 text-primary border-primary/25",
    accent: "bg-primary",
  },
];

export function getRecipeUniqueTheme(seed: string = "") {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % RECIPE_PALETTES.length;
  return RECIPE_PALETTES[index]!;
}
