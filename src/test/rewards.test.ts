import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_CATEGORIES,
  REWARD_ACHIEVEMENTS,
  REWARD_CHALLENGES,
  REWARD_LEVELS,
  achievementProgress,
  emptyRewardMetrics,
  formatPoints,
  getClientTimeZone,
  metricValue,
  rewardLevelFor,
} from "@/lib/rewards";

describe("Rewards domain", () => {
  it("defines the five premium reward levels in order", () => {
    expect(REWARD_LEVELS.map((level) => level.name)).toEqual([
      "Bronze",
      "Silver",
      "Gold",
      "Platinum",
      "Diamond",
    ]);
    expect(rewardLevelFor(0).name).toBe("Bronze");
    expect(rewardLevelFor(999).name).toBe("Bronze");
    expect(rewardLevelFor(1000).name).toBe("Silver");
    expect(rewardLevelFor(3000).name).toBe("Gold");
    expect(rewardLevelFor(7000).name).toBe("Platinum");
    expect(rewardLevelFor(15000).name).toBe("Diamond");
    expect(rewardLevelFor(15000).progressPercent).toBe(100);
  });

  it("contains a complete, unique achievement collection", () => {
    const codes = REWARD_ACHIEVEMENTS.map((achievement) => achievement.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(REWARD_ACHIEVEMENTS.length).toBeGreaterThanOrEqual(25);
    for (const category of ACHIEVEMENT_CATEGORIES) {
      expect(REWARD_ACHIEVEMENTS.some((achievement) => achievement.category === category.id)).toBe(
        true,
      );
    }
    for (const achievement of REWARD_ACHIEVEMENTS) {
      expect(achievement.title.length).toBeGreaterThan(2);
      expect(achievement.description.length).toBeGreaterThan(5);
      expect(achievement.target).toBeGreaterThan(0);
      expect(achievement.points).toBeGreaterThanOrEqual(0);
    }
  });

  it("computes achievement progress without unlocking early", () => {
    const firstDish = REWARD_ACHIEVEMENTS.find((achievement) => achievement.code === "cook_1")!;
    const metrics = emptyRewardMetrics();
    expect(achievementProgress(firstDish, metrics).percent).toBe(0);
    metrics.uniqueRecipes = 1;
    expect(achievementProgress(firstDish, metrics).unlocked).toBe(true);
    expect(achievementProgress(firstDish, metrics).percent).toBe(100);
    expect(metricValue(metrics, "unique_recipes")).toBe(1);
  });

  it("defines real daily and weekly challenges", () => {
    expect(REWARD_CHALLENGES.some((challenge) => challenge.kind === "daily")).toBe(true);
    expect(REWARD_CHALLENGES.some((challenge) => challenge.kind === "weekly")).toBe(true);
    for (const challenge of REWARD_CHALLENGES) {
      expect(challenge.goal).toBeGreaterThan(0);
      expect(challenge.points).toBeGreaterThan(0);
      expect(challenge.action.length).toBeGreaterThan(3);
    }
  });

  it("formats points and resolves a client timezone", () => {
    expect(formatPoints(0)).toBe("0");
    expect(formatPoints(1000)).toBe("1K");
    expect(formatPoints(1250)).toBe("1.3K");
    expect(typeof getClientTimeZone()).toBe("string");
  });
});
