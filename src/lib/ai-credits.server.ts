// Server-only: consumes one Mia AI request against the user's plan allowance.
// The counting happens atomically in the database (consume_ai_credit), so the
// limit cannot be bypassed by refreshing, reinstalling or editing app state.

import { MIA_FREE_LIMIT_MESSAGE, RECIPE_FREE_LIMIT_MESSAGE } from "@/lib/freemium";
import { getFirebaseAdminConfigStatus } from "@/server/firebase-admin";

export type AiFeature = "mia" | "recipe";

let warnedUnmeteredInProduction = false;

function localModelUnmetered(): boolean {
  if (process.env["MMI_LOCAL_UNMETERED"] !== "true") return false;
  const productionRuntime =
    process.env["VERCEL"] === "1" ||
    Boolean(process.env["VERCEL_ENV"]) ||
    process.env["NODE_ENV"] === "production" ||
    process.env["MMI_INFERENCE_PROFILE"] === "production-vllm";
  if (productionRuntime) {
    if (!warnedUnmeteredInProduction) {
      warnedUnmeteredInProduction = true;
      console.warn(
        "[ai-credits] Ignoring MMI_LOCAL_UNMETERED in production; quota enforcement stays enabled.",
      );
    }
    return false;
  }
  if (!process.env["MMI_LOCAL_ENDPOINT"]?.trim()) return false;
  // A configured Firebase Admin instance means the real quota path is
  // available. The escape hatch is only for a local runtime without it.
  return !getFirebaseAdminConfigStatus().configured;
}

export type AiCreditOutcome = {
  allowed: true;
  premium: boolean;
  used?: number;
  limit?: number;
  remaining?: number;
  resetsAt?: string | null;
};

export class AiLimitError extends Error {
  constructor(
    public reason: "daily" | "monthly" | "free_limit",
    public resetsAt: string | null,
    public quota?: { used?: number; limit?: number; remaining?: number },
    public feature: AiFeature = "mia",
  ) {
    const when = resetsAt
      ? new Date(resetsAt).toLocaleString("en-ZA", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }) + " UTC"
      : "soon";
    super(
      reason === "free_limit"
        ? feature === "recipe"
          ? RECIPE_FREE_LIMIT_MESSAGE
          : MIA_FREE_LIMIT_MESSAGE
        : reason === "daily"
          ? `MEALMATE_LIMIT_AI_DAILY: You've used today's allowance. It resets ${when}. Upgrade to MealMate Premium for more.`
          : `MEALMATE_LIMIT_AI_MONTHLY: You've used this month's allowance. It resets ${when}. Upgrade to MealMate Premium for more.`,
    );
  }
}

export async function requireAiCredit(
  userId: string,
  options?: {
    allowFreeTier?: boolean;
    deviceFingerprint?: string;
    email?: string | null;
    feature?: AiFeature;
  },
): Promise<AiCreditOutcome> {
  if (localModelUnmetered()) return { allowed: true, premium: false };
  const adminStatus = getFirebaseAdminConfigStatus();
  if (!adminStatus.configured && process.env.NODE_ENV !== "production") {
    console.warn(
      "[ai-credits] Firebase Admin is not configured; allowing the request without quota enforcement.",
    );
    return { allowed: true, premium: false };
  }
  const { firebaseAdmin } = await import("@/server/firebase-admin");
  const feature = options?.feature ?? "mia";
  const { data, error } = await firebaseAdmin.rpc("consume_ai_credit", {
    _user_id: userId,
    _allow_free_tier: options?.allowFreeTier === true,
    _device_fingerprint: options?.deviceFingerprint ?? null,
    _email: options?.email ?? null,
    _feature: feature,
  });
  if (error) throw new Error(`Could not check your Mia AI allowance: ${error.message}`);
  const r = data as {
    allowed: boolean;
    premium?: boolean;
    reason?: "daily" | "monthly" | "free_limit";
    resets_at?: string | null;
    used?: number;
    limit?: number;
    remaining?: number;
  } | null;
  if (!r?.allowed) {
    throw new AiLimitError(
      r?.reason ?? "daily",
      r?.resets_at ?? null,
      {
        used: r?.used,
        limit: r?.limit,
        remaining: r?.remaining,
      },
      feature,
    );
  }
  return {
    allowed: true,
    premium: r.premium !== false,
    used: r.used,
    limit: r.limit,
    remaining: r.remaining,
    resetsAt: r.resets_at ?? null,
  };
}

/**
 * Checks the free allowance before an expensive generation. The credit is still
 * consumed only after a valid result exists, so failed generations stay free.
 */
export async function assertAiCreditAvailable(
  userId: string,
  options: {
    feature: AiFeature;
    email?: string | null;
    deviceFingerprint?: string;
  },
): Promise<void> {
  if (localModelUnmetered()) return;
  const adminStatus = getFirebaseAdminConfigStatus();
  if (!adminStatus.configured && process.env.NODE_ENV !== "production") {
    return;
  }
  const { firebaseAdmin } = await import("@/server/firebase-admin");
  const { data, error } = await firebaseAdmin.rpc("get_free_quota", {
    _user_id: userId,
    _feature: options.feature,
    _device_fingerprint: options.deviceFingerprint ?? null,
    _email: options.email ?? null,
  });
  if (error) return;
  const quota = data as {
    isPremium?: boolean;
    freeUsed?: number;
    freeLimit?: number;
    freeRemaining?: number;
    resetsAt?: string | null;
  } | null;
  if (!quota || quota.isPremium) return;
  if (Number(quota.freeRemaining ?? 0) > 0) return;
  throw new AiLimitError(
    "free_limit",
    quota.resetsAt ?? null,
    {
      used: quota.freeUsed,
      limit: quota.freeLimit,
      remaining: 0,
    },
    options.feature,
  );
}
