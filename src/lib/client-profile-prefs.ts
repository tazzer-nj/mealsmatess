import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import {
  normalizePreferences,
  resolveOnboardingStatus,
  type FoodPreferences,
} from "@/lib/preferences";

export async function readClientProfilePreferences(
  userId: string,
): Promise<FoodPreferences | null> {
  if (!userId || auth.currentUser?.uid !== userId) return null;
  const [userSnap, profileSnap, progressSnap] = await Promise.all([
    getDoc(doc(db, "users", userId)),
    getDoc(doc(db, "user_onboarding_profiles", userId)).catch(() => null),
    getDoc(doc(db, "onboarding_progress", userId)).catch(() => null),
  ]);

  const userData = userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : null;
  const onboardingProfile =
    profileSnap && profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : null;
  const progressData =
    progressSnap && progressSnap.exists() ? (progressSnap.data() as Record<string, unknown>) : null;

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
    void setDoc(
      doc(db, "users", userId),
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
      { merge: true },
    ).catch(() => undefined);
  }

  return prefs;
}

export async function writeClientProfilePreferences(
  userId: string,
  data: FoodPreferences,
  meta?: { platform?: string; country?: string },
): Promise<boolean> {
  if (!userId || auth.currentUser?.uid !== userId) return false;
  const userRef = doc(db, "users", userId);
  let alreadyCompleted = false;
  let existingCompletedAt: string | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existing = snap.data() as Record<string, unknown>;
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
  await setDoc(
    userRef,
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
    { merge: true },
  );
  return true;
}

export async function restartClientProfileOnboarding(userId: string): Promise<boolean> {
  if (!userId || auth.currentUser?.uid !== userId) return false;
  const nowIso = new Date().toISOString();
  const userRef = doc(db, "users", userId);
  const snap = await getDoc(userRef);
  const existing = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
  const existingPrefs =
    existing["preferences"] &&
    typeof existing["preferences"] === "object" &&
    !Array.isArray(existing["preferences"])
      ? (existing["preferences"] as Record<string, unknown>)
      : {};

  await Promise.all([
    setDoc(
      userRef,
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
      { merge: true },
    ),
    setDoc(
      doc(db, "user_onboarding_profiles", userId),
      {
        id: userId,
        user_id: userId,
        onboarding_completed: false,
        onboarding_completed_at: null,
        updated_at: nowIso,
      },
      { merge: true },
    ).catch(() => undefined),
    setDoc(
      doc(db, "onboarding_progress", userId),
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
      { merge: true },
    ).catch(() => undefined),
  ]);
  return true;
}
