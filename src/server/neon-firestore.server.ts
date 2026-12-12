import { randomUUID } from "node:crypto";
import {
  DocumentTransaction,
  assertDocumentPath,
  createDocument,
  deleteDocument,
  getDocument,
  queryDocuments,
  runDocumentTransaction,
  setDocument,
  updateDocument,
  writeDocuments,
  type DocumentData,
  type DocumentFilter,
  type DocumentOrder,
  type DocumentRow,
  type DocumentWrite,
} from "@/server/neon-documents.server";

type Unsubscribe = () => void;

const INCREMENT = "__mealmate_increment__";
const FIELD_PATH = "__mealmate_field_path__";

export type IncrementValue = { [INCREMENT]: number };
export type FieldPathValue = { [FIELD_PATH]: string };

function isIncrement(value: unknown): value is IncrementValue {
  return Boolean(value && typeof value === "object" && INCREMENT in (value as object));
}

function isFieldPath(value: unknown): value is FieldPathValue {
  return Boolean(value && typeof value === "object" && FIELD_PATH in (value as object));
}

function resolveValue(value: unknown, current: unknown): unknown {
  if (isIncrement(value)) {
    const base = Number(current ?? 0);
    return (Number.isFinite(base) ? base : 0) + Number(value[INCREMENT] ?? 0);
  }
  return value;
}

function resolveWrite(data: DocumentData, current?: DocumentRow | null): DocumentData {
  const next: DocumentData = {};
  for (const [key, value] of Object.entries(data)) {
    next[key] = resolveValue(value, current?.[key]);
  }
  return next;
}

export class NeonDocumentSnapshot {
  constructor(
    readonly id: string,
    private readonly value: DocumentRow | null,
    readonly ref: NeonDocumentReference,
  ) {}

  get exists() {
    return this.value !== null;
  }

  data() {
    return this.value ? { ...this.value } : undefined;
  }

  get(field: string) {
    return this.value?.[field];
  }
}

export class NeonQuerySnapshot {
  constructor(readonly docs: NeonDocumentSnapshot[]) {}

  get empty() {
    return this.docs.length === 0;
  }

  get size() {
    return this.docs.length;
  }

  forEach(callback: (doc: NeonDocumentSnapshot) => void) {
    this.docs.forEach(callback);
  }
}

export class NeonDocumentReference {
  constructor(
    readonly path: string,
    readonly id: string,
  ) {}

  get ref() {
    return this;
  }

  async get() {
    return new NeonDocumentSnapshot(this.id, await getDocument(this.path, this.id), this);
  }

  async set(data: DocumentData, options?: { merge?: boolean }) {
    const current = options?.merge ? await getDocument(this.path, this.id) : null;
    await setDocument(this.path, this.id, resolveWrite(data, current), {
      merge: options?.merge,
    });
  }

  async update(data: DocumentData) {
    const current = await getDocument(this.path, this.id);
    if (!current) throw new Error(`No document to update at ${this.path}/${this.id}.`);
    await updateDocument(this.path, this.id, resolveWrite(data, current));
  }

  async delete() {
    await deleteDocument(this.path, this.id);
  }

  collection(name: string) {
    return new NeonCollection(`${this.path}/${this.id}/${name}`);
  }
}

export class NeonQuery {
  constructor(
    readonly path: string,
    readonly filters: DocumentFilter[] = [],
    readonly orders: DocumentOrder[] = [],
    readonly maxRows?: number,
    readonly offsetRows = 0,
  ) {}

  private next(
    patch: Partial<{
      filters: DocumentFilter[];
      orders: DocumentOrder[];
      maxRows: number;
      offsetRows: number;
    }>,
  ) {
    return new NeonQuery(
      this.path,
      patch.filters ?? this.filters,
      patch.orders ?? this.orders,
      patch.maxRows ?? this.maxRows,
      patch.offsetRows ?? this.offsetRows,
    );
  }

  where(field: string, operator: string, value: unknown) {
    return this.next({ filters: [...this.filters, { field, operator, value }] });
  }

  orderBy(field: string | FieldPathValue, direction: "asc" | "desc" = "asc") {
    const fieldName = isFieldPath(field) ? field[FIELD_PATH] : field;
    return this.next({
      orders: [...this.orders, { field: fieldName, ascending: direction === "asc" }],
    });
  }

  limit(rows: number) {
    return this.next({ maxRows: rows });
  }

  offset(rows: number) {
    return this.next({ offsetRows: rows });
  }

  startAfter(value: unknown) {
    const last = String(value ?? "");
    return this.where("__name__", "gt", last);
  }

  async get() {
    const result = await queryDocuments(this.path, {
      filters: this.filters,
      orders: this.orders,
      limit: this.maxRows,
      offset: this.offsetRows,
    });
    return new NeonQuerySnapshot(
      result.data.map(
        (row) =>
          new NeonDocumentSnapshot(row.id, row, new NeonDocumentReference(this.path, row.id)),
      ),
    );
  }

  count() {
    return {
      get: async () => {
        const result = await queryDocuments(this.path, {
          filters: this.filters,
          count: true,
          head: true,
        });
        return { data: () => ({ count: result.count ?? 0 }) };
      },
    };
  }
}

export class NeonCollection extends NeonQuery {
  doc(id: string) {
    return new NeonDocumentReference(this.path, id);
  }

  async add(data: DocumentData) {
    const id = randomUUID();
    await setDocument(this.path, id, data);
    return new NeonDocumentReference(this.path, id);
  }

  override where(field: string, operator: string, value: unknown) {
    return new NeonCollection(
      this.path,
      [...this.filters, { field, operator, value }],
      this.orders,
      this.maxRows,
      this.offsetRows,
    );
  }

  override orderBy(field: string | FieldPathValue, direction: "asc" | "desc" = "asc") {
    const fieldName = isFieldPath(field) ? field[FIELD_PATH] : field;
    return new NeonCollection(
      this.path,
      this.filters,
      [...this.orders, { field: fieldName, ascending: direction === "asc" }],
      this.maxRows,
      this.offsetRows,
    );
  }

  override limit(rows: number) {
    return new NeonCollection(this.path, this.filters, this.orders, rows, this.offsetRows);
  }

  override offset(rows: number) {
    return new NeonCollection(this.path, this.filters, this.orders, this.maxRows, rows);
  }

  override startAfter(value: unknown) {
    return this.where("__name__", "gt", value) as NeonCollection;
  }
}

export class NeonWriteBatch {
  private readonly writes: DocumentWrite[] = [];

  set(ref: NeonDocumentReference, data: DocumentData, options?: { merge?: boolean }) {
    this.writes.push({ type: "set", path: ref.path, id: ref.id, data, merge: options?.merge });
    return this;
  }

  create(ref: NeonDocumentReference, data: DocumentData) {
    this.writes.push({ type: "create", path: ref.path, id: ref.id, data });
    return this;
  }

  update(ref: NeonDocumentReference, data: DocumentData) {
    this.writes.push({ type: "update", path: ref.path, id: ref.id, data });
    return this;
  }

  delete(ref: NeonDocumentReference) {
    this.writes.push({ type: "delete", path: ref.path, id: ref.id });
    return this;
  }

  async commit() {
    await writeDocuments(this.writes);
  }
}

export class NeonFirestore {
  collection(path: string) {
    return new NeonCollection(assertDocumentPath(path));
  }

  doc(path: string) {
    const normalized = assertDocumentPath(path);
    const parts = normalized.split("/");
    const id = parts.pop();
    if (!id) throw new Error("A document id is required.");
    return new NeonDocumentReference(parts.join("/"), id);
  }

  batch() {
    return new NeonWriteBatch();
  }

  async runTransaction<T>(
    callback: (transaction: {
      get: (ref: NeonDocumentReference) => Promise<NeonDocumentSnapshot>;
      set: (ref: NeonDocumentReference, data: DocumentData, options?: { merge?: boolean }) => void;
      update: (ref: NeonDocumentReference, data: DocumentData) => void;
      delete: (ref: NeonDocumentReference) => void;
    }) => Promise<T>,
  ): Promise<T> {
    return runDocumentTransaction(async (transaction: DocumentTransaction) => {
      const result = await callback({
        get: async (ref) =>
          new NeonDocumentSnapshot(ref.id, await transaction.get(ref.path, ref.id), ref),
        set: (ref, data, options) => transaction.set(ref.path, ref.id, data, options),
        update: (ref, data) => transaction.update(ref.path, ref.id, data),
        delete: (ref) => transaction.delete(ref.path, ref.id),
      });
      return result;
    });
  }
}

export const FieldValue = {
  increment(value: number): IncrementValue {
    return { [INCREMENT]: value };
  },
  delete() {
    return null;
  },
};

export const FieldPath = {
  documentId(): FieldPathValue {
    return { [FIELD_PATH]: "__name__" };
  },
};

let firestore: NeonFirestore | null = null;

export function getNeonFirestore() {
  firestore ??= new NeonFirestore();
  return firestore;
}

export function onNeonSnapshot(
  query: NeonQuery,
  onChange: (snapshot: NeonQuerySnapshot) => void,
  onError?: (error: Error) => void,
  intervalMs = 5_000,
): Unsubscribe {
  let cancelled = false;
  const tick = async () => {
    if (cancelled) return;
    try {
      const snapshot = await query.get();
      if (!cancelled) onChange(snapshot);
    } catch (error) {
      if (!cancelled) onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  return () => {
    cancelled = true;
    clearInterval(timer);
  };
}

export function onNeonDocumentSnapshot(
  ref: NeonDocumentReference,
  onChange: (snapshot: NeonDocumentSnapshot) => void,
  onError?: (error: Error) => void,
  intervalMs = 5_000,
): Unsubscribe {
  let cancelled = false;
  const tick = async () => {
    if (cancelled) return;
    try {
      const snapshot = await ref.get();
      if (!cancelled) onChange(snapshot);
    } catch (error) {
      if (!cancelled) onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  return () => {
    cancelled = true;
    clearInterval(timer);
  };
}

export { createDocument, deleteDocument, setDocument, updateDocument };
