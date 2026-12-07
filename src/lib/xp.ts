/** Client-safe XP config: actions, levels and helpers. No server imports. */
import {
  ELITE_XP,
  REWARD_ACHIEVEMENTS,
  REWARD_LEVELS,
  formatPoints,
  rewardLevelFor,
} from "@/lib/rewards";

export const XP_ACTIONS = {
  planned_meal_completed: { points: 25, label: "Completed a planned meal" },
  recipe_cooked: { points: 30, label: "Cooked a recipe" },
  recipe_saved: { points: 10, label: "Saved a recipe" },
  meal_planned: { points: 5, label: "Planned a meal" },
  grocery_list_completed: { points: 40, label: "Completed a grocery list" },
  full_day_tracked: { points: 50, label: "Tracked a full day" },
  weekly_plan_completed: { points: 150, label: "Built a weekly plan" },
  streak_7: { points: 200, label: "7-day streak" },
  weekly_challenge: { points: 250, label: "Weekly challenge" },
  monthly_challenge: { points: 750, label: "Monthly challenge" },
  daily_challenge: { points: 50, label: "Daily challenge" },
  collection_created: { points: 20, label: "Created a recipe collection" },
  premium_purchase: { points: 500, label: "Went Premium" },
  achievement_unlocked: { points: 0, label: "Achievement unlocked" },
  level_up: { points: 0, label: "Level up" },
} as const;

export type XpAction = keyof typeof XP_ACTIONS;

export const LEVELS = REWARD_LEVELS;
export { ELITE_XP };
export const ACHIEVEMENTS = REWARD_ACHIEVEMENTS;

export type AchievementCode = (typeof ACHIEVEMENTS)[number]["code"];

export function levelFor(totalXp: number) {
  return rewardLevelFor(totalXp);
}

export function formatXp(n: number) {
  return formatPoints(n);
}
