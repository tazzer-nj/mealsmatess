import { randomUUID } from "node:crypto";
import {
  deleteDocument,
  getDocument,
  queryDocuments,
  setDocument,
  updateDocument,
  type DocumentFilter,
  type DocumentOrder,
  type DocumentRow,
} from "@/server/neon-documents.server";

type Row = Record<string, any> & { id: string };
type DbResult<T = unknown> = { data: T; error: Error | null; count?: number | null };

const USER_SUBCOLLECTIONS: Record<string, string> = {
  favorites: "favorites",
  grocery_items: "grocery",
  pantry_items: "pantry",
  meal_plans: "mealPlans",
  nutrition_logs: "nutritionLogs",
  conversations: "conversations",
  planner_templates: "plannerTemplates",
  collections: "collections",
  weekly_goals: "weeklyGoals",
  notifications: "notifications",
  notification_settings: "notification_settings",
  push_tokens: "push_tokens",
};

const USER_OWNED_FIELDS: Record<string, string> = {
  profiles: "id",
  user_onboarding_profiles: "user_id",
  onboarding_answers: "user_id",
  onboarding_progress: "user_id",
  user_acquisition_sources: "user_id",
  analytics_events: "user_id",
  user_activity: "user_id",
  favorites: "user_id",
  grocery_items: "user_id",
  pantry_items: "user_id",
  meal_plans: "user_id",
  nutrition_logs: "user_id",
  conversations: "user_id",
  planner_templates: "user_id",
  collections: "user_id",
  weekly_goals: "user_id",
  notifications: "user_id",
  notification_settings: "user_id",
  push_tokens: "user_id",
  recipe_ratings: "user_id",
  recently_viewed: "user_id",
  follows: "follower_id",
  posts: "author_id",
  post_comments: "user_id",
  post_likes: "user_id",
  post_saves: "user_id",
  restaurant_orders: "customer_id",
  feedback_reports: "user_id",
};

const PUBLIC_READ_TABLES = new Set([
  "recipes",
  "restaurants",
  "restaurant_locations",
  "menu_items",
  "restaurant_promotions",
  "announcements",
  "ad_placements",
]);

const PREMIUM_TABLES = new Set([
  "favorites",
  "grocery_items",
  "pantry_items",
  "meal_plans",
  "nutrition_logs",
  "recipes",
  "recipe_ratings",
  "recently_viewed",
]);

function tablePath(table: string, userId?: string) {
  if (table === "profiles") return userId ? `users` : "users";
  const subcollection = USER_SUBCOLLECTIONS[table];
  if (subcollection && userId) return `users/${userId}/${subcollection}`;
  return table;
}

function documentKey(table: string, row: Record<string, unknown>) {
  if (table === "profiles") return String(row["id"] ?? "");
  if (table === "app_settings" || table === "feature_flags") return String(row["key"] ?? "");
  if (table === "dish_searches") return String(row["name"] ?? "");
  if (table === "admin_allowlist") return String(row["email"] ?? "").toLowerCase();
  if ((table === "subscription_events" || table === "payments") && row["rc_event_id"])
    return String(row["rc_event_id"]);
  return String(row["id"] ?? randomUUID());
}

function stripUndefined(values: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

function comparable(value: unknown) {
  if (value instanceof Date) return value.getTime();
  return value;
}

function matches(row: Row, filter: DocumentFilter) {
  const left = comparable(row[filter.field]);
  const right = comparable(filter.value);
  switch (filter.operator) {
    case "eq":
      return left === right;
    case "neq":
      return left !== right;
    case "gt":
      return (left as any) > (right as any);
    case "gte":
      return (left as any) >= (right as any);
    case "lt":
      return (left as any) < (right as any);
    case "lte":
      return (left as any) <= (right as any);
    case "in":
      return Array.isArray(filter.value) && filter.value.includes(left);
    case "is":
      return filter.value === null ? left == null : left === filter.value;
    case "ilike":
    case "like": {
      const term = String(filter.value ?? "")
        .replaceAll("%", "")
        .toLowerCase();
      return String(left ?? "")
        .toLowerCase()
        .includes(term);
    }
    case "contains":
      return (
        Array.isArray(left) && Array.isArray(right) && right.every((value) => left.includes(value))
      );
    case "not.is":
      return filter.value === null ? left != null : left !== filter.value;
    case "not.eq":
      return left !== right;
    default:
      return false;
  }
}

export class NeonTableQuery implements PromiseLike<DbResult<any>> {
  private filters: DocumentFilter[] = [];
  private sort: DocumentOrder[] = [];
  private maxRows: number | undefined;
  private rowRange: [number, number] | undefined;
  private action: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private values: Record<string, unknown> | Record<string, unknown>[] = {};
  private selected = false;
  private singleMode: "single" | "maybeSingle" | null = null;
  private countMode = false;
  private headMode = false;
  private conflictFields: string[] = [];

  constructor(
    private readonly table: string,
    private readonly userId?: string,
    private readonly verifiedPremium = false,
    private readonly enforcePremium = true,
  ) {}

  private get scopedFilters(): DocumentFilter[] {
    if (!this.userId) return this.filters;
    // These live under users/{uid}/... so the document path already scopes them.
    if (USER_SUBCOLLECTIONS[this.table]) return this.filters;
    const ownerField = USER_OWNED_FIELDS[this.table];
    if (ownerField)
      return [...this.filters, { field: ownerField, operator: "eq", value: this.userId }];
    if (this.table === "user_roles")
      return [...this.filters, { field: "user_id", operator: "eq", value: this.userId }];
    return this.filters;
  }

  private assertUserAccess(rows: Record<string, unknown>[]) {
    if (!this.userId) return;
    if (USER_SUBCOLLECTIONS[this.table]) return;
    const ownerField = USER_OWNED_FIELDS[this.table];
    if (ownerField) {
      if (rows.some((row) => row[ownerField] !== this.userId)) {
        throw new Error(`Forbidden: ${this.table} records must belong to the signed-in user.`);
      }
      return;
    }
    if (this.action !== "select") throw new Error(`Forbidden: users cannot write ${this.table}.`);
    if (!PUBLIC_READ_TABLES.has(this.table) && this.table !== "user_roles") {
      throw new Error(`Forbidden: users cannot read ${this.table}.`);
    }
  }

  select(_columns = "*", options?: { count?: string; head?: boolean }) {
    this.selected = true;
    this.countMode = options?.count === "exact";
    this.headMode = options?.head === true;
    return this;
  }
  eq(field: string, value: unknown) {
    this.filters.push({ field, operator: "eq", value });
    return this;
  }
  neq(field: string, value: unknown) {
    this.filters.push({ field, operator: "neq", value });
    return this;
  }
  gt(field: string, value: unknown) {
    this.filters.push({ field, operator: "gt", value });
    return this;
  }
  gte(field: string, value: unknown) {
    this.filters.push({ field, operator: "gte", value });
    return this;
  }
  lt(field: string, value: unknown) {
    this.filters.push({ field, operator: "lt", value });
    return this;
  }
  lte(field: string, value: unknown) {
    this.filters.push({ field, operator: "lte", value });
    return this;
  }
  in(field: string, value: unknown[]) {
    this.filters.push({ field, operator: "in", value });
    return this;
  }
  is(field: string, value: unknown) {
    this.filters.push({ field, operator: "is", value });
    return this;
  }
  ilike(field: string, value: unknown) {
    this.filters.push({ field, operator: "ilike", value });
    return this;
  }
  like(field: string, value: unknown) {
    this.filters.push({ field, operator: "like", value });
    return this;
  }
  contains(field: string, value: unknown) {
    this.filters.push({ field, operator: "contains", value });
    return this;
  }
  not(field: string, operator: string, value: unknown) {
    this.filters.push({ field, operator: `not.${operator}`, value });
    return this;
  }
  match(values: Record<string, unknown>) {
    for (const [field, value] of Object.entries(values)) this.eq(field, value);
    return this;
  }
  order(field: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.sort.push({
      field,
      ascending: options?.ascending !== false,
      nullsFirst: options?.nullsFirst,
    });
    return this;
  }
  limit(rows: number) {
    this.maxRows = Math.max(0, rows);
    return this;
  }
  range(start: number, end: number) {
    this.rowRange = [Math.max(0, start), Math.max(start, end)];
    return this;
  }
  single() {
    this.singleMode = "single";
    return this.execute();
  }
  maybeSingle() {
    this.singleMode = "maybeSingle";
    return this.execute();
  }
  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.action = "insert";
    this.values = values;
    return this;
  }
  update(values: Record<string, unknown>) {
    this.action = "update";
    this.values = values;
    return this;
  }
  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string },
  ) {
    this.action = "upsert";
    this.values = values;
    this.conflictFields = (options?.onConflict ?? "id").split(",").map((field) => field.trim());
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }

  then<TResult1 = DbResult<any>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<DbResult<any>> {
    try {
      if (
        this.userId &&
        this.enforcePremium &&
        !this.verifiedPremium &&
        PREMIUM_TABLES.has(this.table)
      ) {
        const { requireActivePremium } = await import("@/server/revenuecat");
        await requireActivePremium(this.userId);
      }
      if (this.action === "insert") return await this.insertRows();
      if (this.action === "upsert") return await this.upsertRows();

      this.assertUserAccess([]);
      const filters = this.scopedFilters;
      const offset = this.rowRange?.[0] ?? 0;
      const limit = this.rowRange ? this.rowRange[1] - this.rowRange[0] + 1 : this.maxRows;
      const result = await queryDocuments(tablePath(this.table, this.userId), {
        filters,
        orders: this.sort,
        limit,
        offset,
        count: this.countMode || this.headMode,
        head: this.headMode,
      });

      if (this.action === "update" || this.action === "delete") {
        if (this.filters.length === 0)
          throw new Error(`Refusing an unfiltered ${this.action} on ${this.table}.`);
        if (this.userId && this.action === "update") {
          const ownerField = USER_OWNED_FIELDS[this.table];
          const values = this.values as Record<string, unknown>;
          if (ownerField && values[ownerField] != null && values[ownerField] !== this.userId) {
            throw new Error("Forbidden: record ownership cannot be changed.");
          }
        }
        const values = stripUndefined(this.values as Record<string, unknown>);
        const updated: Row[] = [];
        for (const row of result.data) {
          if (this.action === "delete") {
            await deleteDocument(tablePath(this.table, this.userId), row.id);
          } else {
            await updateDocument(tablePath(this.table, this.userId), row.id, values);
            updated.push({ ...row, ...values } as Row);
          }
        }
        return this.selected
          ? this.rowResult(
              this.action === "update" ? updated : result.data,
              result.count ?? result.data.length,
            )
          : { data: null, error: null, ...(this.countMode ? { count: result.count } : {}) };
      }

      const rows = result.data.filter((row) => filters.every((filter) => matches(row, filter)));
      return this.rowResult(rows, result.count ?? rows.length);
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error(String(error)),
        count: null,
      };
    }
  }

  private rowResult(rows: Row[], count = rows.length): DbResult<any> {
    const counts = this.countMode ? { count } : {};
    if (this.singleMode === "single") {
      if (rows.length !== 1)
        throw new Error(`Expected one ${this.table} record, found ${rows.length}.`);
      return { data: rows[0], error: null, ...counts };
    }
    if (this.singleMode === "maybeSingle") {
      if (rows.length > 1)
        throw new Error(`Expected at most one ${this.table} record, found ${rows.length}.`);
      return { data: rows[0] ?? null, error: null, ...counts };
    }
    return { data: this.headMode ? null : rows, error: null, ...counts };
  }

  private async insertRows(): Promise<DbResult<any>> {
    const inputRows = (Array.isArray(this.values) ? this.values : [this.values]) as Record<
      string,
      unknown
    >[];
    this.assertUserAccess(inputRows);
    const rows: Row[] = [];
    for (const input of inputRows) {
      const id = documentKey(this.table, input);
      if (!id) throw new Error(`A document key is required to write ${this.table}.`);
      const value: Record<string, unknown> = { ...input, id };
      const ownerField = USER_OWNED_FIELDS[this.table];
      if (ownerField && this.userId && value[ownerField] == null) {
        value[ownerField] = this.userId;
      }
      if (this.table === "recipes" || USER_SUBCOLLECTIONS[this.table]) {
        value["created_at"] ??= new Date().toISOString();
        if (this.table === "grocery_items") value["checked"] ??= false;
      }
      await setDocument(tablePath(this.table, this.userId), id, value, { merge: false });
      rows.push(value as Row);
    }
    return this.selected ? this.rowResult(rows) : { data: null, error: null };
  }

  private async upsertRows(): Promise<DbResult<any>> {
    const inputRows = (Array.isArray(this.values) ? this.values : [this.values]) as Record<
      string,
      unknown
    >[];
    this.assertUserAccess(inputRows);
    const results: Row[] = [];
    for (const input of inputRows) {
      const keyField = this.conflictFields[0] ?? "id";
      const keyValue = input[keyField];
      let existing: Row | null = null;
      if (keyValue != null) {
        const found = await queryDocuments(tablePath(this.table, this.userId), {
          filters: [{ field: keyField, operator: "eq", value: keyValue }],
          limit: 1,
        });
        existing = found.data[0] ?? null;
      }
      const id = existing?.id ?? documentKey(this.table, input);
      const value = { ...(existing ?? {}), ...input, id };
      await setDocument(tablePath(this.table, this.userId), id, value, { merge: true });
      results.push(value as Row);
    }
    return this.selected ? this.rowResult(results) : { data: null, error: null };
  }
}
