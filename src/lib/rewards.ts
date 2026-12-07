/** Client-safe rewards domain: levels, achievements, challenges and progress helpers. */

export type RewardLevelId = "bronze" | "silver" | "gold" | "platinum" | "diamond";

export type RewardLevel = {
  id: RewardLevelId;
  min: number;
  name: string;
  label: string;
  emoji: string;
  color: string;
  softColor: string;
  ink: string;
};

export const REWARD_LEVELS: readonly RewardLevel[] = [
  {
    id: "bronze",
    min: 0,
    name: "Bronze",
    label: "Beginner",
    emoji: "🥉",
    color: "#a9663f",
    softColor: "#f3dfd2",
    ink: "#4b2a1a",
  },
  {
    id: "silver",
    min: 1000,
    name: "Silver",
    label: "Growing Cook",
    emoji: "🥈",
    color: "#66727a",
    softColor: "#e4e9eb",
    ink: "#273238",
  },
  {
    id: "gold",
    min: 3000,
    name: "Gold",
    label: "Skilled Cook",
    emoji: "🥇",
    color: "#b47a24",
    softColor: "#f8e9c7",
    ink: "#4a300d",
  },
  {
    id: "platinum",
    min: 7000,
    name: "Platinum",
    label: "Master Chef",
    emoji: "💎",
    color: "#39706a",
    softColor: "#dcefeb",
    ink: "#173b37",
  },
  {
    id: "diamond",
    min: 15000,
    name: "Diamond",
    label: "MealMate Legend",
    emoji: "👑",
    color: "#3d5f86",
    softColor: "#dce8f5",
    ink: "#17324f",
  },
] as const;

export const ELITE_XP = 50000;

export type RewardLevelState = RewardLevel & {
  index: number;
  level: number;
  currentMin: number;
  nextMin: number | null;
  nextName: string | null;
  nextLabel: string | null;
  progress: number;
  xpToNext: number;
  progressPercent: number;
};

export function rewardLevelFor(totalXp: number): RewardLevelState {
  const safeTotal = Math.max(0, Math.floor(Number(totalXp) || 0));
  let index = 0;
  for (let i = 0; i < REWARD_LEVELS.length; i += 1) {
    if (safeTotal >= REWARD_LEVELS[i]!.min) index = i;
  }
  const current = REWARD_LEVELS[index]!;
  const next = REWARD_LEVELS[index + 1] ?? null;
  const span = next ? next.min - current.min : 1;
  const into = safeTotal - current.min;
  const progress = next ? Math.min(1, into / span) : 1;
  return {
    ...current,
    index,
    level: index + 1,
    currentMin: current.min,
    nextMin: next?.min ?? null,
    nextName: next?.name ?? null,
    nextLabel: next?.label ?? null,
    progress,
    xpToNext: next ? Math.max(0, next.min - safeTotal) : 0,
    progressPercent: Math.round(progress * 100),
  };
}

export type AchievementCategory =
  "cooking" | "discovery" | "consistency" | "planning" | "savings" | "special";

export type AchievementMetric =
  | "recipes_cooked"
  | "unique_recipes"
  | "cuisines"
  | "saved_recipes"
  | "streak"
  | "longest_streak"
  | "plans_completed"
  | "grocery_lists"
  | "budget_plans"
  | "pantry_items"
  | "weekend_cooks"
  | "breakfast_cooks"
  | "dessert_cooks"
  | "south_african_cooks"
  | "early_supporter"
  | "xp";

export type RewardAchievement = {
  code: string;
  title: string;
  description: string;
  category: AchievementCategory;
  metric: AchievementMetric;
  target: number;
  points: number;
  emoji: string;
  tier: "bronze" | "silver" | "gold" | "platinum" | "diamond";
  /** Some legacy status badges are awarded by an explicit app action. */
  explicit?: boolean;
};

export const ACHIEVEMENT_CATEGORIES: readonly {
  id: AchievementCategory;
  label: string;
  emoji: string;
}[] = [
  { id: "cooking", label: "Cooking", emoji: "🍳" },
  { id: "discovery", label: "Discovery", emoji: "🌍" },
  { id: "consistency", label: "Consistency", emoji: "🔥" },
  { id: "planning", label: "Meal planning", emoji: "🗓️" },
  { id: "savings", label: "Smart savings", emoji: "💰" },
  { id: "special", label: "Special", emoji: "✨" },
] as const;

export const REWARD_ACHIEVEMENTS: readonly RewardAchievement[] = [
  // Cooking
  {
    code: "cook_1",
    title: "First Dish",
    description: "Cook your first recipe with MealMate.",
    category: "cooking",
    metric: "unique_recipes",
    target: 1,
    points: 100,
    emoji: "🍲",
    tier: "bronze",
  },
  {
    code: "cook_5",
    title: "Getting Started",
    description: "Cook 5 different recipes.",
    category: "cooking",
    metric: "unique_recipes",
    target: 5,
    points: 150,
    emoji: "🥘",
    tier: "silver",
  },
  {
    code: "cook_25",
    title: "Home Chef",
    description: "Cook 25 different recipes.",
    category: "cooking",
    metric: "unique_recipes",
    target: 25,
    points: 300,
    emoji: "👩‍🍳",
    tier: "gold",
  },
  {
    code: "cook_100",
    title: "Kitchen Legend",
    description: "Cook 100 different recipes.",
    category: "cooking",
    metric: "unique_recipes",
    target: 100,
    points: 750,
    emoji: "🏆",
    tier: "platinum",
  },
  {
    code: "cook_250",
    title: "Master Cook",
    description: "Cook 250 different recipes.",
    category: "cooking",
    metric: "unique_recipes",
    target: 250,
    points: 1500,
    emoji: "👑",
    tier: "diamond",
  },

  // Discovery
  {
    code: "food_explorer",
    title: "Food Explorer",
    description: "Cook recipes from 5 different cuisines.",
    category: "discovery",
    metric: "cuisines",
    target: 5,
    points: 200,
    emoji: "🧭",
    tier: "silver",
  },
  {
    code: "around_the_world",
    title: "Around the World",
    description: "Cook recipes from 10 different cuisines.",
    category: "discovery",
    metric: "cuisines",
    target: 10,
    points: 400,
    emoji: "🌍",
    tier: "gold",
  },
  {
    code: "recipe_collector",
    title: "Recipe Collector",
    description: "Save 25 recipes to your cookbook.",
    category: "discovery",
    metric: "saved_recipes",
    target: 25,
    points: 250,
    emoji: "📚",
    tier: "silver",
  },
  {
    code: "adventurer",
    title: "The Adventurer",
    description: "Try 20 recipes you have never cooked before.",
    category: "discovery",
    metric: "unique_recipes",
    target: 20,
    points: 300,
    emoji: "🧑‍🚀",
    tier: "gold",
  },

  // Consistency
  {
    code: "first_streak",
    title: "First Streak",
    description: "Cook on 3 days in a row.",
    category: "consistency",
    metric: "streak",
    target: 3,
    points: 100,
    emoji: "🔥",
    tier: "bronze",
  },
  {
    code: "streak_7",
    title: "One Week Strong",
    description: "Keep a 7-day cooking streak.",
    category: "consistency",
    metric: "streak",
    target: 7,
    points: 250,
    emoji: "⚡",
    tier: "silver",
  },
  {
    code: "streak_14",
    title: "Two Weeks Strong",
    description: "Keep a 14-day cooking streak.",
    category: "consistency",
    metric: "streak",
    target: 14,
    points: 400,
    emoji: "💪",
    tier: "gold",
  },
  {
    code: "streak_30",
    title: "Monthly Chef",
    description: "Keep a 30-day cooking streak.",
    category: "consistency",
    metric: "streak",
    target: 30,
    points: 800,
    emoji: "📅",
    tier: "platinum",
  },

  // Planning
  {
    code: "plan_1",
    title: "Planner Beginner",
    description: "Complete your first weekly meal plan.",
    category: "planning",
    metric: "plans_completed",
    target: 1,
    points: 100,
    emoji: "🗓️",
    tier: "bronze",
  },
  {
    code: "plan_5",
    title: "Organised Chef",
    description: "Complete 5 weekly meal plans.",
    category: "planning",
    metric: "plans_completed",
    target: 5,
    points: 250,
    emoji: "📋",
    tier: "silver",
  },
  {
    code: "plan_20",
    title: "Planning Pro",
    description: "Complete 20 weekly meal plans.",
    category: "planning",
    metric: "plans_completed",
    target: 20,
    points: 600,
    emoji: "🧠",
    tier: "gold",
  },

  // Smart savings
  {
    code: "grocery_10",
    title: "Grocery Guru",
    description: "Complete 10 grocery lists from your meal plans.",
    category: "planning",
    metric: "grocery_lists",
    target: 10,
    points: 300,
    emoji: "🧾",
    tier: "gold",
  },
  {
    code: "smart_shopper",
    title: "Smart Shopper",
    description: "Complete a budget-friendly meal plan.",
    category: "savings",
    metric: "budget_plans",
    target: 1,
    points: 150,
    emoji: "🛒",
    tier: "silver",
  },
  {
    code: "waste_warrior",
    title: "Waste Warrior",
    description: "Keep your pantry stocked so good food does not go to waste.",
    category: "savings",
    metric: "pantry_items",
    target: 5,
    points: 250,
    emoji: "♻️",
    tier: "gold",
  },
  {
    code: "money_saver",
    title: "Money Saver",
    description: "Plan meals with your weekly budget in mind.",
    category: "savings",
    metric: "budget_plans",
    target: 1,
    points: 500,
    emoji: "💸",
    tier: "platinum",
  },

  // Special
  {
    code: "early_supporter",
    title: "Early Supporter",
    description: "Joined MealMate during its founding season.",
    category: "special",
    metric: "early_supporter",
    target: 1,
    points: 100,
    emoji: "🌱",
    tier: "bronze",
  },
  {
    code: "weekend_chef",
    title: "Weekend Chef",
    description: "Cook 5 meals on weekends.",
    category: "special",
    metric: "weekend_cooks",
    target: 5,
    points: 200,
    emoji: "🌤️",
    tier: "silver",
  },
  {
    code: "breakfast_champion",
    title: "Breakfast Champion",
    description: "Complete 5 breakfast meals.",
    category: "special",
    metric: "breakfast_cooks",
    target: 5,
    points: 200,
    emoji: "🍳",
    tier: "silver",
  },
  {
    code: "dessert_lover",
    title: "Dessert Lover",
    description: "Cook 5 dessert recipes.",
    category: "special",
    metric: "dessert_cooks",
    target: 5,
    points: 200,
    emoji: "🍰",
    tier: "gold",
  },
  {
    code: "sa_food_explorer",
    title: "South African Food Explorer",
    description: "Cook 5 South African dishes.",
    category: "special",
    metric: "south_african_cooks",
    target: 5,
    points: 300,
    emoji: "🇿🇦",
    tier: "gold",
  },

  // Legacy milestone badges kept visible for existing users.
  {
    code: "first_xp",
    title: "First Bite",
    description: "Earn your first reward points.",
    category: "special",
    metric: "xp",
    target: 1,
    points: 0,
    emoji: "✨",
    tier: "bronze",
    explicit: true,
  },
  {
    code: "kitchen_explorer",
    title: "Kitchen Explorer",
    description: "Explore your first recipe discovery.",
    category: "discovery",
    metric: "xp",
    target: 1,
    points: 0,
    emoji: "🔎",
    tier: "bronze",
    explicit: true,
  },
  {
    code: "grocery_5",
    title: "Stock Keeper",
    description: "Finish 5 grocery lists.",
    category: "planning",
    metric: "grocery_lists",
    target: 5,
    points: 0,
    emoji: "🧺",
    tier: "silver",
  },
  {
    code: "level_explorer",
    title: "Silver Climber",
    description: "Reach the Silver level.",
    category: "special",
    metric: "xp",
    target: 1000,
    points: 0,
    emoji: "🥈",
    tier: "silver",
  },
  {
    code: "level_home_chef",
    title: "Gold Climber",
    description: "Reach the Gold level.",
    category: "special",
    metric: "xp",
    target: 3000,
    points: 0,
    emoji: "🥇",
    tier: "gold",
  },
  {
    code: "level_mealmaster",
    title: "Platinum Climber",
    description: "Reach the Platinum level.",
    category: "special",
    metric: "xp",
    target: 7000,
    points: 0,
    emoji: "💎",
    tier: "platinum",
  },
  {
    code: "level_elite",
    title: "Diamond Legend",
    description: "Reach the Diamond level.",
    category: "special",
    metric: "xp",
    target: 15000,
    points: 0,
    emoji: "👑",
    tier: "diamond",
  },
] as const;

export type AchievementCode = (typeof REWARD_ACHIEVEMENTS)[number]["code"];

export type RewardMetrics = {
  recipesCooked: number;
  uniqueRecipes: number;
  cuisines: number;
  savedRecipes: number;
  currentStreak: number;
  longestStreak: number;
  plansCompleted: number;
  groceryLists: number;
  budgetPlans: number;
  pantryItems: number;
  weekendCooks: number;
  breakfastCooks: number;
  dessertCooks: number;
  southAfricanCooks: number;
  earlySupporter: number;
  totalXp: number;
};

export function emptyRewardMetrics(): RewardMetrics {
  return {
    recipesCooked: 0,
    uniqueRecipes: 0,
    cuisines: 0,
    savedRecipes: 0,
    currentStreak: 0,
    longestStreak: 0,
    plansCompleted: 0,
    groceryLists: 0,
    budgetPlans: 0,
    pantryItems: 0,
    weekendCooks: 0,
    breakfastCooks: 0,
    dessertCooks: 0,
    southAfricanCooks: 0,
    earlySupporter: 0,
    totalXp: 0,
  };
}

export function metricValue(metrics: RewardMetrics, metric: AchievementMetric): number {
  switch (metric) {
    case "recipes_cooked":
      return metrics.recipesCooked;
    case "unique_recipes":
      return metrics.uniqueRecipes;
    case "cuisines":
      return metrics.cuisines;
    case "saved_recipes":
      return metrics.savedRecipes;
    case "streak":
      return metrics.currentStreak;
    case "longest_streak":
      return metrics.longestStreak;
    case "plans_completed":
      return metrics.plansCompleted;
    case "grocery_lists":
      return metrics.groceryLists;
    case "budget_plans":
      return metrics.budgetPlans;
    case "pantry_items":
      return metrics.pantryItems;
    case "weekend_cooks":
      return metrics.weekendCooks;
    case "breakfast_cooks":
      return metrics.breakfastCooks;
    case "dessert_cooks":
      return metrics.dessertCooks;
    case "south_african_cooks":
      return metrics.southAfricanCooks;
    case "early_supporter":
      return metrics.earlySupporter;
    case "xp":
      return metrics.totalXp;
    default:
      return 0;
  }
}

export function achievementProgress(
  achievement: RewardAchievement,
  metrics: RewardMetrics,
  unlockedAt?: string | null,
) {
  const value = Math.max(0, metricValue(metrics, achievement.metric));
  const target = Math.max(1, achievement.target);
  const percent = Math.min(100, Math.round((value / target) * 100));
  return {
    value: Math.min(value, target),
    rawValue: value,
    target,
    percent,
    unlocked: Boolean(unlockedAt) || (!achievement.explicit && value >= target),
    remaining: Math.max(0, target - value),
  };
}

export type RewardChallengeKind = "daily" | "weekly";

export type RewardChallengeDefinition = {
  code: string;
  title: string;
  description: string;
  kind: RewardChallengeKind;
  action: string;
  goal: number;
  points: number;
  emoji: string;
};

export const REWARD_CHALLENGES: readonly RewardChallengeDefinition[] = [
  {
    code: "daily_cook_one",
    title: "Cook one meal",
    description: "Complete a recipe today.",
    kind: "daily",
    action: "recipe_cooked",
    goal: 1,
    points: 30,
    emoji: "🍳",
  },
  {
    code: "daily_save_one",
    title: "Save a recipe",
    description: "Add one recipe to your cookbook today.",
    kind: "daily",
    action: "recipe_saved",
    goal: 1,
    points: 20,
    emoji: "🔖",
  },
  {
    code: "daily_planned_meal",
    title: "Finish a planned meal",
    description: "Tick off one meal from your plan today.",
    kind: "daily",
    action: "planned_meal_completed",
    goal: 1,
    points: 30,
    emoji: "✅",
  },
  {
    code: "weekly_cook_five",
    title: "Cook 5 recipes",
    description: "Complete five home-cooked meals this week.",
    kind: "weekly",
    action: "recipe_cooked",
    goal: 5,
    points: 150,
    emoji: "🥘",
  },
  {
    code: "weekly_save_three",
    title: "Build your cookbook",
    description: "Save three recipes this week.",
    kind: "weekly",
    action: "recipe_saved",
    goal: 3,
    points: 80,
    emoji: "📚",
  },
  {
    code: "weekly_plan",
    title: "Plan your week",
    description: "Build a weekly meal plan.",
    kind: "weekly",
    action: "weekly_plan_completed",
    goal: 1,
    points: 150,
    emoji: "🗓️",
  },
  {
    code: "weekly_planned_meals",
    title: "Finish your plan",
    description: "Complete three planned meals this week.",
    kind: "weekly",
    action: "planned_meal_completed",
    goal: 3,
    points: 120,
    emoji: "🎯",
  },
] as const;

export function rewardTierForLevel(level: RewardLevelState): RewardAchievement["tier"] {
  return level.id;
}

export function formatPoints(n: number) {
  const value = Math.max(0, Math.round(Number(n) || 0));
  return value >= 1000 ? `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}K` : String(value);
}

export function formatRewardDate(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export function localDateKey(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: getClientTimeZone(),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${value("year")}-${value("month")}-${value("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Client-side timezone, used for correct daily and weekly reset boundaries. */
export function getClientTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
