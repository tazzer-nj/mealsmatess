import { createHash } from "node:crypto";
import { firebaseAdmin, incrementUserStats } from "@/server/firebase-admin";
import { ACHIEVEMENTS, ELITE_XP, XP_ACTIONS, levelFor, type XpAction } from "@/lib/xp";
import {
  REWARD_ACHIEVEMENTS,
  REWARD_CHALLENGES,
  achievementProgress,
  metricValue,
  type RewardAchievement,
  type RewardChallengeKind,
  type RewardMetrics,
} from "@/lib/rewards";

type EventRow = {
  id: string;
  action: string;
  points: number;
  created_at: string;
  dedupe_key?: string | null;
  metadata?: Record<string, unknown> | null;
};

const DEFAULT_TIME_ZONE = "Africa/Johannesburg";

function safeTimeZone(timeZone?: string | null) {
  const value = timeZone?.trim();
  if (!value) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value }).format(new Date());
    return value;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(value("year")),
    month: Number(value("month")),
    day: Number(value("day")),
    weekday: value("weekday"),
  };
}

/** Local day key, e.g. 2026-08-23 in the user's timezone. */
export function dayKey(d = new Date(), timeZone?: string | null) {
  const tz = safeTimeZone(timeZone);
  const { year, month, day } = zonedParts(d, tz);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** ISO-ish week key, e.g. 2026-W34, based on the user's local date. */
export function weekKey(d = new Date(), timeZone?: string | null) {
  const tz = safeTimeZone(timeZone);
  const { year, month, day } = zonedParts(d, tz);
  const t = new Date(Date.UTC(year, month - 1, day));
  const weekday = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function monthKey(d = new Date(), timeZone?: string | null) {
  const tz = safeTimeZone(timeZone);
  const { year, month } = zonedParts(d, tz);
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function previousDayKey(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, date!));
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function eventDayKey(event: EventRow, timeZone?: string | null) {
  const date = new Date(event.created_at);
  return Number.isNaN(date.getTime()) ? "" : dayKey(date, timeZone);
}

function uniqueRecipeId(event: EventRow): string | null {
  const metadataId = event.metadata?.["recipeId"];
  if (typeof metadataId === "string" && metadataId.trim()) return metadataId.trim();
  const key = event.dedupe_key ?? "";
  const prefix = "recipe_cooked:";
  if (!key.startsWith(prefix)) return null;
  const remainder = key.slice(prefix.length);
  const id = remainder.split(":")[0]?.trim();
  return id || null;
}

type RewardPointConfig = Partial<Record<XpAction, number>>;
let pointConfigCache: { value: RewardPointConfig; loadedAt: number } | null = null;

async function loadPointConfig(): Promise<RewardPointConfig> {
  if (pointConfigCache && Date.now() - pointConfigCache.loadedAt < 5 * 60_000) {
    return pointConfigCache.value;
  }
  let value: RewardPointConfig = {};
  try {
    const { data } = await firebaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "reward_points")
      .maybeSingle();
    const raw = (data as { value?: unknown } | null)?.value;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      value = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>)
          .filter(([key, points]) => key in XP_ACTIONS && Number.isFinite(Number(points)))
          .map(([key, points]) => [key, Math.max(0, Math.round(Number(points)))]),
      ) as RewardPointConfig;
    }
  } catch {
    value = {};
  }
  pointConfigCache = { value, loadedAt: Date.now() };
  return value;
}

async function pointsForAction(action: XpAction) {
  const config = await loadPointConfig();
  return config[action] ?? XP_ACTIONS[action]?.points ?? 0;
}

async function insertXpPoints(
  userId: string,
  action: XpAction,
  dedupeKey: string,
  points: number,
  metadata: Record<string, unknown> = {},
) {
  const { data: existingRows } = await firebaseAdmin
    .from("xp_events")
    .select("id")
    .eq("dedupe_key", dedupeKey)
    .limit(1);
  if (Array.isArray(existingRows) && existingRows.length > 0) return false;

  const id = createHash("sha256").update(`${userId}:${dedupeKey}`).digest("hex").slice(0, 40);
  const { error } = await firebaseAdmin.from("xp_events").insert({
    id,
    user_id: userId,
    action,
    points,
    dedupe_key: dedupeKey,
    metadata: metadata as never,
    created_at: new Date().toISOString(),
  });
  const code = error && "code" in error ? error.code : undefined;
  if (error && code !== "23505" && !/already exists|ALREADY_EXISTS/i.test(error.message)) {
    throw new Error(error.message);
  }
  if (error) return false;
  if (points !== 0) await incrementUserStats(userId, { total_xp: points });
  return true;
}

async function insertXp(
  userId: string,
  action: XpAction,
  dedupeKey: string,
  metadata: Record<string, unknown> = {},
) {
  const points = await pointsForAction(action);
  const awarded = await insertXpPoints(userId, action, dedupeKey, points, metadata);
  return { awarded, points };
}

async function loadEvents(userId: string) {
  const { data } = await firebaseAdmin
    .from("xp_events")
    .select("id,action,points,created_at,dedupe_key,metadata")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(10000);
  return (data ?? []) as EventRow[];
}

function totalXpFromEvents(events: EventRow[]) {
  return events.reduce((sum, event) => sum + Math.max(0, Number(event.points) || 0), 0);
}

async function syncStatsTotal(
  userId: string,
  totalXp: number,
  values: Record<string, unknown> = {},
) {
  await firebaseAdmin
    .from("user_stats")
    .upsert(
      { user_id: userId, total_xp: totalXp, updated_at: new Date().toISOString(), ...values },
      { onConflict: "user_id" },
    );
}

async function unlock(userId: string, code: string) {
  const { data: existingRows } = await firebaseAdmin
    .from("user_achievements")
    .select("id")
    .eq("user_id", userId)
    .eq("code", code)
    .limit(1);
  if (Array.isArray(existingRows) && existingRows.length > 0) return;
  await firebaseAdmin
    .from("user_achievements")
    .upsert(
      { user_id: userId, code, unlocked_at: new Date().toISOString() },
      { onConflict: "user_id,code" },
    );
}

function explicitAchievement(code: string) {
  return REWARD_ACHIEVEMENTS.find((achievement) => achievement.code === code)?.explicit === true;
}

async function syncLevelAchievements(userId: string, totalXp: number) {
  const map: [number, string][] = [
    [1, "first_xp"],
    [1000, "level_explorer"],
    [3000, "level_home_chef"],
    [7000, "level_mealmaster"],
    [15000, "level_elite"],
  ];
  for (const [min, code] of map) {
    if (totalXp >= min) await unlock(userId, code);
  }
}

/** Update the daily streak; only completed cooking actions call this. */
export async function touchStreak(userId: string, timeZone?: string | null) {
  const tz = safeTimeZone(timeZone);
  const today = dayKey(new Date(), tz);
  const { data: stats } = await firebaseAdmin
    .from("user_stats")
    .select("current_streak,longest_streak,last_active_date")
    .eq("user_id", userId)
    .maybeSingle();

  if (stats?.last_active_date === today) return stats.current_streak ?? 0;

  const yesterday = previousDayKey(today);
  const next = stats?.last_active_date === yesterday ? (stats.current_streak ?? 0) + 1 : 1;
  const longest = Math.max(next, stats?.longest_streak ?? 0);

  await firebaseAdmin.from("user_stats").upsert(
    {
      user_id: userId,
      current_streak: next,
      longest_streak: longest,
      last_active_date: today,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (next >= 7) await unlock(userId, "streak_7");
  if (next >= 30) await unlock(userId, "streak_30");
  if (next > 0 && next % 7 === 0) {
    await insertXp(userId, "streak_7", `streak:${userId}:${next}`, { streak: next });
  }
  return next;
}

let lastChallengeSync = 0;

let challengeSyncPromise: Promise<void> | null = null;

async function ensureChallenges() {
  if (Date.now() - lastChallengeSync < 5 * 60_000) return;
  if (challengeSyncPromise) return challengeSyncPromise;
  challengeSyncPromise = (async () => {
    const updatedAt = new Date().toISOString();
    await Promise.all(
      REWARD_CHALLENGES.map((challenge) =>
        firebaseAdmin.from("challenges").upsert(
          {
            code: challenge.code,
            title: challenge.title,
            description: challenge.description,
            kind: challenge.kind,
            action: challenge.action,
            goal: challenge.goal,
            xp_reward: challenge.points,
            emoji: challenge.emoji,
            is_active: true,
            updated_at: updatedAt,
          },
          { onConflict: "code" },
        ),
      ),
    );
    lastChallengeSync = Date.now();
  })().finally(() => {
    challengeSyncPromise = null;
  });
  return challengeSyncPromise;
}

function periodFor(kind: RewardChallengeKind, timeZone?: string | null) {
  return kind === "daily" ? dayKey(new Date(), timeZone) : weekKey(new Date(), timeZone);
}

function challengeExpiry(kind: RewardChallengeKind, timeZone?: string | null) {
  const next = new Date(Date.now() + (kind === "daily" ? 86400000 : 7 * 86400000));
  return dayKey(next, timeZone);
}

async function progressChallenges(userId: string, action: XpAction, timeZone?: string | null) {
  const { data: challenges } = await firebaseAdmin
    .from("challenges")
    .select("id,code,kind,action,goal,xp_reward")
    .eq("is_active", true)
    .eq("action", action);

  for (const challenge of (challenges ?? []) as {
    id: string;
    code: string;
    kind: RewardChallengeKind;
    goal: number;
    xp_reward: number;
  }[]) {
    const kind: RewardChallengeKind = challenge.kind === "daily" ? "daily" : "weekly";
    const period = periodFor(kind, timeZone);
    const { data: existing } = await firebaseAdmin
      .from("user_challenges")
      .select("id,progress,completed_at")
      .eq("user_id", userId)
      .eq("challenge_id", challenge.id)
      .eq("period_key", period)
      .maybeSingle();

    if (existing?.completed_at) continue;
    const progress = (existing?.progress ?? 0) + 1;
    const completed = progress >= challenge.goal;

    await firebaseAdmin.from("user_challenges").upsert(
      {
        ...(existing?.id ? { id: existing.id } : {}),
        user_id: userId,
        challenge_id: challenge.id,
        period_key: period,
        progress,
        completed_at: completed ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,challenge_id,period_key" },
    );

    if (completed) {
      await insertXpPoints(
        userId,
        kind === "daily" ? "daily_challenge" : "weekly_challenge",
        `challenge:${challenge.code}:${period}`,
        Math.max(0, Number(challenge.xp_reward) || 0),
        { challenge: challenge.code, kind },
      );
    }
  }
}

async function loadMetrics(
  userId: string,
  events: EventRow[],
  totalXp: number,
  timeZone?: string | null,
): Promise<RewardMetrics> {
  const [favoritesRes, plansRes, onboardingRes, recipesRes, profileRes, statsRes, pantryRes] =
    await Promise.all([
      firebaseAdmin.from("favorites").select("recipe_id").eq("user_id", userId),
      firebaseAdmin
        .from("meal_plans")
        .select("meal_type,completed,plan_date,recipe_id")
        .eq("user_id", userId),
      firebaseAdmin
        .from("user_onboarding_profiles")
        .select("budget_range_zar")
        .eq("user_id", userId)
        .maybeSingle(),
      firebaseAdmin.from("recipes").select("id,cuisine,category,name"),
      firebaseAdmin.from("profiles").select("createdAt,created_at").eq("id", userId).maybeSingle(),
      firebaseAdmin
        .from("user_stats")
        .select("current_streak,longest_streak")
        .eq("user_id", userId)
        .maybeSingle(),
      firebaseAdmin.from("pantry").select("id").eq("user_id", userId),
    ]);

  const recipeEvents = events.filter((event) => event.action === "recipe_cooked");
  const recipeIds = new Set<string>();
  for (const event of recipeEvents) {
    const id = uniqueRecipeId(event);
    if (id) recipeIds.add(id);
  }
  const recipes = (recipesRes.data ?? []) as {
    id: string;
    cuisine?: string | null;
    category?: string | null;
    name?: string | null;
  }[];
  const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const cookedRecipes = Array.from(recipeIds)
    .map((id) => recipesById.get(id))
    .filter((recipe): recipe is NonNullable<typeof recipe> => Boolean(recipe));
  const cuisines = new Set(
    cookedRecipes.map((recipe) => recipe.cuisine?.trim().toLowerCase()).filter(Boolean),
  );

  const plans = (plansRes.data ?? []) as {
    meal_type?: string | null;
    completed?: boolean;
    recipe_id?: string | null;
  }[];
  const completedPlans = plans.filter((plan) => plan.completed === true);
  const planKeys = new Set(
    events
      .filter((event) => event.action === "weekly_plan_completed")
      .map((event) => event.dedupe_key ?? event.id),
  );
  const groceryLists = new Set(
    events
      .filter((event) => event.action === "grocery_list_completed")
      .map((event) => event.dedupe_key ?? event.id),
  ).size;
  const budgetRange = String(
    (onboardingRes.data as { budget_range_zar?: string | null } | null)?.budget_range_zar ?? "",
  );
  const budgetFriendly = /(under|budget|r1,000|r2,500)/i.test(budgetRange);
  const profile = profileRes.data as { createdAt?: string; created_at?: string } | null;
  const createdAt = profile?.created_at ?? profile?.createdAt ?? "";
  const createdDate = createdAt ? new Date(createdAt) : null;
  const earlySupporter =
    createdDate && !Number.isNaN(createdDate.getTime()) && createdDate < new Date("2027-01-01")
      ? 1
      : 0;

  const weekendCooks = recipeEvents.filter((event) => {
    const date = new Date(event.created_at);
    if (Number.isNaN(date.getTime())) return false;
    const weekday = zonedParts(date, safeTimeZone(timeZone)).weekday;
    return weekday === "Sat" || weekday === "Sun";
  }).length;
  const breakfastCooks =
    completedPlans.filter((plan) => /breakfast/i.test(plan.meal_type ?? "")).length +
    cookedRecipes.filter((recipe) => /breakfast|brunch/i.test(`${recipe.name} ${recipe.category}`))
      .length;
  const dessertCooks = cookedRecipes.filter((recipe) =>
    /dessert|sweet|baking|cake|pudding/i.test(`${recipe.name} ${recipe.category}`),
  ).length;
  const southAfricanCooks = cookedRecipes.filter((recipe) =>
    /south african|south-african|braai|bredie|bobotie|koeksister/i.test(
      `${recipe.cuisine} ${recipe.category} ${recipe.name}`,
    ),
  ).length;

  return {
    recipesCooked: recipeEvents.length,
    uniqueRecipes: recipeIds.size,
    cuisines: cuisines.size,
    savedRecipes: (favoritesRes.data ?? []).length,
    currentStreak: Number(statsRes.data?.current_streak ?? 0),
    longestStreak: Number(statsRes.data?.longest_streak ?? 0),
    plansCompleted: planKeys.size,
    groceryLists,
    budgetPlans: budgetFriendly && planKeys.size > 0 ? planKeys.size : 0,
    pantryItems: (pantryRes.data ?? []).length,
    weekendCooks,
    breakfastCooks,
    dessertCooks,
    southAfricanCooks,
    earlySupporter,
    totalXp,
  };
}

async function reconcileAchievements(
  userId: string,
  metrics: RewardMetrics,
  unlockedCodes: Set<string>,
) {
  const newlyUnlocked: RewardAchievement[] = [];
  for (const achievement of REWARD_ACHIEVEMENTS) {
    if (achievement.explicit || unlockedCodes.has(achievement.code)) continue;
    if (metricValue(metrics, achievement.metric) < achievement.target) continue;
    await unlock(userId, achievement.code);
    unlockedCodes.add(achievement.code);
    newlyUnlocked.push(achievement);
    if (achievement.points > 0) {
      await insertXpPoints(
        userId,
        "achievement_unlocked",
        `achievement:${achievement.code}`,
        achievement.points,
        { achievement: achievement.code, achievementTitle: achievement.title },
      );
    }
  }

  const totalXp = metrics.totalXp + newlyUnlocked.reduce((sum, item) => sum + item.points, 0);
  await syncLevelAchievements(userId, totalXp);
  if (newlyUnlocked.length > 0) {
    const level = levelFor(totalXp);
    await insertXpPoints(userId, "level_up", `level:${level.level}:${userId}`, 0, {
      level: level.level,
      levelName: level.name,
    });
  }
  return newlyUnlocked;
}

async function recordLevelUpIfNeeded(userId: string, previousTotal: number, finalTotal: number) {
  const previousLevel = levelFor(previousTotal).level;
  const finalLevel = levelFor(finalTotal).level;
  if (finalLevel <= previousLevel) return;
  const level = levelFor(finalTotal);
  await insertXpPoints(userId, "level_up", `level:${level.level}:${userId}`, 0, {
    level: level.level,
    levelName: level.name,
  });
}

async function loadUnlockedCodes(userId: string) {
  const { data } = await firebaseAdmin
    .from("user_achievements")
    .select("code,unlocked_at")
    .eq("user_id", userId);
  return new Map(
    ((data ?? []) as { code: string; unlocked_at: string | null }[]).map((row) => [
      row.code,
      row.unlocked_at ?? new Date().toISOString(),
    ]),
  );
}

/** Verify a self-reported client action references a real, owned record. */
export async function validateClientXpAction(userId: string, action: string, entityId?: string) {
  if (action === "recipe_cooked" || action === "recipe_saved") {
    if (!entityId) throw new Response("A recipe is required", { status: 400 });
    const { data } = await firebaseAdmin
      .from("recipes")
      .select("id")
      .eq("id", entityId)
      .maybeSingle();
    if (data) return;
    // The seeded catalog lives in public.recipes; generated recipes use documents.
    const { getNeonSql } = await import("@/server/neon.server");
    const sql = getNeonSql();
    if (sql) {
      const rows =
        (await sql`select id from public.recipes where id = ${entityId} limit 1`) as Array<{
          id: string;
        }>;
      if (rows.length > 0) return;
    }
    throw new Response("Recipe not found", { status: 400 });
  }
  if (action === "planned_meal_completed") {
    if (!entityId) throw new Response("A planned meal is required", { status: 400 });
    const { data } = await firebaseAdmin
      .from("meal_plans")
      .select("user_id")
      .eq("id", entityId)
      .maybeSingle();
    if (!data || data.user_id !== userId)
      throw new Response("Planned meal not found", { status: 400 });
    return;
  }
  if (action === "collection_created") {
    if (!entityId) throw new Response("A collection is required", { status: 400 });
    const { data } = await firebaseAdmin
      .from("collections")
      .select("user_id")
      .eq("id", entityId)
      .maybeSingle();
    if (!data || data.user_id !== userId)
      throw new Response("Collection not found", { status: 400 });
  }
}

/**
 * Award XP for an action. `refKey` makes the award idempotent — the same
 * recipe cooked twice in a day, or a replayed request, never double-pays.
 */
export async function awardXpFor(
  userId: string,
  action: XpAction,
  refKey: string,
  metadata: Record<string, unknown> = {},
  timeZone?: string | null,
) {
  const dedupeKey = `${action}:${refKey}`;
  await ensureChallenges();
  const { data: beforeStats } = await firebaseAdmin
    .from("user_stats")
    .select("total_xp")
    .eq("user_id", userId)
    .maybeSingle();
  const beforeTotal = Number(beforeStats?.total_xp ?? 0);
  const baseAward = await insertXp(userId, action, dedupeKey, metadata);
  const awarded = baseAward.awarded;
  let streak = 0;
  if (action === "recipe_cooked" || action === "planned_meal_completed") {
    streak = await touchStreak(userId, timeZone);
  }
  if (awarded) await progressChallenges(userId, action, timeZone);

  const events = await loadEvents(userId);
  const totalXp = totalXpFromEvents(events);
  await syncStatsTotal(userId, totalXp);
  const metrics = await loadMetrics(userId, events, totalXp, timeZone);
  const unlockedCodes = await loadUnlockedCodes(userId);
  const newlyUnlocked = await reconcileAchievements(userId, metrics, new Set(unlockedCodes.keys()));
  const finalEvents = newlyUnlocked.length > 0 ? await loadEvents(userId) : events;
  const finalTotal = totalXpFromEvents(finalEvents);
  await recordLevelUpIfNeeded(userId, beforeTotal, finalTotal);
  const level = levelFor(finalTotal);

  return {
    awarded,
    points: awarded ? baseAward.points : 0,
    totalXp: finalTotal,
    level,
    currentStreak: streak,
    newAchievements: newlyUnlocked.map((achievement) => ({
      ...achievement,
      unlockedAt: new Date().toISOString(),
    })),
  };
}

export async function unlockMilestoneAchievement(userId: string, code: string) {
  if (!explicitAchievement(code)) return;
  await unlock(userId, code);
}

export async function fetchGamification(userId: string, timeZone?: string | null) {
  await ensureChallenges();
  const [events, statsRes, achievementsRes, challengeRes] = await Promise.all([
    loadEvents(userId),
    firebaseAdmin.from("user_stats").select("*").eq("user_id", userId).maybeSingle(),
    firebaseAdmin.from("user_achievements").select("code,unlocked_at").eq("user_id", userId),
    firebaseAdmin.from("challenges").select("*").eq("is_active", true),
  ]);

  const storedTotal = Number(statsRes.data?.total_xp ?? 0);
  const totalXp = Math.max(totalXpFromEvents(events), storedTotal);
  if (!statsRes.data || storedTotal !== totalXp) await syncStatsTotal(userId, totalXp);
  const metrics = await loadMetrics(userId, events, totalXp, timeZone);
  const unlocked = new Map(
    ((achievementsRes.data ?? []) as { code: string; unlocked_at: string | null }[]).map((row) => [
      row.code,
      row.unlocked_at,
    ]),
  );
  const newlyUnlocked = await reconcileAchievements(userId, metrics, new Set(unlocked.keys()));
  const finalEvents = newlyUnlocked.length > 0 ? await loadEvents(userId) : events;
  const finalTotal = Math.max(totalXpFromEvents(finalEvents), totalXp);
  await recordLevelUpIfNeeded(userId, Number(statsRes.data?.total_xp ?? 0), finalTotal);
  const finalLevel = levelFor(finalTotal);
  for (const achievement of newlyUnlocked) {
    unlocked.set(achievement.code, new Date().toISOString());
  }
  const finalUnlocked = new Map(unlocked.entries());

  const challenges = (challengeRes.data ?? []) as {
    id: string;
    code: string;
    kind: RewardChallengeKind;
    goal: number;
    title: string;
    description: string;
    xp_reward: number;
    emoji?: string;
  }[];
  const periods = [
    ...new Set(
      challenges.map((challenge) =>
        periodFor(challenge.kind === "daily" ? "daily" : "weekly", timeZone),
      ),
    ),
  ];
  const { data: userChallenges } = await firebaseAdmin
    .from("user_challenges")
    .select("challenge_id,period_key,progress,completed_at")
    .eq("user_id", userId)
    .in("period_key", periods.length ? periods : ["none"]);

  const userChallengeRows = (userChallenges ?? []) as {
    challenge_id: string;
    period_key: string;
    progress: number;
    completed_at: string | null;
  }[];

  const activityDays = Array.from(
    new Set(events.map((event) => eventDayKey(event, timeZone)).filter(Boolean)),
  ).sort((a, b) => b.localeCompare(a));

  return {
    totalXp: finalTotal,
    level: finalLevel,
    currentStreak: statsRes.data?.current_streak ?? 0,
    longestStreak: statsRes.data?.longest_streak ?? 0,
    eliteRewardClaimedAt: statsRes.data?.elite_reward_claimed_at ?? null,
    eliteRewardAvailable: finalTotal >= ELITE_XP && !statsRes.data?.elite_reward_claimed_at,
    metrics,
    activityDays,
    recentEvents: events.slice(0, 15).map((event) => ({
      action: event.action,
      points: event.points,
      created_at: event.created_at,
      label: XP_ACTIONS[event.action as XpAction]?.label ?? event.action,
    })),
    achievements: ACHIEVEMENTS.map((achievement) => {
      const unlockedAt = finalUnlocked.get(achievement.code) ?? null;
      const progress = achievementProgress(achievement, metrics, unlockedAt);
      return {
        ...achievement,
        unlockedAt,
        progress: progress.percent,
        progressValue: progress.value,
        progressTarget: progress.target,
        unlocked: progress.unlocked,
      };
    }),
    newlyUnlocked: newlyUnlocked.map((achievement) => ({
      ...achievement,
      unlockedAt: new Date().toISOString(),
    })),
    challenges: challenges.map((challenge) => {
      const kind: RewardChallengeKind = challenge.kind === "daily" ? "daily" : "weekly";
      const period = periodFor(kind, timeZone);
      const uc = userChallengeRows.find(
        (row) => row.challenge_id === challenge.id && row.period_key === period,
      );
      return {
        code: challenge.code,
        title: challenge.title,
        description: challenge.description,
        kind,
        goal: challenge.goal,
        xpReward: challenge.xp_reward,
        emoji: challenge.emoji ?? "🎯",
        progress: uc?.progress ?? 0,
        completedAt: uc?.completed_at ?? null,
        expiresOn: challengeExpiry(kind, timeZone),
      };
    }),
  };
}

export type RewardsHistoryItem = {
  id: string;
  kind: "points" | "achievement" | "challenge" | "level" | "share";
  title: string;
  description: string;
  points: number;
  createdAt: string;
};

export async function fetchRewardsHistory(
  userId: string,
  options: { limit?: number; offset?: number } = {},
) {
  const [events, unlocked, sharesRes] = await Promise.all([
    loadEvents(userId),
    loadUnlockedCodes(userId),
    firebaseAdmin
      .from("achievement_shares")
      .select("id,code,achievement_title,channel,size,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const achievementByCode = new Map(REWARD_ACHIEVEMENTS.map((item) => [item.code, item]));
  const challengeByCode = new Map(REWARD_CHALLENGES.map((item) => [item.code, item]));
  const items: RewardsHistoryItem[] = events.map((event) => {
    const achievement = achievementByCode.get(String(event.metadata?.["achievement"] ?? ""));
    const isAchievement = event.action === "achievement_unlocked";
    const isChallenge = event.action.includes("challenge");
    const isLevel = event.action === "level_up";
    return {
      id: event.id,
      kind: isAchievement
        ? "achievement"
        : isChallenge
          ? "challenge"
          : isLevel
            ? "level"
            : "points",
      title: isAchievement
        ? (achievement?.title ?? "Achievement unlocked")
        : isChallenge
          ? (challengeByCode.get(String(event.metadata?.["challenge"] ?? ""))?.title ??
            "Challenge completed")
          : isLevel
            ? `Reached ${String(event.metadata?.["levelName"] ?? "a new level")}`
            : (XP_ACTIONS[event.action as XpAction]?.label ?? event.action),
      description: isAchievement
        ? (achievement?.description ?? "A new badge joined your collection.")
        : isChallenge
          ? "Challenge reward"
          : isLevel
            ? "Level upgrade"
            : "Points earned",
      points: event.points,
      createdAt: event.created_at,
    };
  });

  for (const [code, unlockedAt] of unlocked.entries()) {
    if (!unlockedAt) continue;
    const achievement = achievementByCode.get(code);
    if (!achievement) continue;
    if (items.some((item) => item.kind === "achievement" && item.title === achievement.title))
      continue;
    items.push({
      id: `achievement:${code}`,
      kind: "achievement",
      title: achievement.title,
      description: achievement.description,
      points: achievement.points,
      createdAt: unlockedAt,
    });
  }

  for (const share of (sharesRes.data ?? []) as {
    id: string;
    code: string;
    achievement_title?: string | null;
    channel?: string | null;
    size?: string | null;
    created_at: string;
  }[]) {
    items.push({
      id: `share:${share.id}`,
      kind: "share",
      title: `Shared ${share.achievement_title ?? "achievement"}`,
      description: `${share.channel ?? "Social"} · ${share.size ?? "card"}`,
      points: 0,
      createdAt: share.created_at,
    });
  }

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const offset = Math.max(0, options.offset ?? 0);
  const limit = Math.max(1, Math.min(100, options.limit ?? 30));
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    hasMore: offset + limit < items.length,
  };
}

export async function recordAchievementShare(
  userId: string,
  input: { code: string; channel: string; size: string },
) {
  const achievement = REWARD_ACHIEVEMENTS.find((item) => item.code === input.code);
  if (!achievement) throw new Response("Unknown achievement", { status: 400 });
  await firebaseAdmin.from("achievement_shares").insert({
    user_id: userId,
    code: achievement.code,
    achievement_title: achievement.title,
    channel: input.channel.slice(0, 40),
    size: input.size.slice(0, 40),
    created_at: new Date().toISOString(),
  });
  return { ok: true as const };
}

/** 50,000 XP → 30 days of free Premium. Claimable once, ever. */
export async function claimEliteRewardFor(userId: string) {
  const events = await loadEvents(userId);
  const totalXp = totalXpFromEvents(events);
  const { data: stats } = await firebaseAdmin
    .from("user_stats")
    .select("total_xp,elite_reward_claimed_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (Math.max(totalXp, Number(stats?.total_xp ?? 0)) < ELITE_XP)
    throw new Response("Not enough XP yet", { status: 400 });
  if (stats?.elite_reward_claimed_at) throw new Response("Reward already claimed", { status: 400 });

  const now = new Date();
  const end = new Date(now.getTime() + 30 * 86400000);
  let premiumUntil = end;

  const { data: sub } = await firebaseAdmin
    .from("subscriptions")
    .select("id,period_end,status")
    .eq("user_id", userId)
    .in("status", ["trialing", "active", "in_grace"])
    .order("period_end", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (sub) {
    const base = sub.period_end && new Date(sub.period_end) > now ? new Date(sub.period_end) : now;
    premiumUntil = new Date(base.getTime() + 30 * 86400000);
    await firebaseAdmin
      .from("subscriptions")
      .update({
        period_end: premiumUntil.toISOString(),
        status: "active",
        is_manual: true,
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
  } else {
    await firebaseAdmin.from("subscriptions").insert({
      user_id: userId,
      tier: "promo",
      status: "active",
      store: "promo",
      is_manual: true,
      auto_renew: false,
      period_start: now.toISOString(),
      period_end: end.toISOString(),
    });
  }

  await firebaseAdmin
    .from("user_stats")
    .update({ elite_reward_claimed_at: now.toISOString(), updated_at: now.toISOString() })
    .eq("user_id", userId);

  return { ok: true, premiumUntil: premiumUntil.toISOString() };
}
