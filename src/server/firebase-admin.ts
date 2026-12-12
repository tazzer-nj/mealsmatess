import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentData,
  type Firestore,
  type Query,
} from "firebase-admin/firestore";
import { getDownloadURL, getStorage } from "firebase-admin/storage";
import { getMessaging } from "firebase-admin/messaging";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import firebaseAppletConfig from "../../firebase-applet-config.json";
import { isNeonConfigured } from "@/server/neon.server";
import { NeonTableQuery } from "@/server/neon-table.server";
import { getNeonFirestore } from "@/server/neon-firestore.server";
import { queryDocuments, setDocument, updateDocument } from "@/server/neon-documents.server";

type Filter = { field: string; operator: string; value: unknown };
type DbResult<T = unknown> = { data: T; error: Error | null; count?: number | null };
type Row = Record<string, any> & { id: string };

let initialized:
  | {
      app: ReturnType<typeof initializeApp>;
      db: Firestore;
      auth: ReturnType<typeof getAuth>;
      bucket: ReturnType<ReturnType<typeof getStorage>["bucket"]>;
    }
  | undefined;

function getServices() {
  if (initialized) return initialized;
  const encoded = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"];
  if (!encoded) {
    throw new Error(
      "Firebase Admin is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON as a server-only encrypted Vercel environment variable.",
    );
  }

  let serviceAccount: { project_id?: string; client_email?: string; private_key?: string };
  try {
    serviceAccount = JSON.parse(encoded) as typeof serviceAccount;
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.");
  }
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error(
      "Firebase service-account JSON is missing project_id, client_email, or private_key.",
    );
  }

  const allowedProjects = new Set(
    ["mealmate-d2e53", firebaseAppletConfig.projectId].filter(
      (id): id is string => typeof id === "string" && id.trim().length > 0,
    ),
  );
  const projectId =
    process.env["FIREBASE_PROJECT_ID"] ||
    process.env["VITE_FIREBASE_PROJECT_ID"] ||
    serviceAccount.project_id;
  if (!allowedProjects.has(projectId) || serviceAccount.project_id !== projectId) {
    throw new Error(
      `Firebase Admin project must be one of [${Array.from(allowedProjects).join(", ")}] and match the service account.`,
    );
  }

  const bucketName = (
    process.env["FIREBASE_STORAGE_BUCKET"] ||
    process.env["VITE_FIREBASE_STORAGE_BUCKET"] ||
    firebaseAppletConfig.storageBucket ||
    `${projectId}.appspot.com`
  ).trim();

  const existingApp = getApps().find((app) => app.name === "mealmate-admin");
  const app =
    existingApp ??
    initializeApp(
      {
        credential: cert({
          projectId,
          clientEmail: serviceAccount.client_email,
          privateKey: serviceAccount.private_key.replace(/\\n/g, "\n"),
        }),
        projectId,
        storageBucket: bucketName,
      },
      "mealmate-admin",
    );
  const isOfficialProject = projectId === "mealmate-d2e53";
  const rawDatabaseId = (
    process.env["FIREBASE_FIRESTORE_DATABASE_ID"] ||
    process.env["VITE_FIREBASE_FIRESTORE_DATABASE_ID"] ||
    (isOfficialProject ? "default" : firebaseAppletConfig.firestoreDatabaseId) ||
    ""
  ).trim();
  const db =
    rawDatabaseId && rawDatabaseId !== "(default)"
      ? getFirestore(app, rawDatabaseId)
      : getFirestore(app);

  initialized = {
    app,
    db,
    auth: getAuth(app),
    bucket: getStorage(app).bucket(bucketName),
  };
  return initialized;
}

export function getFirebaseAdminConfigStatus() {
  const vercelProd = process.env["VERCEL_ENV"] === "production";
  const previewDb = (firebaseAppletConfig.firestoreDatabaseId || "").trim();
  const envDb = (
    process.env["FIREBASE_FIRESTORE_DATABASE_ID"] ||
    process.env["VITE_FIREBASE_FIRESTORE_DATABASE_ID"] ||
    ""
  ).trim();
  const projectId = (
    process.env["FIREBASE_PROJECT_ID"] ||
    process.env["VITE_FIREBASE_PROJECT_ID"] ||
    firebaseAppletConfig.projectId ||
    ""
  ).trim();
  const isOfficialProject = projectId === "mealmate-d2e53";
  const isCustomProject =
    Boolean(projectId) &&
    Boolean(firebaseAppletConfig.projectId) &&
    projectId !== firebaseAppletConfig.projectId &&
    !isOfficialProject;
  const hasServiceAccount = Boolean(process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim());

  let error: string | null = null;
  let usesPreviewDatabaseFallback = false;
  let databaseId = envDb;
  let databaseIdSource: "env" | "preview-config" | "default" | "none" = envDb ? "env" : "none";

  if (!envDb) {
    if (isCustomProject || (vercelProd && !isOfficialProject)) {
      error = isCustomProject
        ? "Missing FIREBASE_FIRESTORE_DATABASE_ID and VITE_FIREBASE_FIRESTORE_DATABASE_ID for target project."
        : "Missing FIREBASE_FIRESTORE_DATABASE_ID and VITE_FIREBASE_FIRESTORE_DATABASE_ID in Vercel production.";
    } else if (isOfficialProject) {
      databaseId = "default";
      databaseIdSource = "default";
    } else if (previewDb) {
      databaseId = previewDb;
      databaseIdSource = "preview-config";
      usesPreviewDatabaseFallback = true;
    }
  } else if (vercelProd && previewDb && envDb === previewDb) {
    error =
      "Vercel production cannot use the AI Studio preview database in FIREBASE_FIRESTORE_DATABASE_ID.";
  }

  if (!error && !hasServiceAccount) {
    error = "FIREBASE_SERVICE_ACCOUNT_JSON not configured in local container.";
  }

  return {
    configured: error === null,
    projectId,
    databaseId,
    databaseIdConfigured: Boolean(databaseId),
    databaseIdSource,
    usesPreviewDatabaseFallback,
    dataBackend: isNeonConfigured() ? "neon" : "firestore",
    error,
  };
}

/**
 * Atomically increment user gamification counters. Used by the server-only XP
 * engine; clients never write user_stats directly.
 */
export async function incrementUserStats(
  userId: string,
  increments: Record<string, number>,
  values: Record<string, unknown> = {},
) {
  if (isNeonConfigured()) {
    const now = new Date().toISOString();
    const existing = await queryDocuments("user_stats", {
      filters: [{ field: "user_id", operator: "eq", value: userId }],
      limit: 1,
    });
    const current = existing.data[0];
    if (current) {
      const update: Record<string, unknown> = { ...values, updated_at: now };
      for (const [field, amount] of Object.entries(increments)) {
        update[field] = Number(current[field] ?? 0) + amount;
      }
      await updateDocument("user_stats", current.id, update);
      return;
    }
    const create: Record<string, unknown> = {
      user_id: userId,
      total_xp: 0,
      current_streak: 0,
      longest_streak: 0,
      created_at: now,
      ...values,
      updated_at: now,
    };
    for (const [field, amount] of Object.entries(increments)) {
      create[field] = Number(create[field] ?? 0) + amount;
    }
    await setDocument("user_stats", randomUUID(), create, { merge: false });
    return;
  }
  const { db } = getServices();
  const collectionRef = db.collection("user_stats");
  const snapshot = await collectionRef.where("user_id", "==", userId).limit(1).get();
  const now = new Date().toISOString();
  const existing = snapshot.docs[0];
  if (existing) {
    const update: Record<string, unknown> = { ...values, updated_at: now };
    for (const [field, amount] of Object.entries(increments)) {
      update[field] = FieldValue.increment(amount);
    }
    await existing.ref.set(update, { merge: true });
    return;
  }
  const create: Record<string, unknown> = {
    user_id: userId,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    created_at: now,
    ...values,
    updated_at: now,
  };
  for (const [field, amount] of Object.entries(increments)) {
    create[field] = Number(create[field] ?? 0) + amount;
  }
  await collectionRef.add(create);
}

const USER_SUBCOLLECTIONS: Record<string, string> = {
  favorites: "favorites",
  grocery_items: "grocery",
  pantry_items: "pantry",
  meal_plans: "mealPlans",
  nutrition_logs: "nutritionLogs",
};

function collectionFor(db: Firestore, table: string, userId?: string) {
  const path = USER_SUBCOLLECTIONS[table];
  if (!path) return db.collection(table === "profiles" ? "users" : table);
  if (userId) {
    const userDoc = db.collection("users").doc(userId) as unknown as {
      collection?: (sub: string) => ReturnType<Firestore["collection"]>;
    };
    if (typeof userDoc?.collection === "function") return userDoc.collection(path);
  }
  return db.collectionGroup(path);
}

function collectionForName(table: string) {
  return table === "profiles" ? "users" : table;
}

function documentForRow(
  db: Firestore,
  table: string,
  row: Record<string, unknown>,
  id: string,
  fallbackUserId?: string,
) {
  const subcollection = USER_SUBCOLLECTIONS[table];
  if (subcollection) {
    const ownerField = USER_OWNED_FIELDS[table] ?? "user_id";
    const userId = String(row[ownerField] ?? fallbackUserId ?? "");
    if (!userId) throw new Error(`A user_id is required to write ${table}.`);
    return db.collection("users").doc(userId).collection(subcollection).doc(id);
  }
  return db.collection(collectionForName(table)).doc(id);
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

function comparable(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return value;
}

const NATIVE_FILTER_LIMIT = 2_000;

function nativeOperator(filter: Filter): string | null {
  const value = filter.value;
  if (value === undefined) return null;
  switch (filter.operator) {
    case "eq":
      return "==";
    case "neq":
      return "!=";
    case "gt":
      return ">";
    case "gte":
      return ">=";
    case "lt":
      return "<";
    case "lte":
      return "<=";
    case "in":
      return Array.isArray(value) && value.length > 0 && value.length <= 30 ? "in" : null;
    case "is":
      return value === null ? "==" : "==";
    case "not.is":
      return "!=";
    case "not.eq":
      return "!=";
    default:
      return null;
  }
}

function partitionFilters(filters: Filter[]) {
  const native: { field: string; operator: string; value: unknown }[] = [];
  const post: Filter[] = [];
  for (const filter of filters) {
    const operator = nativeOperator(filter);
    if (operator) native.push({ field: filter.field, operator, value: filter.value });
    else post.push(filter);
  }
  return { native, post };
}

function matches(row: Row, filter: Filter): boolean {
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
      return Array.isArray(filter.value) && filter.value.includes(row[filter.field]);
    case "is":
      return filter.value === null ? row[filter.field] == null : row[filter.field] === filter.value;
    case "ilike":
    case "like": {
      const term = String(filter.value ?? "")
        .replaceAll("%", "")
        .toLowerCase();
      return String(row[filter.field] ?? "")
        .toLowerCase()
        .includes(term);
    }
    case "contains":
      return (
        Array.isArray(left) && Array.isArray(right) && right.every((value) => left.includes(value))
      );
    case "not.is":
      return filter.value === null ? row[filter.field] != null : row[filter.field] !== filter.value;
    default:
      return false;
  }
}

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

class FirestoreTableQuery implements PromiseLike<DbResult<any>> {
  private filters: Filter[] = [];
  private sort: { field: string; ascending: boolean; nullsFirst?: boolean }[] = [];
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

  private get scopedFilters(): Filter[] {
    if (!this.userId) return this.filters;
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

  private primaryDocKeyFilter(): string | null {
    const field =
      this.table === "app_settings" || this.table === "feature_flags"
        ? "key"
        : this.table === "admin_allowlist"
          ? "email"
          : this.table === "dish_searches"
            ? "name"
            : "id";
    const match = this.filters.find(
      (f) => f.operator === "eq" && f.field === field && typeof f.value === "string" && f.value,
    );
    if (!match) return null;
    const raw = String(match.value);
    return field === "email" || field === "name" ? raw.toLowerCase() : raw;
  }

  private async execute(): Promise<DbResult<any>> {
    try {
      const { db } = getServices();
      if (
        this.userId &&
        this.enforcePremium &&
        !this.verifiedPremium &&
        (USER_SUBCOLLECTIONS[this.table] ||
          ["recipes", "recipe_ratings", "recently_viewed"].includes(this.table))
      ) {
        const { requireActivePremium } = await import("@/server/revenuecat");
        await requireActivePremium(this.userId);
      }
      const collectionRef = collectionFor(db, this.table, this.userId);
      if (this.action === "insert") return await this.insertRows(db);
      if (this.action === "upsert") return await this.upsertRows(collectionRef);

      this.assertUserAccess([]);
      let entries: { ref: any; row: Row }[] = [];
      let loadedByDoc = false;
      const docKey =
        this.action === "select" && !this.countMode ? this.primaryDocKeyFilter() : null;
      if (docKey && "doc" in collectionRef && typeof collectionRef.doc === "function") {
        const docRef = collectionRef.doc(docKey) as unknown as {
          get?: () => Promise<{ exists: boolean; id?: string; ref?: unknown; data: () => any }>;
        };
        if (typeof docRef?.get === "function") {
          const snap = await docRef.get();
          loadedByDoc = true;
          if (snap.exists) {
            entries = [
              {
                ref: snap.ref ?? docRef,
                row: { id: snap.id ?? docKey, ...(snap.data() ?? {}) } as Row,
              },
            ];
          }
        }
      }

      let exactCount: number | null = null;
      const postFilters: Filter[] = this.scopedFilters;
      if (!loadedByDoc) {
        const { native, post } = partitionFilters(this.scopedFilters);
        const nativeCapable =
          typeof collectionRef.where === "function" &&
          typeof (collectionRef as { orderBy?: unknown }).orderBy === "function" &&
          typeof (collectionRef as { limit?: unknown }).limit === "function";
        let baseQuery: Query<DocumentData> = collectionRef;
        if (nativeCapable) {
          for (const filter of native) {
            baseQuery = baseQuery.where(filter.field, filter.operator as never, filter.value);
          }
        }

        let countFailed = false;
        if (nativeCapable && (this.countMode || this.headMode) && post.length === 0) {
          try {
            const countSnapshot = await baseQuery.count().get();
            exactCount = countSnapshot.data().count;
            if (this.headMode) {
              return { data: null, error: null, count: exactCount };
            }
          } catch {
            exactCount = null;
            countFailed = true;
            console.warn("[Firestore] Count aggregation failed; using a bounded count.", {
              table: this.table,
            });
          }
        }

        const hasPostFilters = !nativeCapable || post.length > 0;
        let snapshot;
        let fallbackScan = false;
        try {
          let queryRef: Query<DocumentData> = baseQuery;
          if (nativeCapable) {
            for (const ordering of this.sort) {
              queryRef = queryRef.orderBy(ordering.field, ordering.ascending ? "asc" : "desc");
            }
          }
          if (!hasPostFilters) {
            if (this.rowRange) {
              const [start, end] = this.rowRange;
              const rangeLimit = Math.min(end - start + 1, this.maxRows ?? Number.MAX_SAFE_INTEGER);
              queryRef = queryRef.offset(start).limit(Math.max(0, rangeLimit));
            } else if (this.maxRows != null) {
              queryRef = queryRef.limit(this.maxRows);
            } else if (countFailed && (this.countMode || this.headMode)) {
              queryRef = queryRef.limit(NATIVE_FILTER_LIMIT);
            }
          } else if (typeof queryRef.limit === "function") {
            // Substring filters cannot be pushed down to Firestore. Bound the scan
            // instead of reading an entire collection such as the recipe catalog.
            queryRef = queryRef.limit(Math.max(this.maxRows ?? 0, NATIVE_FILTER_LIMIT));
          }
          snapshot = await queryRef.get();
        } catch (error) {
          fallbackScan = true;
          exactCount = null;
          console.warn("[Firestore] Native query failed; using a bounded fallback scan.", {
            table: this.table,
            errorName: error instanceof Error ? error.name : "UnknownError",
          });
          // A missing composite index is the usual failure. Retry with the
          // filters but without ordering, then sort and page in memory.
          try {
            let fallbackQuery: Query<DocumentData> = collectionRef;
            for (const filter of native) {
              fallbackQuery = fallbackQuery.where(
                filter.field,
                filter.operator as never,
                filter.value,
              );
            }
            snapshot =
              typeof fallbackQuery.limit === "function"
                ? await fallbackQuery.limit(Math.max(this.maxRows ?? 0, NATIVE_FILTER_LIMIT)).get()
                : await fallbackQuery.get();
          } catch {
            snapshot =
              typeof collectionRef.limit === "function"
                ? await collectionRef.limit(Math.max(this.maxRows ?? 0, NATIVE_FILTER_LIMIT)).get()
                : await collectionRef.get();
          }
        }
        if (typeof snapshot.size === "number" && snapshot.size >= NATIVE_FILTER_LIMIT) {
          console.warn("[Firestore] Query hit the bounded scan limit; results may be truncated.", {
            table: this.table,
            rows: snapshot.size,
          });
        }
        entries = snapshot.docs.map((item) => ({
          ref: item.ref,
          row: { id: item.id, ...item.data() } as Row,
        }));
        if (fallbackScan || hasPostFilters) {
          entries.sort((a, b) => {
            for (const ordering of this.sort) {
              const av = comparable(a.row[ordering.field]);
              const bv = comparable(b.row[ordering.field]);
              if (av == null || bv == null) {
                if (av == null && bv == null) continue;
                return av == null
                  ? ordering.nullsFirst === false
                    ? 1
                    : -1
                  : ordering.nullsFirst === false
                    ? -1
                    : 1;
              }
              if (av < bv) return ordering.ascending ? -1 : 1;
              if (av > bv) return ordering.ascending ? 1 : -1;
            }
            return 0;
          });
        }
      }

      entries = entries.filter(({ row }) => postFilters.every((filter) => matches(row, filter)));
      if (this.userId && (this.action === "update" || this.action === "delete")) {
        this.assertUserAccess(entries.map(({ row }) => row));
      }
      for (const ordering of [...this.sort].reverse()) {
        entries.sort((a, b) => {
          const av = comparable(a.row[ordering.field]);
          const bv = comparable(b.row[ordering.field]);
          if (av == null || bv == null)
            return av == null
              ? ordering.nullsFirst === false
                ? 1
                : -1
              : ordering.nullsFirst === false
                ? -1
                : 1;
          const result = av < bv ? -1 : av > bv ? 1 : 0;
          return ordering.ascending ? result : -result;
        });
      }
      const count = exactCount ?? entries.length;
      if (this.action === "delete" || this.action === "update") {
        if (this.filters.length === 0)
          throw new Error(`Refusing an unfiltered ${this.action} on ${this.table}.`);
        if (this.userId && this.action === "update") {
          const ownerField = USER_OWNED_FIELDS[this.table];
          const values = this.values as Record<string, unknown>;
          if (ownerField && values[ownerField] != null && values[ownerField] !== this.userId) {
            throw new Error("Forbidden: record ownership cannot be changed.");
          }
        }
        const batch = db.batch();
        for (const entry of entries) {
          if (this.action === "delete") batch.delete(entry.ref);
          else batch.set(entry.ref, this.values as DocumentData, { merge: true });
        }
        await batch.commit();
        const rows = entries.map(({ row }) =>
          this.action === "update" ? ({ ...row, ...this.values } as Row) : row,
        );
        return this.selected
          ? this.rowResult(rows, count)
          : { data: null, error: null, ...(this.countMode ? { count } : {}) };
      }

      if (this.rowRange) entries = entries.slice(this.rowRange[0], this.rowRange[1] + 1);
      if (this.maxRows != null) entries = entries.slice(0, this.maxRows);
      const rows = entries.map(({ row }) => row);
      return this.rowResult(rows, count);
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error(String(error)),
        count: null,
      };
    }
  }

  /** Apply the same row cardinality to reads and selected write results. */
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

  private async insertRows(db: Firestore): Promise<DbResult<any>> {
    const inputRows = (Array.isArray(this.values) ? this.values : [this.values]) as Record<
      string,
      unknown
    >[];
    this.assertUserAccess(inputRows);
    const batch = db.batch();
    const rows = inputRows.map((input) => {
      const id = documentKey(this.table, input);
      if (!id) throw new Error(`A document key is required to write ${this.table}.`);
      const value: Record<string, unknown> = { ...input, id };
      if (this.table === "recipes" || USER_SUBCOLLECTIONS[this.table]) {
        value["created_at"] ??= new Date().toISOString();
        if (this.table === "grocery_items") value["checked"] ??= false;
      }
      const ref = documentForRow(db, this.table, value, id, this.userId);
      batch.create(ref, value);
      return value as Row;
    });
    await batch.commit();
    return this.selected ? this.rowResult(rows) : { data: null, error: null };
  }

  private async upsertRows(collectionRef: Query<DocumentData>): Promise<DbResult<any>> {
    const { db } = getServices();
    const inputRows = (Array.isArray(this.values) ? this.values : [this.values]) as Record<
      string,
      unknown
    >[];
    this.assertUserAccess(inputRows);
    const results: Row[] = [];
    for (const input of inputRows) {
      const query = collectionRef.where(
        this.conflictFields[0] ?? "id",
        "==",
        input[this.conflictFields[0] ?? "id"],
      );
      const snapshot = await query.get();
      const existing = snapshot.docs.find((item) =>
        this.conflictFields.every((field) => item.get(field) === input[field]),
      );
      const id = existing?.id ?? documentKey(this.table, input);
      const ref = existing?.ref ?? documentForRow(db, this.table, input, id, this.userId);
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(ref);
        transaction.set(ref, { ...(current.data() ?? {}), ...input, id }, { merge: true });
      });
      results.push({ ...(existing?.data() ?? {}), ...input, id } as Row);
    }
    return this.selected ? this.rowResult(results) : { data: null, error: null };
  }
}

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
function startOfUtcMonth(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

const FREE_DAILY_LIMITS = {
  mia: 3,
  recipe: 2,
} as const;

type FreeFeature = keyof typeof FREE_DAILY_LIMITS;

function normalizeFreeFeature(value: unknown): FreeFeature {
  return String(value ?? "mia").toLowerCase() === "recipe" ? "recipe" : "mia";
}

const TRIAL_DAILY_FAIR_USE_LIMIT = 25;
const PAID_DAILY_FAIR_USE_LIMIT = 150;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeEmailForQuota(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.includes("@") ? trimmed : null;
}

function normalizeDeviceFp(fp: unknown): string | null {
  if (typeof fp !== "string") return null;
  const trimmed = fp.trim();
  return trimmed.length >= 12 ? trimmed.slice(0, 256) : null;
}

async function resolveQuotaEmail(
  db: Firestore,
  userId: string,
  providedEmail?: unknown,
): Promise<string | null> {
  const direct = normalizeEmailForQuota(providedEmail);
  if (direct) return direct;
  try {
    const userSnap = await db.collection("users").doc(userId).get();
    const docEmail = normalizeEmailForQuota(userSnap.data()?.["email"]);
    if (docEmail) return docEmail;
  } catch {
    // Ignore profile lookup errors
  }
  try {
    const authUser = await getServices().auth.getUser(userId);
    const authEmail = normalizeEmailForQuota(authUser.email);
    if (authEmail) return authEmail;
  } catch {
    // User may not exist in Firebase Auth during isolated tests
  }
  return null;
}

async function premiumActive(userId: string) {
  if (!userId) return false;
  const { verifyAccountAccess } = await import("@/server/revenuecat");
  return (await verifyAccountAccess(userId)).isPremium;
}

async function runRpc(name: string, args: Record<string, unknown>): Promise<DbResult<any>> {
  if (isNeonConfigured()) {
    const { runNeonRpc } = await import("@/server/neon-rpc.server");
    return runNeonRpc(name, args);
  }
  try {
    const { db } = getServices();
    switch (name) {
      case "check_rate_limit": {
        const bucket = String(args["_bucket"] ?? "default");
        const identifier = String(args["_identifier"] ?? "");
        const max = Math.max(1, Number(args["_max_per_minute"] ?? 1));
        if (!identifier) return { data: true, error: null };
        const id = `${bucket}:${identifier}`.replaceAll("/", "_");
        const ref = db.collection("rate_limits").doc(id);
        const allowed = await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(ref);
          const now = Date.now();
          const record = snap.data();
          const start = Number(record?.window_start ?? 0);
          const count = start > now - 60_000 ? Number(record?.count ?? 0) : 0;
          if (count >= max) return false;
          transaction.set(ref, {
            bucket,
            identifier,
            window_start: start > now - 60_000 ? start : now,
            count: count + 1,
            expires_at: new Date(now + 120_000).toISOString(),
          });
          return true;
        });
        return { data: allowed, error: null };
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
        let access;
        try {
          access = await verifyAccountAccess(userId);
        } catch (error) {
          if (name === "consume_ai_credit" && args["_allow_free_tier"] === true) {
            console.warn(
              "[AI credits] Subscription lookup failed; using the free allowance:",
              error instanceof Error ? error.message : String(error),
            );
            access = { isPremium: false, trialActive: false };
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
          const limitRef = db.collection("usage_limits").doc(`${userId}_${featureKey}_${dayKey}`);
          const outcome = await db.runTransaction(async (tx) => {
            const snap = await tx.get(limitRef);
            const used = Number(snap.data()?.["count"] ?? 0);
            if (used >= dailyLimit) {
              return {
                allowed: false as const,
                reason: "daily" as const,
                resets_at: nextDayIso,
                used,
                limit: dailyLimit,
                remaining: 0,
              };
            }
            const next = used + 1;
            tx.set(
              limitRef,
              {
                user_id: userId,
                feature_key: featureKey,
                period_key: dayKey,
                count: next,
                updated_at: new Date().toISOString(),
              },
              { merge: true },
            );
            return {
              allowed: true as const,
              premium: true as const,
              trial: isTrial,
              tier: isTrial ? "trial" : "paid",
              used: next,
              limit: dailyLimit,
              remaining: Math.max(0, dailyLimit - next),
            };
          });
          return { data: outcome, error: null };
        }

        // Non-premium path: image credits or callers not opted into Free Mode strictly require Premium.
        if (name !== "consume_ai_credit" || args["_allow_free_tier"] !== true) {
          await requireActivePremium(userId);
          return { data: { allowed: true, premium: true }, error: null };
        }

        const feature = normalizeFreeFeature(args["_feature"]);
        const dailyLimit = FREE_DAILY_LIMITS[feature];
        const email = await resolveQuotaEmail(db, userId, args["_email"]);
        const deviceFp = normalizeDeviceFp(args["_device_fingerprint"]);
        const quotaCollection = db.collection("free_daily_quotas");
        const uidRef = quotaCollection.doc(`${feature}_${dayKey}_uid_${userId}`);
        const emailRef = email
          ? quotaCollection.doc(`${feature}_${dayKey}_email_${sha256Hex(email)}`)
          : null;
        const deviceRef = deviceFp
          ? quotaCollection.doc(`${feature}_${dayKey}_device_${sha256Hex(deviceFp)}`)
          : null;

        const freeOutcome = await db.runTransaction(async (tx) => {
          const [uidSnap, emailSnap, deviceSnap] = await Promise.all([
            tx.get(uidRef),
            emailRef ? tx.get(emailRef) : Promise.resolve(null),
            deviceRef ? tx.get(deviceRef) : Promise.resolve(null),
          ]);
          const used = Math.max(
            Number(uidSnap.data()?.["used"] ?? 0),
            Number(emailSnap?.data()?.["used"] ?? 0),
            Number(deviceSnap?.data()?.["used"] ?? 0),
          );
          if (used >= dailyLimit) {
            return {
              allowed: false as const,
              reason: "free_limit" as const,
              feature,
              resets_at: nextDayIso,
              used,
              limit: dailyLimit,
              remaining: 0,
            };
          }
          const next = used + 1;
          const nowIso = new Date().toISOString();
          const payload = {
            user_id: userId,
            feature,
            period_key: dayKey,
            used: next,
            limit: dailyLimit,
            resets_at: nextDayIso,
            updated_at: nowIso,
          };
          tx.set(uidRef, payload, { merge: true });
          if (emailRef) {
            tx.set(emailRef, { ...payload, last_user_id: userId }, { merge: true });
          }
          if (deviceRef) {
            tx.set(deviceRef, { ...payload, last_user_id: userId }, { merge: true });
          }
          return {
            allowed: true as const,
            premium: false as const,
            trial: false as const,
            tier: "free",
            feature,
            resets_at: nextDayIso,
            used: next,
            limit: dailyLimit,
            remaining: Math.max(0, dailyLimit - next),
          };
        });
        return { data: freeOutcome, error: null };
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
        const email = await resolveQuotaEmail(db, userId, args["_email"]);
        const deviceFp = normalizeDeviceFp(args["_device_fingerprint"]);
        const quotaCollection = db.collection("free_daily_quotas");
        const [uidSnap, emailSnap, deviceSnap] = await Promise.all([
          quotaCollection.doc(`${feature}_${dayKey}_uid_${userId}`).get(),
          email
            ? quotaCollection.doc(`${feature}_${dayKey}_email_${sha256Hex(email)}`).get()
            : Promise.resolve(null),
          deviceFp
            ? quotaCollection.doc(`${feature}_${dayKey}_device_${sha256Hex(deviceFp)}`).get()
            : Promise.resolve(null),
        ]);
        const used = Math.min(
          dailyLimit,
          Math.max(
            Number(uidSnap.data()?.["used"] ?? 0),
            Number(emailSnap?.data()?.["used"] ?? 0),
            Number(deviceSnap?.data()?.["used"] ?? 0),
          ),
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
        const ref = db.collection("dish_searches").doc(dish);
        const count = await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(ref);
          const next = Number(snap.data()?.count ?? 0) + 1;
          transaction.set(
            ref,
            { name: dish, count: next, updated_at: new Date().toISOString() },
            { merge: true },
          );
          return next;
        });
        return { data: count, error: null };
      }
      case "is_premium":
        return { data: await premiumActive(String(args["_user_id"] ?? "")), error: null };
      case "setting_int": {
        const { data } = await firebaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", String(args["_key"] ?? ""))
          .maybeSingle();
        return { data: Number(data?.value ?? args["_default"] ?? 0), error: null };
      }
      case "recalc_recipe_rating": {
        const recipeId = String(args["_recipe_id"] ?? "");
        const { data: ratings } = await firebaseAdmin
          .from("recipe_ratings")
          .select("rating")
          .eq("recipe_id", recipeId);
        const values = (ratings ?? [])
          .map((row: Row) => Number(row.rating))
          .filter(Number.isFinite);
        const average = values.length
          ? values.reduce((sum: number, value: number) => sum + value, 0) / values.length
          : 0;
        await firebaseAdmin
          .from("recipes")
          .update({ rating: average, rating_count: values.length })
          .eq("id", recipeId);
        return { data: null, error: null };
      }
      case "my_ai_usage": {
        const userId = String(args["_user_id"] ?? "");
        const dayKey = startOfUtcDay().toISOString().slice(0, 10);
        const monthKey = startOfUtcMonth().toISOString().slice(0, 7);
        const { data: daily } = await firebaseAdmin
          .from("usage_limits")
          .select("count")
          .eq("user_id", userId)
          .eq("feature_key", "ai_chat")
          .eq("period_key", dayKey)
          .maybeSingle();
        const { data: monthly } = await firebaseAdmin
          .from("usage_limits")
          .select("count")
          .eq("user_id", userId)
          .eq("feature_key", "ai_month")
          .eq("period_key", monthKey)
          .maybeSingle();
        const { count: favoritesCount } = await firebaseAdmin
          .from("favorites")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId);
        const { count: plansCount } = await firebaseAdmin
          .from("meal_plans")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId);
        return {
          data: {
            day_used: Number(daily?.count ?? 0),
            day_max: 10,
            month_used: Number(monthly?.count ?? 0),
            month_max: null,
            favorites_used: favoritesCount ?? 0,
            favorites_max: null,
            plans_used: plansCount ?? 0,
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
        return { data: null, error: new Error(`Unsupported Firebase operation: ${name}`) };
    }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

export function getFirebaseAdminFirestore(): Firestore {
  return isNeonConfigured() ? (getNeonFirestore() as unknown as Firestore) : getServices().db;
}

export function getFirebaseAdminMessaging() {
  return getMessaging(getServices().app);
}

export function firebaseUserDb(
  userId: string,
  options?: { verifiedPremium?: boolean; enforcePremium?: boolean },
) {
  const verifiedPremium = options?.verifiedPremium === true;
  const enforcePremium = options?.enforcePremium !== false;
  return {
    from(table: string) {
      return isNeonConfigured()
        ? new NeonTableQuery(table, userId, verifiedPremium, enforcePremium)
        : new FirestoreTableQuery(table, userId, verifiedPremium, enforcePremium);
    },
    async rpc(name: string, args: Record<string, unknown> = {}) {
      return runRpc(name, { ...args, _user_id: args["_user_id"] ?? userId });
    },
  };
}

export const firebaseAdmin = {
  from(table: string) {
    return isNeonConfigured() ? new NeonTableQuery(table) : new FirestoreTableQuery(table);
  },
  async rpc(name: string, args: Record<string, unknown> = {}) {
    return runRpc(name, args);
  },
  storage: {
    from(bucketName: string) {
      return {
        async upload(
          path: string,
          body: Uint8Array | Buffer | string,
          options?: { contentType?: string; upsert?: boolean },
        ) {
          try {
            const { bucket } = getServices();
            const file = bucket.file(`${bucketName}/${path}`);
            await file.save(body, {
              resumable: false,
              metadata: { contentType: options?.contentType },
              preconditionOpts: options?.upsert ? undefined : { ifGenerationMatch: 0 },
            });
            return { data: { path }, error: null };
          } catch (error) {
            return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
          }
        },
        // Token URLs persist with the object and avoid expiring cached recipe photos.
        async createDownloadUrl(path: string) {
          try {
            const { bucket } = getServices();
            const file = bucket.file(`${bucketName}/${path}`);
            await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } });
            return { data: { downloadUrl: await getDownloadURL(file) }, error: null };
          } catch (error) {
            return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
          }
        },
        async createSignedUrl(path: string, expiresInSeconds: number) {
          try {
            const { bucket } = getServices();
            const expires = Date.now() + expiresInSeconds * 1000;
            const [signedUrl] = await bucket
              .file(`${bucketName}/${path}`)
              .getSignedUrl({ action: "read", expires });
            return { data: { signedUrl }, error: null };
          } catch (error) {
            return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
          }
        },
        async remove(paths: string[]) {
          try {
            const { bucket } = getServices();
            await Promise.all(paths.map((path) => bucket.file(`${bucketName}/${path}`).delete()));
            return { data: paths, error: null };
          } catch (error) {
            return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
          }
        },
      };
    },
  },
};

export async function getOrCreateFirebaseUser(email: string, displayName: string) {
  const { auth } = getServices();
  let existingUser: Awaited<ReturnType<typeof auth.getUserByEmail>> | undefined;
  try {
    existingUser = await auth.getUserByEmail(email);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code !== "auth/user-not-found") throw error;
  }

  if (existingUser) return { user: existingUser, created: false };
  const user = await auth.createUser({
    email,
    displayName,
    password: randomBytes(48).toString("base64url"),
  });
  return { user, created: true };
}

export async function verifyFirebaseIdToken(token: string) {
  if (process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim()) {
    return getServices().auth.verifyIdToken(token, true);
  }
  const projectId = (
    process.env["FIREBASE_PROJECT_ID"] ||
    process.env["VITE_FIREBASE_PROJECT_ID"] ||
    firebaseAppletConfig.projectId ||
    ""
  ).trim();
  if (!projectId) {
    throw new Error(
      "Firebase Admin is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON or configure projectId.",
    );
  }
  const existingVerifier = getApps().find((app) => app.name === "mealmate-token-verifier");
  const verifierApp = existingVerifier ?? initializeApp({ projectId }, "mealmate-token-verifier");
  return getAuth(verifierApp).verifyIdToken(token);
}

export async function firebaseAuthUserExists(uid: string) {
  try {
    await getServices().auth.getUser(uid);
    return true;
  } catch {
    return false;
  }
}

export { Timestamp };

import { ADMIN_EMAILS, isHardcodedAdminEmail } from "@/lib/admin-emails";

export { ADMIN_EMAILS, isHardcodedAdminEmail };

export async function isAdminAccount(
  userId: string,
  claims?: {
    email?: string | null;
    email_verified?: boolean;
    admin?: unknown;
    isAdmin?: unknown;
    role?: unknown;
  },
): Promise<boolean> {
  if (!userId) return false;
  if (claims?.admin === true || claims?.isAdmin === true || claims?.role === "admin") {
    return true;
  }
  // A hardcoded email is only trusted after Firebase has verified ownership.
  // Otherwise anyone could sign up with an admin address before verification.
  if (claims?.email_verified === true && isHardcodedAdminEmail(claims.email)) return true;
  if (isHardcodedAdminEmail(userId)) return true;

  try {
    const { data: roleRow } = await firebaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();
    if (roleRow) return true;

    const { data: profile } = await firebaseAdmin
      .from("profiles")
      .select("isAdmin,role,email")
      .eq("id", userId)
      .maybeSingle();
    if (profile?.isAdmin === true || profile?.role === "admin") {
      return true;
    }

    if (claims?.email && claims.email_verified === true) {
      const normalizedEmail = claims.email.trim().toLowerCase();
      const { data: allowlisted } = await firebaseAdmin
        .from("admin_allowlist")
        .select("enabled,role")
        .eq("email", normalizedEmail)
        .maybeSingle();
      if (allowlisted?.enabled && allowlisted?.role === "admin") return true;
    }
  } catch {
    // Fall through to Firebase Auth lookup if Firestore query fails.
  }

  try {
    const { auth } = getServices();
    const authUser = await auth.getUser(userId);
    if (
      (authUser.emailVerified && authUser.email && isHardcodedAdminEmail(authUser.email)) ||
      authUser.customClaims?.["admin"] === true ||
      authUser.customClaims?.["isAdmin"] === true ||
      authUser.customClaims?.["role"] === "admin"
    ) {
      return true;
    }
  } catch {
    // User record may not exist in Auth (e.g., unit tests).
  }

  return false;
}

export async function setAdminUserPrivilegesInFirestore(userIdOrEmail: string): Promise<{
  success: boolean;
  target: string;
  uid?: string;
  error?: string;
}> {
  const target = userIdOrEmail.trim().toLowerCase();
  try {
    const { db, auth } = getServices();
    let authUid: string | undefined;
    let authUserVerified = false;

    // 1. Look up Firebase Auth user if available
    try {
      if (target.includes("@")) {
        const authUser = await auth.getUserByEmail(target);
        authUid = authUser.uid;
        authUserVerified = authUser.emailVerified === true;
      } else {
        const authUser = await auth.getUser(target);
        authUid = authUser.uid;
        authUserVerified = authUser.emailVerified === true;
      }
    } catch {
      // User might not have signed up in Firebase Auth yet; continue to write Firestore docs
    }

    // Never attach UID-level admin claims to an unverified email owner. Email-keyed
    // docs can be pre-provisioned, but they only take effect after verification.
    const canGrantUid = !target.includes("@") || authUserVerified;

    // Set custom claims if authUid was found and the address is verified
    if (authUid && canGrantUid) {
      try {
        await auth.setCustomUserClaims(authUid, {
          admin: true,
          role: "admin",
          isAdmin: true,
        });
      } catch (claimErr) {
        console.warn(`[Firebase Admin] Could not set custom claims for ${authUid}:`, claimErr);
      }
    }

    const nowIso = new Date().toISOString();
    const batch = db.batch();

    // 2. Target document in `users/{target}`
    const targetUserRef = db.collection("users").doc(target);
    batch.set(
      targetUserRef,
      {
        id: target,
        email: target.includes("@") ? target : undefined,
        isAdmin: true,
        role: "admin",
        updatedAt: nowIso,
      },
      { merge: true },
    );

    // 3. If Auth UID exists and differs from target, also update `users/{authUid}`
    if (authUid && authUid !== target && canGrantUid) {
      const uidUserRef = db.collection("users").doc(authUid);
      batch.set(
        uidUserRef,
        {
          id: authUid,
          email: target.includes("@") ? target : undefined,
          isAdmin: true,
          role: "admin",
          updatedAt: nowIso,
        },
        { merge: true },
      );
    }

    // 4. Update user_roles collection
    const safeTargetId = target.replace(/[^a-zA-Z0-9_-]/g, "_");
    const roleRef = db.collection("user_roles").doc(`admin_${safeTargetId}`);
    batch.set(
      roleRef,
      {
        id: `admin_${safeTargetId}`,
        user_id: target,
        role: "admin",
        updated_at: nowIso,
      },
      { merge: true },
    );

    if (authUid && authUid !== target && canGrantUid) {
      const safeUid = authUid.replace(/[^a-zA-Z0-9_-]/g, "_");
      const uidRoleRef = db.collection("user_roles").doc(`admin_${safeUid}`);
      batch.set(
        uidRoleRef,
        {
          id: `admin_${safeUid}`,
          user_id: authUid,
          role: "admin",
          updated_at: nowIso,
        },
        { merge: true },
      );
    }

    // 5. Update admin_allowlist
    if (target.includes("@")) {
      const allowlistRef = db.collection("admin_allowlist").doc(target);
      batch.set(
        allowlistRef,
        {
          id: target,
          email: target,
          role: "admin",
          enabled: true,
          updated_at: nowIso,
        },
        { merge: true },
      );
    }

    await batch.commit();

    // 6. Also check if there are any users collection docs with matching email
    if (target.includes("@") && canGrantUid) {
      try {
        const querySnap = await db.collection("users").where("email", "==", target).get();
        if (!querySnap.empty) {
          const profileBatch = db.batch();
          for (const doc of querySnap.docs) {
            profileBatch.set(
              doc.ref,
              { isAdmin: true, role: "admin", updatedAt: nowIso },
              { merge: true },
            );
          }
          await profileBatch.commit();
        }
      } catch (queryErr) {
        console.warn(`[Firebase Admin] Could not query users by email:`, queryErr);
      }
    }

    console.log(
      `[Firebase Admin] Successfully set admin privileges for ${target} (UID: ${authUid ?? "none"})`,
    );
    return { success: true, target, uid: authUid };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn(`[Firebase Admin] setAdminUserPrivilegesInFirestore for ${target}: ${errorMsg}`);
    return { success: false, target, error: errorMsg };
  }
}

export async function ensureAdminsConfiguredInFirestore(): Promise<{ configured: string[] }> {
  const results: string[] = [];
  for (const email of ADMIN_EMAILS) {
    const res = await setAdminUserPrivilegesInFirestore(email);
    if (res.success) {
      results.push(email);
    }
  }
  return { configured: results };
}
