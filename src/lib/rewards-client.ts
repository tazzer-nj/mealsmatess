import { awardXp } from "@/lib/xp.functions";
import { getClientTimeZone, type RewardAchievement } from "@/lib/rewards";

export const ACHIEVEMENT_UNLOCKED_EVENT = "mealmate:achievement-unlocked";

export type AchievementUnlockedDetail = {
  achievements: RewardAchievement[];
  totalXp?: number;
  levelName?: string;
};

export function celebrateAchievements(detail: AchievementUnlockedDetail) {
  if (typeof window === "undefined" || detail.achievements.length === 0) return;
  window.dispatchEvent(
    new CustomEvent<AchievementUnlockedDetail>(ACHIEVEMENT_UNLOCKED_EVENT, { detail }),
  );
}

export async function awardXpWithCelebration(input: {
  data: {
    action:
      | "recipe_cooked"
      | "recipe_saved"
      | "meal_planned"
      | "planned_meal_completed"
      | "grocery_list_completed"
      | "weekly_plan_completed"
      | "collection_created";
    entityId?: string;
  };
}) {
  const result = await awardXp({
    data: { ...input.data, timeZone: getClientTimeZone() },
  });
  const newAchievements = (result.newAchievements ?? []) as RewardAchievement[];
  if (newAchievements.length > 0) {
    celebrateAchievements({
      achievements: newAchievements,
      totalXp: result.totalXp,
      levelName: result.level?.name,
    });
  }
  return result;
}
