import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/lib/firebase-auth-middleware";
import {
  normalizePreferences,
  resolveOnboardingStatus,
  type FoodPreferences,
} from "@/lib/preferences";
import { buildPersonalisationProfile } from "@/lib/personalisation";
import { getMealMateTheme, isMealMateThemeId, normalizeThemeId } from "@/lib/themes";

const loadPremiumService = createServerOnlyFn(() => import("@/server/revenuecat"));

const shoppingSchema = z
  .object({
    category_overrides: z.record(z.string().max(120), z.string().max(60)).optional(),
    aisle_order: z.array(z.string().max(60)).max(20).optional(),
  })
  .nullable()
  .optional();

const acquisitionSchema = z
  .object({
    self_reported_source: z.string().max(80).nullable().optional(),
    other_detail: z.string().max(200).nullable().optional(),
    utm_source: z.string().max(120).nullable().optional(),
    utm_medium: z.string().max(120).nullable().optional(),
    utm_campaign: z.string().max(120).nullable().optional(),
    referrer: z.string().max(512).nullable().optional(),
    captured_at: z.string().max(40).nullable().optional(),
  })
  .nullable()
  .optional();

const prefsSchema = z.object({
  goal: z.string().max(120).nullable().default(null),
  goals: z.array(z.string().max(120)).max(20).optional().default([]),
  challenges: z.array(z.string().max(160)).max(20).optional().default([]),
  health_goals: z.array(z.string().max(120)).max(20).optional().default([]),
  age_bracket: z.string().max(32).nullable().optional().default(null),
  balanced_nutrition_safeguard: z.boolean().optional().default(false),
  eating_habits: z.string().max(120).nullable().optional().default(null),
  cooking_frequency: z.string().max(80).nullable().optional().default(null),
  primary_challenge: z.string().max(160).nullable().optional().default(null),
  meal_enjoyments: z.array(z.string().max(80)).max(30).optional().default([]),
  favorite_foods: z.array(z.string().max(60)).max(40).default([]),
  allergies: z.array(z.string().max(60)).max(40).default([]),
  intolerances: z.array(z.string().max(60)).max(40).optional().default([]),
  dietary_restrictions: z.array(z.string().max(60)).max(30).default([]),
  disliked_foods: z.array(z.string().max(60)).max(40).default([]),
  preferred_cuisines: z.array(z.string().max(60)).max(30).optional().default([]),
  lifestyles: z.array(z.string().max(60)).max(20).optional().default([]),
  preferred_meal_types: z.array(z.string().max(40)).max(12).optional().default([]),
  meals_per_day: z.string().max(40).nullable().default(null),
  household_size: z.string().max(40).nullable().optional().default(null),
  cooking_level: z.string().max(40).nullable().default(null),
  cooking_time: z.string().max(60).nullable().default(null),
  food_budget: z.string().max(60).nullable().default(null),
  budget_range_zar: z.string().max(60).nullable().optional().default(null),
  preferred_features: z.array(z.string().max(40)).max(20).default([]),
  shopping: shoppingSchema,
  acquisition: acquisitionSchema,
  onboarding_step: z.number().int().min(0).max(10).nullable().optional().default(null),
  onboarding_problems: z.array(z.string().max(120)).max(12).optional().default([]),
  onboarding_ingredients: z.array(z.string().max(80)).max(20).optional().default([]),
  onboarding_recipe_slug: z.string().max(200).nullable().optional().default(null),
  identity_habit: z.string().max(160).nullable().optional().default(null),
  weekly_cooking_goal: z.number().int().min(1).max(21).nullable().optional().default(4),
  onboarding_completed: z.boolean().default(false),
  onboarding_status: z.enum(["not_started", "in_progress", "completed"]).optional(),
  onboarding_completed_at: z.string().max(40).nullable().optional(),
  onboarding_restarted_at: z.string().max(40).nullable().optional(),
  preferred_name: z.string().max(60).nullable().optional(),
  platform: z.string().max(24).nullable().optional(),
  country: z.string().max(12).nullable().optional(),
});

export const getMyPreferences = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(
    async ({ context }): Promise<(FoodPreferences & { free_mode_entered?: boolean }) | null> => {
      const [profileRes, onboardingProfileRes, progressRes] = await Promise.all([
        context.firebase
          .from("profiles")
          .select(
            "preferences, onboarding_completed, goal, household_size, onboarding_step, displayName, free_mode_entered",
          )
          .eq("id", context.userId)
          .maybeSingle(),
        context.firebase
          .from("user_onboarding_profiles")
          .select(
            "onboarding_completed, onboarding_completed_at, primary_goal, household_size, preferred_name",
          )
          .eq("id", context.userId)
          .maybeSingle(),
        context.firebase
          .from("onboarding_progress")
          .select("status, completed_at, current_page")
          .eq("id", context.userId)
          .maybeSingle(),
      ]);

      if (profileRes.error) throw new Error(profileRes.error.message);
      const data = profileRes.data as Record<string, unknown> | null;
      const onboardingProfile = (onboardingProfileRes.data ?? null) as Record<
        string,
        unknown
      > | null;
      const progressDoc = (progressRes.data ?? null) as Record<string, unknown> | null;

      if (!data && !onboardingProfile && !progressDoc) return null;

      const rawPrefs =
        data?.["preferences"] &&
        typeof data["preferences"] === "object" &&
        !Array.isArray(data["preferences"])
          ? (data["preferences"] as Record<string, unknown>)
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
        (typeof progressDoc?.["completed_at"] === "string" ? progressDoc["completed_at"] : null);

      const restartedAtMs = restartedAtStr ? Date.parse(restartedAtStr) : 0;
      const completedAtMs = completedAtStr ? Date.parse(completedAtStr) : 0;
      const restartedMoreRecently = Boolean(
        restartedAtMs && (!completedAtMs || restartedAtMs > completedAtMs),
      );

      const isCompleted =
        !restartedMoreRecently &&
        (Boolean(data?.["onboarding_completed"]) ||
          rawPrefs["onboarding_completed"] === true ||
          rawPrefs["onboarding_status"] === "completed" ||
          onboardingProfile?.["onboarding_completed"] === true ||
          progressDoc?.["status"] === "completed");

      const prefs = normalizePreferences({
        goal: data?.["goal"] ?? onboardingProfile?.["primary_goal"],
        household_size: data?.["household_size"] ?? onboardingProfile?.["household_size"],
        onboarding_step: data?.["onboarding_step"],
        preferred_name: data?.["displayName"] ?? onboardingProfile?.["preferred_name"],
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
                typeof data?.["onboarding_step"] === "number"
                  ? data["onboarding_step"]
                  : (rawPrefs["onboarding_step"] as number | null),
              onboarding_completed_at: completedAtStr,
              onboarding_restarted_at: restartedAtStr,
              goal: (data?.["goal"] ?? rawPrefs["goal"]) as string | null,
              preferred_name: (data?.["displayName"] ?? rawPrefs["preferred_name"]) as
                string | null,
            }),
      });

      // Self-heal users/{uid} if another persistent record confirms completion.
      if (isCompleted && data?.["onboarding_completed"] !== true) {
        const nowIso = new Date().toISOString();
        void context.firebase
          .from("profiles")
          .upsert(
            {
              id: context.userId,
              onboarding_completed: true,
              preferences: {
                ...prefs,
                onboarding_completed: true,
                onboarding_status: "completed",
                ...(completedAtStr ? { onboarding_completed_at: completedAtStr } : {}),
              },
              updatedAt: nowIso,
            },
            { onConflict: "id" },
          )
          .then(
            () => undefined,
            () => undefined,
          );
      }

      return {
        ...prefs,
        onboarding_completed: isCompleted,
        onboarding_status: isCompleted ? "completed" : prefs.onboarding_status,
        free_mode_entered: Boolean(
          (data as { free_mode_entered?: boolean } | null)?.free_mode_entered,
        ),
      };
    },
  );

export const enterFreeMode = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const nowIso = new Date().toISOString();
    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        free_mode_entered: true,
        free_mode_entered_at: nowIso,
        updatedAt: nowIso,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const, freeModeEntered: true as const };
  });

export const saveMyPreferences = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) => prefsSchema.parse(v))
  .handler(async ({ data, context }) => {
    const [{ data: existingRow }, { data: existingProfile }] = await Promise.all([
      context.firebase
        .from("profiles")
        .select("preferences, onboarding_completed")
        .eq("id", context.userId)
        .maybeSingle(),
      context.firebase
        .from("user_onboarding_profiles")
        .select("onboarding_completed, onboarding_completed_at")
        .eq("id", context.userId)
        .maybeSingle(),
    ]);
    const existingPrefs =
      existingRow?.preferences &&
      typeof existingRow.preferences === "object" &&
      !Array.isArray(existingRow.preferences)
        ? (existingRow.preferences as Record<string, unknown>)
        : {};

    const nowIso = new Date().toISOString();
    const existingRestartedAt =
      typeof existingPrefs["onboarding_restarted_at"] === "string"
        ? Date.parse(existingPrefs["onboarding_restarted_at"])
        : 0;
    const existingCompletedAtStr =
      (typeof existingPrefs["onboarding_completed_at"] === "string"
        ? existingPrefs["onboarding_completed_at"]
        : null) ??
      (typeof (existingProfile as { onboarding_completed_at?: string | null } | null)
        ?.onboarding_completed_at === "string"
        ? (existingProfile as { onboarding_completed_at: string }).onboarding_completed_at
        : null);
    const existingCompletedAt = existingCompletedAtStr ? Date.parse(existingCompletedAtStr) : 0;
    const restartedMoreRecently = Boolean(
      existingRestartedAt && (!existingCompletedAt || existingRestartedAt > existingCompletedAt),
    );

    const alreadyCompleted =
      !restartedMoreRecently &&
      (Boolean((existingRow as { onboarding_completed?: boolean } | null)?.onboarding_completed) ||
        existingPrefs["onboarding_completed"] === true ||
        existingPrefs["onboarding_status"] === "completed" ||
        Boolean(
          (existingProfile as { onboarding_completed?: boolean } | null)?.onboarding_completed,
        ));

    const { preferred_name, platform, country, ...prefsData } = data;
    // Completed accounts can never be silently downgraded back to false by partial auto-saves or profile updates.
    const finalCompleted = alreadyCompleted || Boolean(prefsData.onboarding_completed);
    const householdSize = prefsData.household_size ?? prefsData.meals_per_day ?? null;
    const trimmedName = preferred_name?.trim() || null;

    const completedAt = finalCompleted
      ? (prefsData.onboarding_completed_at ?? existingCompletedAtStr ?? nowIso)
      : null;

    const mergedRaw = {
      ...existingPrefs,
      ...prefsData,
      shopping:
        prefsData.shopping !== undefined ? prefsData.shopping : (existingPrefs["shopping"] ?? null),
      acquisition:
        prefsData.acquisition !== undefined
          ? prefsData.acquisition
          : (existingPrefs["acquisition"] ?? null),
      meals_per_day: prefsData.meals_per_day ?? householdSize,
      household_size: householdSize,
      preferred_name: trimmedName ?? (existingPrefs["preferred_name"] as string | null) ?? null,
      goal:
        prefsData.goal ?? prefsData.goals[0] ?? (existingPrefs["goal"] as string | null) ?? null,
      onboarding_step: prefsData.onboarding_step ?? null,
      onboarding_completed: finalCompleted,
      onboarding_completed_at: completedAt,
      onboarding_restarted_at: finalCompleted
        ? null
        : (prefsData.onboarding_restarted_at ??
          (existingPrefs["onboarding_restarted_at"] as string | null) ??
          null),
      updated_at: nowIso,
    };

    const normalized = normalizePreferences(mergedRaw);
    const onboardingStatus = finalCompleted
      ? ("completed" as const)
      : resolveOnboardingStatus({
          ...normalized,
          onboarding_completed: false,
        });
    const personalisationProfile = finalCompleted
      ? buildPersonalisationProfile(normalized)
      : (normalized.personalisation_profile ?? null);

    const payload: FoodPreferences = {
      ...normalized,
      onboarding_completed: finalCompleted,
      onboarding_status: onboardingStatus,
      onboarding_completed_at: completedAt,
      onboarding_restarted_at: finalCompleted ? null : normalized.onboarding_restarted_at,
      personalisation_profile: personalisationProfile,
      updated_at: nowIso,
    };

    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        preferences: payload,
        goal: payload.goal,
        household_size: householdSize,
        onboarding_step: payload.onboarding_step,
        onboarding_completed: finalCompleted,
        ...(trimmedName ? { displayName: trimmedName } : {}),
        ...(platform ? { platform } : {}),
        ...(country ? { country } : {}),
        updatedAt: nowIso,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);

    // Best-effort sync to structured user_onboarding_profiles for fast admin aggregation.
    await context.firebase
      .from("user_onboarding_profiles")
      .upsert(
        {
          id: context.userId,
          user_id: context.userId,
          preferred_name: payload.preferred_name ?? null,
          household_size: householdSize,
          goals: payload.goals ?? [],
          primary_goal: payload.goal ?? null,
          challenges: payload.challenges ?? [],
          health_goals: payload.health_goals ?? [],
          age_bracket: payload.age_bracket ?? null,
          balanced_nutrition_safeguard: Boolean(payload.balanced_nutrition_safeguard),
          eating_habits: payload.eating_habits ?? null,
          cooking_frequency: payload.cooking_frequency ?? null,
          primary_challenge: payload.primary_challenge ?? null,
          meal_enjoyments: payload.meal_enjoyments ?? [],
          allergies: payload.allergies,
          intolerances: payload.intolerances,
          dietary_restrictions: payload.dietary_restrictions,
          disliked_foods: payload.disliked_foods,
          preferred_cuisines: payload.preferred_cuisines,
          cooking_time: payload.cooking_time,
          cooking_level: payload.cooking_level,
          budget_range_zar: payload.budget_range_zar ?? null,
          identity_habit: payload.identity_habit ?? null,
          weekly_cooking_goal: payload.weekly_cooking_goal ?? 4,
          onboarding_completed: finalCompleted,
          onboarding_completed_at: completedAt,
          personalisation_profile: personalisationProfile,
          ...(platform ? { platform } : {}),
          ...(country ? { country } : {}),
          updated_at: nowIso,
        },
        { onConflict: "id" },
      )
      .then(
        () => undefined,
        () => undefined,
      );

    return { ok: true, personalisationProfile, onboardingCompleted: finalCompleted };
  });

export const restartMyOnboarding = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const nowIso = new Date().toISOString();
    const { data: existingRow } = await context.firebase
      .from("profiles")
      .select("preferences")
      .eq("id", context.userId)
      .maybeSingle();
    const existingPrefs =
      existingRow?.preferences &&
      typeof existingRow.preferences === "object" &&
      !Array.isArray(existingRow.preferences)
        ? (existingRow.preferences as Record<string, unknown>)
        : {};

    const resetPrefs = {
      ...existingPrefs,
      onboarding_step: 0,
      onboarding_completed: false,
      onboarding_status: "not_started",
      onboarding_completed_at: null,
      onboarding_restarted_at: nowIso,
      updated_at: nowIso,
    };

    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        onboarding_completed: false,
        onboarding_step: 0,
        preferences: resetPrefs,
        updatedAt: nowIso,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);

    await Promise.allSettled([
      context.firebase.from("user_onboarding_profiles").upsert(
        {
          id: context.userId,
          user_id: context.userId,
          onboarding_completed: false,
          onboarding_completed_at: null,
          updated_at: nowIso,
        },
        { onConflict: "id" },
      ),
      context.firebase.from("onboarding_progress").upsert(
        {
          id: context.userId,
          user_id: context.userId,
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
      ),
    ]);

    return { ok: true as const, restartedAt: nowIso };
  });

export const getMyTheme = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.firebase
      .from("profiles")
      .select("theme, theme_updated_at")
      .eq("id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const raw = (data as { theme?: string | null; theme_updated_at?: string | null } | null)?.theme;
    if (!raw || typeof raw !== "string") {
      return { themeId: null, scheme: null, updatedAt: null };
    }
    const [rawId, rawScheme] = raw.trim().toLowerCase().split(":");
    const normalized = isMealMateThemeId(rawId) ? rawId : normalizeThemeId(rawId);
    const scheme = rawScheme === "light" || rawScheme === "dark" ? rawScheme : null;
    const updatedAt =
      (data as { theme_updated_at?: string | null } | null)?.theme_updated_at ?? null;
    const selected = getMealMateTheme(normalized);
    if (selected.premium) {
      const access = await loadPremiumService()
        .then((service) => service.verifyAccountAccess(context.userId, undefined, context.claims))
        .catch(() => null);
      if (!access?.isPremium) {
        // Keep the premium preference on the account, but never paint a locked theme.
        return {
          themeId: "classic-light" as const,
          scheme: null,
          updatedAt,
          fallbackFrom: normalized,
        };
      }
    }
    return { themeId: normalized, scheme, updatedAt };
  });

export const saveMyTheme = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        themeId: z.string().min(2).max(40),
        scheme: z.enum(["light", "dark"]).optional(),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const theme = getMealMateTheme(data.themeId);
    if (theme.premium) {
      const { verifyAccountAccess } = await loadPremiumService();
      const access = await verifyAccountAccess(context.userId, undefined, context.claims);
      if (!access.isPremium) {
        throw new Error(
          `PREMIUM_REQUIRED: Upgrade to MealMate Premium to save the ${theme.name} theme to your account.`,
        );
      }
    }

    const storedTheme =
      theme.premium && data.scheme && data.scheme !== theme.colorScheme
        ? `${theme.id}:${data.scheme}`
        : theme.id;
    const updatedAt = new Date().toISOString();
    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        theme: storedTheme,
        theme_updated_at: updatedAt,
        updatedAt,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true, themeId: theme.id, scheme: data.scheme ?? theme.colorScheme, updatedAt };
  });

const appSettingsSchema = z.object({
  units: z.enum(["metric", "imperial"]).optional(),
  locale: z.string().min(2).max(12).optional(),
  font: z.string().min(2).max(24).optional(),
  currency: z.string().min(3).max(3).optional(),
  voice_preferences: z
    .object({
      voiceResponses: z.boolean(),
      isMuted: z.boolean(),
      speechSpeed: z.string().min(1).max(8),
    })
    .optional(),
  notification_preferences: z
    .object({
      mealReminders: z.boolean(),
      recipeAlerts: z.boolean(),
      planningReminders: z.boolean(),
      promoAlerts: z.boolean(),
      pantryExpiryReminders: z.boolean().optional(),
      weeklyInspiration: z.boolean().optional(),
      mealPlanSummaries: z.boolean().optional(),
      challengeReminders: z.boolean().optional(),
      frequency: z.enum(["daily", "weekly", "essential_only"]).optional(),
      analyticsConsent: z.boolean().optional(),
      pushEnabled: z.boolean().optional(),
    })
    .optional(),
});

export type AppSettingsPayload = z.infer<typeof appSettingsSchema>;

export const getMyAppSettings = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { loadFirebaseAdmin } = await import("@/lib/firebase-admin-access");
    const { getFirebaseAdminFirestore } = await loadFirebaseAdmin();
    const db = getFirebaseAdminFirestore();
    const [userSnap, notifSnap] = await Promise.all([
      db.collection("users").doc(context.userId).get(),
      db
        .collection("users")
        .doc(context.userId)
        .collection("notification_settings")
        .doc("preferences")
        .get(),
    ]);
    const userData = userSnap.data() ?? {};
    const notifData = notifSnap.data() ?? {};
    const storedNotif =
      userData["notification_preferences"] &&
      typeof userData["notification_preferences"] === "object"
        ? (userData["notification_preferences"] as Record<string, unknown>)
        : {};
    const storedVoice =
      userData["voice_preferences"] && typeof userData["voice_preferences"] === "object"
        ? (userData["voice_preferences"] as Record<string, unknown>)
        : {};

    const promoAlerts =
      typeof notifData["promoAlerts"] === "boolean"
        ? notifData["promoAlerts"]
        : typeof notifData["productUpdatesEnabled"] === "boolean"
          ? notifData["productUpdatesEnabled"]
          : typeof storedNotif["promoAlerts"] === "boolean"
            ? storedNotif["promoAlerts"]
            : false;

    return {
      units: userData["units"] === "imperial" ? ("imperial" as const) : ("metric" as const),
      locale: typeof userData["locale"] === "string" ? userData["locale"] : null,
      font: typeof userData["font"] === "string" ? userData["font"] : null,
      currency: typeof userData["currency"] === "string" ? userData["currency"] : null,
      voice_preferences: {
        voiceResponses:
          typeof storedVoice["voiceResponses"] === "boolean" ? storedVoice["voiceResponses"] : true,
        isMuted: typeof storedVoice["isMuted"] === "boolean" ? storedVoice["isMuted"] : false,
        speechSpeed:
          typeof storedVoice["speechSpeed"] === "string" ? storedVoice["speechSpeed"] : "1.0",
      },
      notification_preferences: {
        mealReminders:
          typeof notifData["mealReminders"] === "boolean"
            ? notifData["mealReminders"]
            : typeof storedNotif["mealReminders"] === "boolean"
              ? storedNotif["mealReminders"]
              : true,
        recipeAlerts:
          typeof notifData["recipeAlerts"] === "boolean"
            ? notifData["recipeAlerts"]
            : typeof storedNotif["recipeAlerts"] === "boolean"
              ? storedNotif["recipeAlerts"]
              : true,
        planningReminders:
          typeof notifData["planningReminders"] === "boolean"
            ? notifData["planningReminders"]
            : typeof storedNotif["planningReminders"] === "boolean"
              ? storedNotif["planningReminders"]
              : true,
        promoAlerts,
        pantryExpiryReminders:
          typeof notifData["pantryExpiryReminders"] === "boolean"
            ? notifData["pantryExpiryReminders"]
            : typeof storedNotif["pantryExpiryReminders"] === "boolean"
              ? storedNotif["pantryExpiryReminders"]
              : true,
        weeklyInspiration:
          typeof notifData["weeklyInspiration"] === "boolean"
            ? notifData["weeklyInspiration"]
            : typeof storedNotif["weeklyInspiration"] === "boolean"
              ? storedNotif["weeklyInspiration"]
              : true,
        mealPlanSummaries:
          typeof notifData["mealPlanSummaries"] === "boolean"
            ? notifData["mealPlanSummaries"]
            : typeof storedNotif["mealPlanSummaries"] === "boolean"
              ? storedNotif["mealPlanSummaries"]
              : true,
        challengeReminders:
          typeof notifData["challengeReminders"] === "boolean"
            ? notifData["challengeReminders"]
            : typeof storedNotif["challengeReminders"] === "boolean"
              ? storedNotif["challengeReminders"]
              : false,
        frequency:
          notifData["frequency"] === "daily" ||
          notifData["frequency"] === "weekly" ||
          notifData["frequency"] === "essential_only"
            ? notifData["frequency"]
            : storedNotif["frequency"] === "daily" ||
                storedNotif["frequency"] === "weekly" ||
                storedNotif["frequency"] === "essential_only"
              ? storedNotif["frequency"]
              : ("weekly" as const),
        analyticsConsent:
          typeof notifData["analyticsConsent"] === "boolean"
            ? notifData["analyticsConsent"]
            : typeof storedNotif["analyticsConsent"] === "boolean"
              ? storedNotif["analyticsConsent"]
              : true,
        pushEnabled: notifData["pushEnabled"] === true,
      },
    };
  });

export const saveMyAppSettings = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) => appSettingsSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { loadFirebaseAdmin } = await import("@/lib/firebase-admin-access");
    const { getFirebaseAdminFirestore } = await loadFirebaseAdmin();
    const db = getFirebaseAdminFirestore();
    const nowIso = new Date().toISOString();

    const userPatch: Record<string, unknown> = {
      id: context.userId,
      updatedAt: nowIso,
      updated_at: nowIso,
    };
    if (data.units !== undefined) userPatch["units"] = data.units;
    if (data.locale !== undefined) userPatch["locale"] = data.locale;
    if (data.font !== undefined) userPatch["font"] = data.font;
    if (data.currency !== undefined) userPatch["currency"] = data.currency;
    if (data.voice_preferences !== undefined) {
      userPatch["voice_preferences"] = data.voice_preferences;
    }
    if (data.notification_preferences !== undefined) {
      userPatch["notification_preferences"] = data.notification_preferences;
    }

    const writes: Promise<unknown>[] = [
      db.collection("users").doc(context.userId).set(userPatch, { merge: true }),
    ];

    if (data.notification_preferences) {
      const np = data.notification_preferences;
      writes.push(
        db
          .collection("users")
          .doc(context.userId)
          .collection("notification_settings")
          .doc("preferences")
          .set(
            {
              mealReminders: np.mealReminders,
              recipeAlerts: np.recipeAlerts,
              planningReminders: np.planningReminders,
              promoAlerts: np.promoAlerts,
              productUpdatesEnabled: np.promoAlerts,
              ...(typeof np.pantryExpiryReminders === "boolean"
                ? { pantryExpiryReminders: np.pantryExpiryReminders }
                : {}),
              ...(typeof np.weeklyInspiration === "boolean"
                ? { weeklyInspiration: np.weeklyInspiration }
                : {}),
              ...(typeof np.mealPlanSummaries === "boolean"
                ? { mealPlanSummaries: np.mealPlanSummaries }
                : {}),
              ...(typeof np.challengeReminders === "boolean"
                ? { challengeReminders: np.challengeReminders }
                : {}),
              ...(np.frequency ? { frequency: np.frequency } : {}),
              ...(typeof np.analyticsConsent === "boolean"
                ? { analyticsConsent: np.analyticsConsent }
                : {}),
              ...(typeof np.pushEnabled === "boolean"
                ? { pushEnabled: np.promoAlerts && np.pushEnabled }
                : {}),
              updatedAt: nowIso,
            },
            { merge: true },
          ),
      );
    }

    await Promise.all(writes);
    return { ok: true as const, updatedAt: nowIso };
  });

export const saveMyProfileInfo = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        displayName: z.string().max(100).nullable().optional(),
        photoURL: z.string().max(131072).nullable().optional(),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const nowIso = new Date().toISOString();
    const displayName = data.displayName?.trim() || null;
    const photoURL = data.photoURL?.trim() || null;
    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        ...(data.displayName !== undefined
          ? { displayName: displayName ?? "", name: displayName ?? "" }
          : {}),
        ...(data.photoURL !== undefined ? { photoURL: photoURL ?? "" } : {}),
        updatedAt: nowIso,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const, displayName, photoURL };
  });

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const { loadFirebaseAdmin } = await import("@/lib/firebase-admin-access");
    const { getFirebaseAdminFirestore } = await loadFirebaseAdmin();
    const db = getFirebaseAdminFirestore();
    const uid = context.userId;

    const subcollections = [
      "favorites",
      "grocery",
      "pantry",
      "mealPlans",
      "nutritionLogs",
      "conversations",
      "plannerTemplates",
      "collections",
      "weeklyGoals",
      "notifications",
      "notification_settings",
      "push_tokens",
    ];

    for (const sub of subcollections) {
      const snap = await db.collection("users").doc(uid).collection(sub).get();
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = db.batch();
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }

    await Promise.all([
      db
        .collection("user_onboarding_profiles")
        .doc(uid)
        .delete()
        .catch(() => undefined),
      db
        .collection("onboarding_answers")
        .doc(uid)
        .delete()
        .catch(() => undefined),
      db
        .collection("onboarding_progress")
        .doc(uid)
        .delete()
        .catch(() => undefined),
      db.collection("users").doc(uid).delete(),
    ]);

    return { ok: true as const };
  });
