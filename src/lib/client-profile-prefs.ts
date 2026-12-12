import { auth } from "@/lib/firebase";
import { firebaseData } from "@/lib/firebase-data";
import {
  normalizePreferences,
  resolveOnboardingStatus,
  type FoodPreferences,
} from "@/lib/preferences";

export async function readClientProfilePreferences(
  userId: string,
): Promise<FoodPreferences | null> {
  if (!userId || auth.currentUser?.uid !== userId) return null;
  const [userResult, profileResult, progressResult] = await Promise.all([
    firebaseData.from("profiles").select("*").eq("id", userId).maybeSingle(),
    firebaseData
      .from("user_onboarding_profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle()
      .catch(() => ({ data: null })),
    firebaseData
      .from("onboarding_progress")
      .select("*")
      .eq("id", userId)
      .maybeSingle()
      .catch(() => ({ data: null })),
  ]);

  const userData = (userResult.data ?? null) as Record<string, unknown> | null;
  const onboardingProfile = (profileResult.data ?? null) as Record<string, unknown> | null;
  const progressData = (progressResult.data ?? null) as Record<string, unknown> | null;

  if (!userData && !onboardingProfile && !progressData) return null;

  const rawPrefs =
    userData?.["preferences"] &&
    typeof userData["preferences"] === "object" &&
    !Array.isArray(userData["preferences"])
      ? (userData["preferences"] as Record<string, unknown>)
      : {};

  const restartedAtStr =
    typeof rawPrefs["onboarding_restarted_at"] === "string"
      ? rawPrefs["onboarding_restarted_at"]
      : null;
  const completedAtStr =
    (typeof rawPrefs["onboarding_completed_at"] === "string"
      ? rawPrefs["onboarding_completed_at"]
      : null) ??
    (typeof onboardingProfile?.["onboarding_completed_at"] === "string"
      ? onboardingProfile["onboarding_completed_at"]
      : null) ??
    (typeof progressData?.["completed_at"] === "string" ? progressData["completed_at"] : null);

  const restartedAtMs = restartedAtStr ? Date.parse(restartedAtStr) : 0;
  const completedAtMs = completedAtStr ? Date.parse(completedAtStr) : 0;
  const restartedMoreRecently = Boolean(
    restartedAtMs && (!completedAtMs || restartedAtMs > completedAtMs),
  );

  const isCompleted =
    !restartedMoreRecently &&
    (userData?.["onboarding_completed"] === true ||
      rawPrefs["onboarding_completed"] === true ||
      rawPrefs["onboarding_status"] === "completed" ||
      onboardingProfile?.["onboarding_completed"] === true ||
      progressData?.["status"] === "completed");

  const prefs = normalizePreferences({
    goal: userData?.["goal"] ?? onboardingProfile?.["primary_goal"],
    household_size: userData?.["household_size"] ?? onboardingProfile?.["household_size"],
    discovery_source: userData?.["discovery_source"],
    onboarding_step: userData?.["onboarding_step"],
    preferred_name: userData?.["displayName"] ?? onboardingProfile?.["preferred_name"],
    ...rawPrefs,
    onboarding_completed: isCompleted,
    onboarding_completed_at: completedAtStr,
    onboarding_restarted_at: restartedAtStr,
    onboarding_status: isCompleted
      ? "completed"
      : resolveOnboardingStatus({
          onboarding_completed: false,
          onboarding_status: rawPrefs["onboarding_status"] as string | null,
          onboarding_step:
            typeof userData?.["onboarding_step"] === "number"
              ? userData["onboarding_step"]
              : (rawPrefs["onboarding_step"] as number | null),
          onboarding_completed_at: completedAtStr,
          onboarding_restarted_at: restartedAtStr,
          goal: (userData?.["goal"] ?? rawPrefs["goal"]) as string | null,
          preferred_name: (userData?.["displayName"] ?? rawPrefs["preferred_name"]) as
            string | null,
        }),
  });

  // Self-heal users/{uid} if another onboarding doc proves completion
  if (isCompleted && userData && userData["onboarding_completed"] !== true) {
    void firebaseData
      .from("profiles")
      .upsert(
        {
          id: userId,
          onboarding_completed: true,
          preferences: {
            ...rawPrefs,
            onboarding_completed: true,
            onboarding_status: "completed",
            ...(completedAtStr ? { onboarding_completed_at: completedAtStr } : {}),
          },
          updatedAt: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .catch(() => undefined);
  }

  return prefs;
}

export async function writeClientProfilePreferences(
  userId: string,
  data: FoodPreferences,
  meta?: { platform?: string; country?: string },
): Promise<boolean> {
  if (!userId || auth.currentUser?.uid !== userId) return false;
  let alreadyCompleted = false;
  let existingCompletedAt: string | null = null;
  try {
    const { data: existingRow } = await firebaseData
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (existingRow) {
      const existing = existingRow as Record<string, unknown>;
      const existingPrefs =
        existing["preferences"] &&
        typeof existing["preferences"] === "object" &&
        !Array.isArray(existing["preferences"])
          ? (existing["preferences"] as Record<string, unknown>)
          : {};
      alreadyCompleted =
        existing["onboarding_completed"] === true ||
        existingPrefs["onboarding_completed"] === true ||
        existingPrefs["onboarding_status"] === "completed";
      if (typeof existingPrefs["onboarding_completed_at"] === "string") {
        existingCompletedAt = existingPrefs["onboarding_completed_at"];
      }
    }
  } catch {
    // Proceed with incoming state if pre-read fails
  }

  const finalCompleted = alreadyCompleted || Boolean(data.onboarding_completed);
  const householdSize = data.household_size ?? data.meals_per_day ?? null;
  const trimmedName = data.preferred_name?.trim().slice(0, 100) || null;
  const updatedAt = new Date().toISOString();
  const completedAt = finalCompleted
    ? (data.onboarding_completed_at ?? existingCompletedAt ?? updatedAt)
    : null;
  const onboardingStatus = finalCompleted
    ? ("completed" as const)
    : resolveOnboardingStatus({
        ...data,
        onboarding_completed: false,
      });

  const payload: FoodPreferences = {
    ...data,
    meals_per_day: data.meals_per_day ?? householdSize,
    household_size: householdSize,
    preferred_name: trimmedName,
    onboarding_step: data.onboarding_step ?? null,
    onboarding_completed: finalCompleted,
    onboarding_status: onboardingStatus,
    onboarding_completed_at: completedAt,
    onboarding_restarted_at: finalCompleted ? null : (data.onboarding_restarted_at ?? null),
    updated_at: updatedAt,
  };
  await firebaseData.from("profiles").upsert(
    {
      id: userId,
      preferences: payload,
      goal: payload.goal ? payload.goal.slice(0, 80) : null,
      household_size: householdSize ? householdSize.slice(0, 40) : null,
      onboarding_step: payload.onboarding_step,
      onboarding_completed: finalCompleted,
      ...(trimmedName ? { displayName: trimmedName } : {}),
      ...(meta?.platform ? { platform: meta.platform } : {}),
      ...(meta?.country ? { country: meta.country } : {}),
      updatedAt,
    },
    { onConflict: "id" },
  );
  return true;
}

export async function restartClientProfileOnboarding(userId: string): Promise<boolean> {
  if (!userId || auth.currentUser?.uid !== userId) return false;
  const nowIso = new Date().toISOString();
  const { data: existingRow } = await firebaseData
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  const existing = (existingRow ?? {}) as Record<string, unknown>;
  const existingPrefs =
    existing["preferences"] &&
    typeof existing["preferences"] === "object" &&
    !Array.isArray(existing["preferences"])
      ? (existing["preferences"] as Record<string, unknown>)
      : {};

  await Promise.all([
    firebaseData.from("profiles").upsert(
      {
        id: userId,
        onboarding_completed: false,
        onboarding_step: 0,
        preferences: {
          ...existingPrefs,
          onboarding_completed: false,
          onboarding_status: "not_started",
          onboarding_step: 0,
          onboarding_completed_at: null,
          onboarding_restarted_at: nowIso,
          updated_at: nowIso,
        },
        updatedAt: nowIso,
      },
      { onConflict: "id" },
    ),
    firebaseData
      .from("user_onboarding_profiles")
      .upsert(
        {
          id: userId,
          user_id: userId,
          onboarding_completed: false,
          onboarding_completed_at: null,
          updated_at: nowIso,
        },
        { onConflict: "id" },
      )
      .catch(() => undefined),
    firebaseData
      .from("onboarding_progress")
      .upsert(
        {
          id: userId,
          user_id: userId,
          current_page: 1,
          max_page_reached: 1,
          completed_pages: [],
          status: "in_progress",
          started_at: nowIso,
          last_active_at: nowIso,
          completed_at: null,
          updated_at: nowIso,
        },
        { onConflict: "id" },
      )
      .catch(() => undefined),
  ]);
  return true;
}
