import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "@/hooks/use-session";
import {
  EMPTY_PREFERENCES,
  PREFERENCES_EVENT,
  clearLocalPreferences,
  normalizePreferences,
  readLocalPreferences,
  writeLocalPreferences,
  type FoodPreferences,
} from "@/lib/preferences";
import { getMyPreferences, saveMyPreferences } from "@/lib/preferences.functions";
import {
  readClientProfilePreferences,
  writeClientProfilePreferences,
} from "@/lib/client-profile-prefs";

/**
 * Preferences work for guests (local only) and sync up to the profile
 * whenever a session exists. Account-scoped storage prevents cross-account leakage.
 */
export function usePreferences() {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [prefs, setPrefs] = useState<FoodPreferences | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sync = () => setPrefs(readLocalPreferences(userId));
    window.addEventListener(PREFERENCES_EVENT, sync);
    window.addEventListener("storage", sync);
    sync();
    setLoading(false);
    return () => {
      window.removeEventListener(PREFERENCES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [userId]);

  // On sign-in: pull remote profile (with client Firestore fallback), and only push local
  // if it belongs to this same user and remote has not completed or explicitly restarted.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const local = readLocalPreferences(userId);
        let remote: FoodPreferences | null = null;
        try {
          remote = await getMyPreferences();
          if (!remote) {
            remote = await readClientProfilePreferences(userId).catch(() => null);
          }
        } catch {
          remote = await readClientProfilePreferences(userId).catch(() => null);
        }
        if (cancelled) return;

        if (remote?.onboarding_completed) {
          const remoteNewerOrEqual =
            !local?.updated_at ||
            !remote.updated_at ||
            remote.updated_at >= local.updated_at ||
            !local.onboarding_completed;
          if (remoteNewerOrEqual) {
            writeLocalPreferences(remote, userId);
            setPrefs(remote);
          } else if (local) {
            const { updated_at: _drop, ...rest } = local;
            await saveMyPreferences({ data: { ...rest, onboarding_completed: true } });
            writeLocalPreferences(local, userId);
            setPrefs(local);
          }
          return;
        }

        if (remote?.onboarding_restarted_at) {
          writeLocalPreferences(remote, userId);
          setPrefs(remote);
          return;
        }

        const localBelongsToUserAndNewer =
          local?.onboarding_completed &&
          (!remote?.onboarding_completed || (local.updated_at ?? "") > (remote?.updated_at ?? ""));
        if (localBelongsToUserAndNewer && local) {
          const { updated_at: _drop, ...rest } = local;
          await saveMyPreferences({ data: rest });
        } else if (remote) {
          writeLocalPreferences(remote, userId);
          setPrefs(remote);
        }
      } catch {
        // Offline or not provisioned yet — scoped local answers still apply.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const save = useCallback(
    async (next: FoodPreferences) => {
      const keepCompleted = Boolean(prefs?.onboarding_completed || next.onboarding_completed);
      const nextPayload: FoodPreferences = {
        ...next,
        onboarding_completed: keepCompleted,
        onboarding_status: keepCompleted ? "completed" : next.onboarding_status,
        onboarding_completed_at: keepCompleted
          ? (next.onboarding_completed_at ??
            prefs?.onboarding_completed_at ??
            new Date().toISOString())
          : (next.onboarding_completed_at ?? null),
      };
      writeLocalPreferences(nextPayload, userId);
      setPrefs(nextPayload);
      if (userId) {
        const { updated_at: _drop, ...rest } = nextPayload;
        try {
          await saveMyPreferences({ data: rest });
        } catch (err) {
          const savedDirect = await writeClientProfilePreferences(userId, nextPayload).catch(
            () => false,
          );
          if (!savedDirect) {
            console.error("[preferences] save failed", err);
            throw err;
          }
        }
      }
    },
    [userId, prefs],
  );

  const reset = useCallback(() => {
    clearLocalPreferences(userId);
    setPrefs(null);
  }, [userId]);

  const preferences = useMemo(
    () => (prefs ? normalizePreferences(prefs) : EMPTY_PREFERENCES),
    [prefs],
  );

  return {
    preferences,
    hasPreferences: Boolean(prefs?.onboarding_completed),
    loading,
    save,
    reset,
  };
}
