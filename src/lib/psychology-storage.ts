import { queryOptions } from "@tanstack/react-query";
import { auth } from "@/lib/firebase";
import { firebaseData } from "@/lib/firebase-data";
import { getCurrentWeekKey, type RecipeCollection, type WeeklyGoalState } from "@/lib/psychology";

const LOCAL_COLLECTIONS_KEY = "mealmate.collections.v1";
const LOCAL_GOAL_PREFIX = "mealmate.weekly_goal.v1.";

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to save your MealMate progress.");
  return uid;
}

function makeDocId(prefix: string): string {
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${suffix}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
}

function readLocalCollections(): RecipeCollection[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_COLLECTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecipeCollection[]) : [];
  } catch {
    return [];
  }
}

function writeLocalCollections(items: RecipeCollection[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_COLLECTIONS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export const myCollectionsQuery = () =>
  queryOptions({
    queryKey: ["collections"],
    queryFn: async (): Promise<RecipeCollection[]> => {
      const uid = auth.currentUser?.uid;
      if (!uid) return readLocalCollections();
      try {
        const { data } = await firebaseData
          .from("collections")
          .select("*")
          .order("updated_at", { ascending: false });
        const rows = (Array.isArray(data) ? data : []) as RecipeCollection[];
        writeLocalCollections(rows);
        return rows;
      } catch {
        return readLocalCollections();
      }
    },
    staleTime: 60_000,
  });

export async function createRecipeCollection(input: {
  name: string;
  description?: string | null;
  initialRecipeId?: string | null;
}): Promise<RecipeCollection> {
  const uid = requireUid();
  const id = makeDocId("col");
  const nowIso = new Date().toISOString();
  const payload: RecipeCollection = {
    id,
    user_id: uid,
    name: input.name.trim().slice(0, 80),
    description: input.description?.trim().slice(0, 240) || null,
    recipe_ids: input.initialRecipeId ? [input.initialRecipeId] : [],
    created_at: nowIso,
    updated_at: nowIso,
  };

  try {
    await firebaseData.from("collections").upsert(payload, { onConflict: "id" });
  } catch {
    // Keep local backup so UX remains responsive offline
  }
  writeLocalCollections([payload, ...readLocalCollections().filter((c) => c.id !== id)]);
  return payload;
}

export async function toggleRecipeInCollection(
  collectionItem: RecipeCollection,
  recipeId: string,
): Promise<RecipeCollection> {
  const uid = requireUid();
  const exists = collectionItem.recipe_ids.includes(recipeId);
  const nextIds = exists
    ? collectionItem.recipe_ids.filter((id) => id !== recipeId)
    : Array.from(new Set([...collectionItem.recipe_ids, recipeId])).slice(0, 120);
  const nowIso = new Date().toISOString();
  const next: RecipeCollection = {
    ...collectionItem,
    recipe_ids: nextIds,
    updated_at: nowIso,
  };

  try {
    await firebaseData.from("collections").updateById(collectionItem.id, {
      recipe_ids: nextIds,
      updated_at: nowIso,
    });
  } catch {
    await firebaseData
      .from("collections")
      .upsert(next, { onConflict: "id" })
      .catch(() => undefined);
  }

  writeLocalCollections(readLocalCollections().map((c) => (c.id === collectionItem.id ? next : c)));
  return next;
}

export async function deleteRecipeCollection(collectionId: string): Promise<void> {
  requireUid();
  try {
    await firebaseData.from("collections").deleteById(collectionId);
  } catch {
    // Ignore delete failure if already removed
  }
  writeLocalCollections(readLocalCollections().filter((c) => c.id !== collectionId));
}

export const myWeeklyGoalQuery = (weekKey: string = getCurrentWeekKey()) =>
  queryOptions({
    queryKey: ["weekly-goal", weekKey],
    queryFn: async (): Promise<WeeklyGoalState | null> => {
      const uid = auth.currentUser?.uid;
      if (!uid) return null;
      try {
        const { data } = await firebaseData
          .from("weekly_goals")
          .select("*")
          .eq("id", weekKey)
          .maybeSingle();
        if (data) return data as WeeklyGoalState;
      } catch {
        // Fallback to local cache
      }
      if (typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(`${LOCAL_GOAL_PREFIX}${weekKey}`);
          if (raw) return JSON.parse(raw) as WeeklyGoalState;
        } catch {
          // Ignore parse failure
        }
      }
      return null;
    },
    staleTime: 60_000,
  });

export async function upsertWeeklyGoal(input: {
  weekKey?: string;
  targetMeals: number;
  completedMeals: number;
  identityHabit?: string | null;
}): Promise<WeeklyGoalState> {
  const uid = requireUid();
  const weekKey = input.weekKey ?? getCurrentWeekKey();
  const nowIso = new Date().toISOString();
  const target = Math.min(21, Math.max(1, Math.round(input.targetMeals)));
  const completed = Math.min(50, Math.max(0, Math.round(input.completedMeals)));
  const payload: WeeklyGoalState = {
    id: weekKey,
    week_key: weekKey,
    user_id: uid,
    target_meals: target,
    completed_meals: completed,
    identity_habit: input.identityHabit?.slice(0, 160) ?? null,
    updated_at: nowIso,
  };

  try {
    await firebaseData.from("weekly_goals").upsert(payload, { onConflict: "id" });
  } catch {
    // Keep local cache synced
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${LOCAL_GOAL_PREFIX}${weekKey}`, JSON.stringify(payload));
    } catch {
      // Ignore storage error
    }
  }
  return payload;
}

export async function togglePlannedMealCompleted(
  mealId: string,
  completed: boolean,
): Promise<{ completed: boolean; completed_at: string | null }> {
  requireUid();
  const completedAt = completed ? new Date().toISOString() : null;
  await firebaseData.from("meal_plans").updateById(mealId, {
    completed,
    completed_at: completedAt,
  });
  return { completed, completed_at: completedAt };
}

export async function clearWeekMealPlans(mealIds: string[]): Promise<number> {
  requireUid();
  const cleanIds = mealIds.filter((id) => typeof id === "string" && id.trim().length > 0);
  if (cleanIds.length === 0) return 0;

  for (let i = 0; i < cleanIds.length; i += 25) {
    const slice = cleanIds.slice(i, i + 25);
    await Promise.all(slice.map((id) => firebaseData.from("meal_plans").deleteById(id)));
  }
  return cleanIds.length;
}
