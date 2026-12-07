import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/lib/firebase-auth-middleware";

const timeZoneSchema = z.string().min(1).max(64).optional();

/**
 * Client-facing XP surface. xp.server.ts owns the service-role client
 * (xp_events is write-locked for end users by RLS, so XP writes must
 * go through the server).
 */
export const getGamification = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) => z.object({ timeZone: timeZoneSchema }).optional().parse(v) ?? {})
  .handler(async ({ data, context }) => {
    const { fetchGamification } = await import("@/lib/xp.server");
    return fetchGamification(context.userId, data.timeZone);
  });

/**
 * Actions a client is allowed to self-report. premium_purchase is only
 * awarded by the billing webhook, never from the browser. refKey scopes
 * each award to a day (or the entity) so it can't be farmed by spamming.
 */
const CLIENT_ACTIONS = [
  "recipe_cooked",
  "recipe_saved",
  "meal_planned",
  "planned_meal_completed",
  "grocery_list_completed",
  "weekly_plan_completed",
  "collection_created",
] as const;

export const awardXp = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        action: z.enum(CLIENT_ACTIONS),
        entityId: z.string().max(120).optional(),
        timeZone: timeZoneSchema,
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const { awardXpFor, dayKey, validateClientXpAction } = await import("@/lib/xp.server");
    await validateClientXpAction(context.userId, data.action, data.entityId);
    const refKey = data.entityId
      ? `${data.entityId}:${dayKey(new Date(), data.timeZone)}`
      : `${context.userId}:${dayKey(new Date(), data.timeZone)}`;
    return awardXpFor(context.userId, data.action, refKey, {}, data.timeZone);
  });

export const unlockStatusAchievement = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        code: z.enum(["kitchen_explorer", "recipe_collector", "grocery_5"]),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const { unlockMilestoneAchievement } = await import("@/lib/xp.server");
    await unlockMilestoneAchievement(context.userId, data.code);
    return { ok: true as const };
  });

export const getRewardsHistory = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .validator(
    (v: unknown) =>
      z
        .object({
          limit: z.number().int().min(1).max(100).optional(),
          offset: z.number().int().min(0).optional(),
        })
        .optional()
        .parse(v) ?? {},
  )
  .handler(async ({ data, context }) => {
    const { fetchRewardsHistory } = await import("@/lib/xp.server");
    return fetchRewardsHistory(context.userId, data);
  });

export const recordAchievementShare = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        code: z.string().min(1).max(80),
        channel: z.string().min(1).max(40),
        size: z.string().min(1).max(40),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const { recordAchievementShare: record } = await import("@/lib/xp.server");
    return record(context.userId, data);
  });

export const claimElite = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { claimEliteRewardFor } = await import("@/lib/xp.server");
    return claimEliteRewardFor(context.userId);
  });
