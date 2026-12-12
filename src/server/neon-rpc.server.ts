import { createHash } from "node:crypto";
import {
  getCounter,
  getDocument,
  incrementCounter,
  queryDocuments,
  updateDocument,
} from "@/server/neon-documents.server";

type DbResult<T = unknown> = { data: T; error: Error | null; count?: number | null };

const FREE_DAILY_LIMITS = { mia: 3, recipe: 2 } as const;
const TRIAL_DAILY_FAIR_USE_LIMIT = 25;
const PAID_DAILY_FAIR_USE_LIMIT = 150;

type FreeFeature = keyof typeof FREE_DAILY_LIMITS;

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfUtcMonth(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function normalizeFreeFeature(value: unknown): FreeFeature {
  return String(value ?? "mia").toLowerCase() === "recipe" ? "recipe" : "mia";
}

function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeEmail(email: unknown) {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.includes("@") ? trimmed : null;
}

function normalizeDeviceFp(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= 12 ? trimmed.slice(0, 256) : null;
}

async function resolveQuotaEmail(userId: string, provided?: unknown) {
  const direct = normalizeEmail(provided);
  if (direct) return direct;
  try {
    const profile = await getDocument("users", userId);
    return normalizeEmail(profile?.["email"]);
  } catch {
    return null;
  }
}

async function premiumActive(userId: string) {
  if (!userId) return false;
  const { verifyAccountAccess } = await import("@/server/revenuecat");
  return (await verifyAccountAccess(userId)).isPremium;
}

export async function runNeonRpc(
  name: string,
  args: Record<string, unknown> = {},
): Promise<DbResult<any>> {
  try {
    switch (name) {
      case "check_rate_limit": {
        const bucket = String(args["_bucket"] ?? "default");
        const identifier = String(args["_identifier"] ?? "");
        const max = Math.max(1, Number(args["_max_per_minute"] ?? 1));
        if (!identifier) return { data: true, error: null };
        const minute = Math.floor(Date.now() / 60_000);
        const value = await incrementCounter("rate_limits", `${bucket}:${identifier}:${minute}`, {
          limit: max,
        });
        return { data: value !== null, error: null };
      }

      case "consume_ai_credit":
      case "consume_image_credit": {
        const userId = String(args["_user_id"] ?? "");
        const dayStart = startOfUtcDay();
        const nextDayIso = new Date(dayStart.getTime() + 86_400_000).toISOString();
        if (!userId) {
          return {
            data: { allowed: false, reason: "daily", resets_at: nextDayIso },
            error: null,
          };
        }
        const { verifyAccountAccess, requireActivePremium } = await import("@/server/revenuecat");
        let access: Awaited<ReturnType<typeof verifyAccountAccess>>;
        try {
          access = await verifyAccountAccess(userId);
        } catch (error) {
          if (name === "consume_ai_credit" && args["_allow_free_tier"] === true) {
            access = { isPremium: false, trialActive: false } as Awaited<
              ReturnType<typeof verifyAccountAccess>
            >;
          } else {
            throw error;
          }
        }
        const dayKey = dayStart.toISOString().slice(0, 10);

        if (access.isPremium) {
          if (access.tier === "admin") {
            return { data: { allowed: true, premium: true, tier: "admin" }, error: null };
          }
          const isTrial = Boolean(access.trialActive);
          const dailyLimit = isTrial ? TRIAL_DAILY_FAIR_USE_LIMIT : PAID_DAILY_FAIR_USE_LIMIT;
          const featureKey = isTrial ? "ai_trial" : "ai_paid";
          const key = `${userId}_${featureKey}_${dayKey}`;
          const used = await incrementCounter("usage_limits", key, { limit: dailyLimit });
          if (used === null) {
            return {
              data: {
                allowed: false,
                reason: "daily",
                resets_at: nextDayIso,
                used: dailyLimit,
                limit: dailyLimit,
                remaining: 0,
              },
              error: null,
            };
          }
          return {
            data: {
              allowed: true,
              premium: true,
              trial: isTrial,
              tier: isTrial ? "trial" : "paid",
              used,
              limit: dailyLimit,
              remaining: Math.max(0, dailyLimit - used),
            },
            error: null,
          };
        }

        if (name !== "consume_ai_credit" || args["_allow_free_tier"] !== true) {
          await requireActivePremium(userId);
          return { data: { allowed: true, premium: true }, error: null };
        }

        const feature = normalizeFreeFeature(args["_feature"]);
        const dailyLimit = FREE_DAILY_LIMITS[feature];
        const email = await resolveQuotaEmail(userId, args["_email"]);
        const deviceFp = normalizeDeviceFp(args["_device_fingerprint"]);
        const keys = [
          `${feature}_${dayKey}_uid_${userId}`,
          ...(email ? [`${feature}_${dayKey}_email_${sha256Hex(email)}`] : []),
          ...(deviceFp ? [`${feature}_${dayKey}_device_${sha256Hex(deviceFp)}`] : []),
        ];
        const used = Math.max(
          ...(await Promise.all(keys.map((key) => getCounter("free_daily_quotas", key)))),
        );
        if (used >= dailyLimit) {
          return {
            data: {
              allowed: false,
              reason: "free_limit",
              feature,
              resets_at: nextDayIso,
              used,
              limit: dailyLimit,
              remaining: 0,
            },
            error: null,
          };
        }
        const next = used + 1;
        for (const key of keys) {
          await incrementCounter("free_daily_quotas", key, { amount: 1 });
        }
        return {
          data: {
            allowed: true,
            premium: false,
            trial: false,
            tier: "free",
            feature,
            resets_at: nextDayIso,
            used: next,
            limit: dailyLimit,
            remaining: Math.max(0, dailyLimit - next),
          },
          error: null,
        };
      }

      case "get_mia_quota":
      case "get_free_quota": {
        const userId = String(args["_user_id"] ?? "");
        const feature = normalizeFreeFeature(args["_feature"]);
        const dailyLimit = FREE_DAILY_LIMITS[feature];
        const dayKey = startOfUtcDay().toISOString().slice(0, 10);
        const resetsAt = new Date(startOfUtcDay().getTime() + 86_400_000).toISOString();
        if (!userId) {
          return {
            data: {
              isPremium: false,
              trialActive: false,
              feature,
              freeUsed: 0,
              freeLimit: dailyLimit,
              freeRemaining: dailyLimit,
              resetsAt,
            },
            error: null,
          };
        }
        const { verifyAccountAccess } = await import("@/server/revenuecat");
        const access = await verifyAccountAccess(userId);
        if (access.isPremium) {
          return {
            data: {
              isPremium: true,
              trialActive: Boolean(access.trialActive),
              feature,
              freeUsed: 0,
              freeLimit: dailyLimit,
              freeRemaining: dailyLimit,
              resetsAt,
            },
            error: null,
          };
        }
        const email = await resolveQuotaEmail(userId, args["_email"]);
        const deviceFp = normalizeDeviceFp(args["_device_fingerprint"]);
        const keys = [
          `${feature}_${dayKey}_uid_${userId}`,
          ...(email ? [`${feature}_${dayKey}_email_${sha256Hex(email)}`] : []),
          ...(deviceFp ? [`${feature}_${dayKey}_device_${sha256Hex(deviceFp)}`] : []),
        ];
        const used = Math.min(
          dailyLimit,
          Math.max(...(await Promise.all(keys.map((key) => getCounter("free_daily_quotas", key))))),
        );
        return {
          data: {
            isPremium: false,
            trialActive: false,
            feature,
            freeUsed: used,
            freeLimit: dailyLimit,
            freeRemaining: Math.max(0, dailyLimit - used),
            resetsAt,
          },
          error: null,
        };
      }

      case "increment_dish_search": {
        const dish = String(args["_name"] ?? "")
          .trim()
          .toLowerCase();
        if (!dish) return { data: 0, error: null };
        const value = await incrementCounter("dish_searches", dish);
        return { data: value ?? 0, error: null };
      }

      case "is_premium":
        return { data: await premiumActive(String(args["_user_id"] ?? "")), error: null };

      case "setting_int": {
        const key = String(args["_key"] ?? "");
        const setting = await getDocument("app_settings", key);
        return { data: Number(setting?.["value"] ?? args["_default"] ?? 0), error: null };
      }

      case "recalc_recipe_rating": {
        const recipeId = String(args["_recipe_id"] ?? "");
        const ratings = await queryDocuments("recipe_ratings", {
          filters: [{ field: "recipe_id", operator: "eq", value: recipeId }],
        });
        const values = ratings.data
          .map((row) => Number(row.rating))
          .filter((value) => Number.isFinite(value));
        const average = values.length
          ? values.reduce((sum, value) => sum + value, 0) / values.length
          : 0;
        await updateDocument("recipes", recipeId, {
          rating: average,
          rating_count: values.length,
        });
        return { data: null, error: null };
      }

      case "my_ai_usage": {
        const userId = String(args["_user_id"] ?? "");
        const dayKey = startOfUtcDay().toISOString().slice(0, 10);
        const monthKey = startOfUtcMonth().toISOString().slice(0, 7);
        const [daily, monthly, favorites, plans] = await Promise.all([
          queryDocuments("usage_limits", {
            filters: [
              { field: "user_id", operator: "eq", value: userId },
              { field: "feature_key", operator: "eq", value: "ai_chat" },
              { field: "period_key", operator: "eq", value: dayKey },
            ],
            limit: 1,
          }),
          queryDocuments("usage_limits", {
            filters: [
              { field: "user_id", operator: "eq", value: userId },
              { field: "feature_key", operator: "eq", value: "ai_month" },
              { field: "period_key", operator: "eq", value: monthKey },
            ],
            limit: 1,
          }),
          queryDocuments("favorites", {
            filters: [{ field: "user_id", operator: "eq", value: userId }],
            count: true,
            head: true,
          }),
          queryDocuments("meal_plans", {
            filters: [{ field: "user_id", operator: "eq", value: userId }],
            count: true,
            head: true,
          }),
        ]);
        return {
          data: {
            day_used: Number(daily.data[0]?.count ?? 0),
            day_max: 10,
            month_used: Number(monthly.data[0]?.count ?? 0),
            month_max: null,
            favorites_used: favorites.count ?? 0,
            favorites_max: null,
            plans_used: plans.count ?? 0,
            plans_max: null,
            day_resets_at: new Date(startOfUtcDay().getTime() + 86_400_000).toISOString(),
            month_resets_at: new Date(
              Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1),
            ).toISOString(),
          },
          error: null,
        };
      }

      default:
        return { data: null, error: new Error(`Unsupported Neon operation: ${name}`) };
    }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}
