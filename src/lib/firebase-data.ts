import { auth } from "@/lib/firebase";

type Row = Record<string, any> & { id: string };
type Filter = { field: string; op: string; value: unknown };
type Result<T = unknown> = { data: T; error: Error | null; count?: number | null };

type DataRequest = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete" | "deleteById" | "updateById";
  filters: Filter[];
  orders: { field: string; ascending: boolean }[];
  limit?: number;
  range?: [number, number];
  columns: string;
  selected: boolean;
  count: boolean;
  head: boolean;
  single: "single" | "maybeSingle" | null;
  values?: Record<string, unknown> | Record<string, unknown>[];
  targetId?: string;
  conflictFields?: string[];
};

const DATA_TIMEOUT_MS = 20_000;

async function dataRequest(body: DataRequest): Promise<Result<any>> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in to access your MealMate data.");
  const token = await user.getIdToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DATA_TIMEOUT_MS);
  try {
    const response = await fetch("/api/data", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as {
      data?: unknown;
      error?: string;
      count?: number | null;
    } | null;
    if (!response.ok) {
      throw new Error(
        payload?.error ?? "This is taking too long. Check your connection and try again.",
      );
    }
    return {
      data: payload?.data ?? null,
      error: null,
      ...(payload?.count != null ? { count: payload.count } : {}),
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("This is taking too long. Check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

class BrowserNeonQuery implements PromiseLike<Result<any>> {
  private filters: Filter[] = [];
  private orders: { field: string; ascending: boolean }[] = [];
  private action: DataRequest["action"] = "select";
  private targetId: string | null = null;
  private values: Record<string, unknown> | Record<string, unknown>[] = {};
  private columns = "*";
  private selected = false;
  private one: "single" | "maybeSingle" | null = null;
  private maxRows: number | null = null;
  private rowRange: [number, number] | null = null;
  private exactCount = false;
  private head = false;
  private conflictFields: string[] = [];

  constructor(private readonly table: string) {}

  select(columns = "*", options?: { count?: string; head?: boolean }) {
    this.columns = columns;
    this.selected = true;
    this.exactCount = options?.count === "exact";
    this.head = options?.head === true;
    return this;
  }
  eq(field: string, value: unknown) {
    this.filters.push({ field, op: "eq", value });
    return this;
  }
  neq(field: string, value: unknown) {
    this.filters.push({ field, op: "neq", value });
    return this;
  }
  gt(field: string, value: unknown) {
    this.filters.push({ field, op: "gt", value });
    return this;
  }
  gte(field: string, value: unknown) {
    this.filters.push({ field, op: "gte", value });
    return this;
  }
  lt(field: string, value: unknown) {
    this.filters.push({ field, op: "lt", value });
    return this;
  }
  lte(field: string, value: unknown) {
    this.filters.push({ field, op: "lte", value });
    return this;
  }
  in(field: string, value: unknown[]) {
    this.filters.push({ field, op: "in", value });
    return this;
  }
  is(field: string, value: unknown) {
    this.filters.push({ field, op: "is", value });
    return this;
  }
  ilike(field: string, value: unknown) {
    this.filters.push({ field, op: "ilike", value });
    return this;
  }
  like(field: string, value: unknown) {
    this.filters.push({ field, op: "like", value });
    return this;
  }
  order(field: string, options?: { ascending?: boolean }) {
    this.orders.push({ field, ascending: options?.ascending !== false });
    return this;
  }
  limit(value: number) {
    this.maxRows = Math.max(0, value);
    return this;
  }
  range(start: number, end: number) {
    this.rowRange = [Math.max(0, start), Math.max(start, end)];
    return this;
  }
  single() {
    this.one = "single";
    return this.execute();
  }
  maybeSingle() {
    this.one = "maybeSingle";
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
  deleteById(id: string) {
    this.action = "deleteById";
    this.targetId = id;
    return this;
  }
  updateById(id: string, values: Record<string, unknown>) {
    this.action = "updateById";
    this.targetId = id;
    this.values = values;
    return this;
  }

  then<TResult1 = Result<any>, TResult2 = never>(
    onfulfilled?: ((value: Result<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Result<any> | TResult> {
    return this.execute().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Result<any>> {
    return this.execute().finally(onfinally ?? undefined);
  }

  private async execute(): Promise<Result<any>> {
    try {
      const result = await dataRequest({
        table: this.table,
        action: this.action,
        filters: this.filters,
        orders: this.orders,
        ...(this.maxRows != null ? { limit: this.maxRows } : {}),
        ...(this.rowRange ? { range: this.rowRange } : {}),
        columns: this.columns,
        selected: this.selected,
        count: this.exactCount,
        head: this.head,
        single: this.one,
        ...(this.values ? { values: this.values } : {}),
        ...(this.targetId ? { targetId: this.targetId } : {}),
        ...(this.conflictFields.length ? { conflictFields: this.conflictFields } : {}),
      });
      if (this.columns.includes("(") && !this.head && Array.isArray(result.data)) {
        result.data = await this.expandRelations(result.data as Row[]);
      }
      return result;
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error(String(error)),
        count: null,
      };
    }
  }

  private async expandRelations(rows: Row[]) {
    const aliases = [...this.columns.matchAll(/([a-z_]+)\s*\(/g)].map((match) => match[1]);
    return Promise.all(
      rows.map(async (row) => {
        const expanded = { ...row } as Row;
        for (const alias of aliases) {
          if (alias === "recipes" && row.recipe_id) {
            const result = await new BrowserNeonQuery("recipes")
              .select("*")
              .eq("id", String(row.recipe_id))
              .maybeSingle();
            expanded[alias] = result.data ?? null;
            continue;
          }
          if (alias === "restaurants" && row.restaurant_id) {
            const result = await new BrowserNeonQuery("restaurants")
              .select("*")
              .eq("id", String(row.restaurant_id))
              .maybeSingle();
            expanded[alias] = result.data ?? null;
            continue;
          }
          const relationship =
            alias === "restaurant_locations" && this.table === "restaurants"
              ? { field: "restaurant_id", parent: row.id }
              : alias === "order_items" && this.table === "restaurant_orders"
                ? { field: "order_id", parent: row.id }
                : null;
          if (relationship) {
            const result = await new BrowserNeonQuery(alias)
              .select("*")
              .eq(relationship.field, relationship.parent);
            expanded[alias] = result.data ?? [];
          }
        }
        return expanded;
      }),
    );
  }
}

export const firebaseData = {
  from(table: string) {
    return new BrowserNeonQuery(table);
  },
};
