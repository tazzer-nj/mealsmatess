import { getNeonSql, isNeonConfigured } from "@/server/neon.server";

export type DocumentData = Record<string, unknown>;
export type DocumentRow = DocumentData & { id: string };

export type DocumentFilter = {
  field: string;
  operator: string;
  value: unknown;
};

export type DocumentOrder = {
  field: string;
  ascending: boolean;
  nullsFirst?: boolean;
};

export type DocumentQuery = {
  filters?: DocumentFilter[];
  orders?: DocumentOrder[];
  limit?: number;
  offset?: number;
  count?: boolean;
  head?: boolean;
};

export type DocumentQueryResult = {
  data: DocumentRow[];
  count: number | null;
};

const FIELD_NAME = /^[a-z_][a-z0-9_]*$/i;

function requireSql() {
  const sql = getNeonSql();
  if (!sql) {
    throw new Error(
      "Neon is not configured. Add DATABASE_URL (or NEON_DATABASE_URL) to the server environment.",
    );
  }
  return sql;
}

function assertField(field: string) {
  if (field === "__name__") return "id";
  if (!FIELD_NAME.test(field)) throw new Error("Invalid document field name.");
  return field;
}

export function assertDocumentPath(path: string) {
  const normalized = path.trim().replace(/^\/+|\/+$/g, "");
  if (!normalized) throw new Error("A document path is required.");
  if (normalized.includes("..") || normalized.includes("//")) {
    throw new Error("Invalid document path.");
  }
  if (!/^[a-zA-Z0-9_./-]+$/.test(normalized)) {
    throw new Error("Invalid document path.");
  }
  return normalized;
}

function jsonColumn(field: string) {
  return `data->>'${assertField(field)}'`;
}

function pushParam(params: unknown[], value: unknown) {
  params.push(value);
  return `$${params.length}`;
}

export function buildWhere(filters: DocumentFilter[], params: unknown[]) {
  const clauses: string[] = [];
  for (const filter of filters) {
    const field = assertField(filter.field);
    const column = field === "id" ? "id" : jsonColumn(field);
    const operator =
      (
        {
          "==": "eq",
          "!=": "neq",
          ">": "gt",
          ">=": "gte",
          "<": "lt",
          "<=": "lte",
          "array-contains": "array-contains",
          "array-contains-any": "array-contains-any",
          "not-in": "not-in",
        } as Record<string, string>
      )[filter.operator] ?? filter.operator;
    const value = filter.value;

    if (operator === "eq" || operator === "is") {
      if (value == null) clauses.push(`${column} is null`);
      else clauses.push(`${column} = ${pushParam(params, String(value))}`);
      continue;
    }
    if (operator === "neq" || operator === "not.eq") {
      if (value == null) clauses.push(`${column} is not null`);
      else clauses.push(`${column} is distinct from ${pushParam(params, String(value))}`);
      continue;
    }
    if (operator === "not.is") {
      clauses.push(
        value == null
          ? `${column} is not null`
          : `${column} is distinct from ${pushParam(params, String(value))}`,
      );
      continue;
    }
    if (operator === "in") {
      const values = Array.isArray(value) ? value.map(String) : [];
      clauses.push(`${column} = any(${pushParam(params, values)}::text[])`);
      continue;
    }
    if (operator === "not-in") {
      const values = Array.isArray(value) ? value.map(String) : [];
      clauses.push(`not (${column} = any(${pushParam(params, values)}::text[]))`);
      continue;
    }
    if (operator === "array-contains") {
      clauses.push(`data->'${field}' @> ${pushParam(params, JSON.stringify([value]))}::jsonb`);
      continue;
    }
    if (operator === "array-contains-any") {
      const values = Array.isArray(value) ? value.map(String) : [];
      clauses.push(
        `exists (select 1 from jsonb_array_elements_text(coalesce(data->'${field}', '[]'::jsonb)) as item where item = any(${pushParam(params, values)}::text[]))`,
      );
      continue;
    }
    if (operator === "contains") {
      if (Array.isArray(value)) {
        clauses.push(`data->'${field}' @> ${pushParam(params, JSON.stringify(value))}::jsonb`);
      } else {
        clauses.push(`${column} ilike ${pushParam(params, `%${String(value ?? "")}%`)}`);
      }
      continue;
    }
    if (operator === "like" || operator === "ilike") {
      const term = String(value ?? "");
      const pattern = term.includes("%") ? term : `%${term}%`;
      clauses.push(
        `${column} ${operator === "like" ? "like" : "ilike"} ${pushParam(params, pattern)}`,
      );
      continue;
    }
    if (["gt", "gte", "lt", "lte"].includes(operator)) {
      const numeric = typeof value === "number";
      const left = numeric ? `(${column})::numeric` : column;
      const comparator =
        operator === "gt" ? ">" : operator === "gte" ? ">=" : operator === "lt" ? "<" : "<=";
      clauses.push(`${left} ${comparator} ${pushParam(params, numeric ? value : String(value))}`);
      continue;
    }
    throw new Error(`Unsupported document filter operator: ${operator}`);
  }
  return clauses.length ? clauses.join(" and ") : "";
}

function buildOrder(orders: DocumentOrder[]) {
  if (orders.length === 0) return "";
  return ` order by ${orders
    .map((order) => {
      const field = assertField(order.field);
      const column = field === "id" ? "id" : jsonColumn(field);
      const direction = order.ascending ? "asc" : "desc";
      const nulls =
        order.nullsFirst === true
          ? " nulls first"
          : order.nullsFirst === false
            ? " nulls last"
            : "";
      return `${column} ${direction}${nulls}`;
    })
    .join(", ")}`;
}

function clampLimit(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.min(Math.max(Math.floor(value), 0), 10_000);
}

function clampOffset(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.floor(value), 0), 1_000_000);
}

function rowFromRecord(row: { id: string; data: DocumentData }): DocumentRow {
  return { id: row.id, ...(row.data ?? {}) };
}

export async function getDocument(path: string, id: string): Promise<DocumentRow | null> {
  const sql = requireSql();
  const rows = (await sql.query(
    "select id, data from public.documents where path = $1 and id = $2 limit 1",
    [assertDocumentPath(path), id],
  )) as Array<{ id: string; data: DocumentData }>;
  return rows[0] ? rowFromRecord(rows[0]) : null;
}

export async function queryDocuments(
  path: string,
  query: DocumentQuery = {},
): Promise<DocumentQueryResult> {
  const sql = requireSql();
  const normalizedPath = assertDocumentPath(path);
  const params: unknown[] = [normalizedPath];
  const where = buildWhere(query.filters ?? [], params);
  const whereSql = where ? ` and ${where}` : "";
  const orderSql = buildOrder(query.orders ?? []);

  let count: number | null = null;
  if (query.count || query.head) {
    const countRows = (await sql.query(
      `select count(*)::bigint as count from public.documents where path = $1${whereSql}`,
      params,
    )) as Array<{ count: string | number }>;
    count = Number(countRows[0]?.count ?? 0);
    if (query.head) return { data: [], count };
  }

  const limit = clampLimit(query.limit);
  const offset = clampOffset(query.offset);
  const pageParams = [...params];
  let pageSql = "";
  if (limit != null) pageSql += ` limit ${pushParam(pageParams, limit)}`;
  if (offset > 0) pageSql += ` offset ${pushParam(pageParams, offset)}`;

  const rows = (await sql.query(
    `select id, data from public.documents where path = $1${whereSql}${orderSql}${pageSql}`,
    pageParams,
  )) as Array<{ id: string; data: DocumentData }>;
  return { data: rows.map(rowFromRecord), count };
}

export async function setDocument(
  path: string,
  id: string,
  data: DocumentData,
  options: { merge?: boolean } = {},
) {
  const sql = requireSql();
  const normalizedPath = assertDocumentPath(path);
  const payload = JSON.stringify({ ...data, id });
  if (options.merge) {
    await sql.query(
      `insert into public.documents (path, id, data)
       values ($1, $2, $3::jsonb)
       on conflict (path, id) do update
       set data = public.documents.data || excluded.data, updated_at = now()`,
      [normalizedPath, id, payload],
    );
    return;
  }
  await sql.query(
    `insert into public.documents (path, id, data)
     values ($1, $2, $3::jsonb)
     on conflict (path, id) do update
     set data = excluded.data, updated_at = now()`,
    [normalizedPath, id, payload],
  );
}

export async function createDocument(path: string, id: string, data: DocumentData) {
  const sql = requireSql();
  const normalizedPath = assertDocumentPath(path);
  const rows = (await sql.query(
    `insert into public.documents (path, id, data)
     values ($1, $2, $3::jsonb)
     on conflict (path, id) do nothing
     returning id`,
    [normalizedPath, id, JSON.stringify({ ...data, id })],
  )) as Array<{ id: string }>;
  if (rows.length === 0)
    throw new Error(`A ${normalizedPath} document with this id already exists.`);
}

export async function updateDocument(path: string, id: string, data: DocumentData) {
  const sql = requireSql();
  await sql.query(
    `update public.documents
     set data = data || $3::jsonb, updated_at = now()
     where path = $1 and id = $2`,
    [assertDocumentPath(path), id, JSON.stringify(data)],
  );
}

export async function deleteDocument(path: string, id: string) {
  const sql = requireSql();
  await sql.query("delete from public.documents where path = $1 and id = $2", [
    assertDocumentPath(path),
    id,
  ]);
}

export type DocumentWrite =
  | { type: "set"; path: string; id: string; data: DocumentData; merge?: boolean }
  | { type: "create"; path: string; id: string; data: DocumentData }
  | { type: "update"; path: string; id: string; data: DocumentData }
  | { type: "delete"; path: string; id: string };

export async function writeDocuments(writes: DocumentWrite[]) {
  for (const write of writes) {
    if (write.type === "delete") {
      await deleteDocument(write.path, write.id);
    } else if (write.type === "update") {
      await updateDocument(write.path, write.id, write.data);
    } else if (write.type === "create") {
      await createDocument(write.path, write.id, write.data);
    } else {
      await setDocument(write.path, write.id, write.data, { merge: write.merge });
    }
  }
}

export class DocumentTransaction {
  private readonly writes: DocumentWrite[] = [];

  constructor(private readonly read: (path: string, id: string) => Promise<DocumentRow | null>) {}

  get(path: string, id: string) {
    return this.read(path, id);
  }

  set(path: string, id: string, data: DocumentData, options?: { merge?: boolean }) {
    this.writes.push({ type: "set", path, id, data, merge: options?.merge });
  }

  update(path: string, id: string, data: DocumentData) {
    this.writes.push({ type: "update", path, id, data });
  }

  delete(path: string, id: string) {
    this.writes.push({ type: "delete", path, id });
  }

  async commit() {
    await writeDocuments(this.writes);
  }
}

export async function runDocumentTransaction<T>(
  callback: (transaction: DocumentTransaction) => Promise<T>,
): Promise<T> {
  const transaction = new DocumentTransaction(getDocument);
  const result = await callback(transaction);
  await transaction.commit();
  return result;
}

export async function incrementCounter(
  path: string,
  id: string,
  options: { amount?: number; limit?: number } = {},
) {
  const sql = requireSql();
  const amount = Math.max(1, Math.floor(options.amount ?? 1));
  const limit = options.limit == null ? null : Math.max(0, Math.floor(options.limit));
  const rows = (await sql.query(
    `insert into public.counters (path, id, value)
     values ($1, $2, $3)
     on conflict (path, id) do update
     set value = public.counters.value + $3, updated_at = now()
     ${limit == null ? "" : "where public.counters.value < $4"}
     returning value`,
    limit == null
      ? [assertDocumentPath(path), id, amount]
      : [assertDocumentPath(path), id, amount, limit],
  )) as Array<{ value: string | number }>;
  return rows[0] ? Number(rows[0].value) : null;
}

export async function getCounter(path: string, id: string) {
  const sql = requireSql();
  const rows = (await sql.query(
    "select value from public.counters where path = $1 and id = $2 limit 1",
    [assertDocumentPath(path), id],
  )) as Array<{ value: string | number }>;
  return rows[0] ? Number(rows[0].value) : 0;
}

export function documentsAvailable() {
  return isNeonConfigured();
}
