#!/usr/bin/env tsx
import { readFileSync } from "node:fs";
import { getNeonSql } from "../../src/server/neon.server";

type Document = {
  id: string;
  kind: "recipe" | "faq" | "food-safety";
  title: string;
  text: string;
  source: string;
  license: string;
  licenseUrl?: string | null;
  citations?: unknown[];
  checksumSha256: string;
};

const documents = readFileSync("data/mmi/documents/corpus.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as Document);
const sql = getNeonSql();
if (!sql) throw new Error("Neon is not configured.");

const schema = readFileSync("db/neon/mmi-documents.sql", "utf8");
for (const statement of schema
  .split(";")
  .map((part) => part.trim())
  .filter(Boolean)) {
  await sql.query(statement);
}

const batchSize = 50;
for (let start = 0; start < documents.length; start += batchSize) {
  const batch = documents.slice(start, start + batchSize).map((document) => ({
    id: document.id,
    kind: document.kind,
    title: document.title,
    text: document.text,
    source: document.source,
    license: document.license,
    license_url: document.licenseUrl ?? null,
    citations: JSON.stringify(document.citations ?? []),
    checksum_sha256: document.checksumSha256,
  }));
  await sql`
    insert into public.mmi_documents
      (id, kind, title, text, source, license, license_url, citations, checksum_sha256)
    select id, kind, title, text, source, license, license_url, citations::jsonb, checksum_sha256
    from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as x(
      id text, kind text, title text, text text, source text, license text,
      license_url text, citations text, checksum_sha256 text
    )
    on conflict (id) do update set
      kind = excluded.kind,
      title = excluded.title,
      text = excluded.text,
      source = excluded.source,
      license = excluded.license,
      license_url = excluded.license_url,
      citations = excluded.citations,
      checksum_sha256 = excluded.checksum_sha256,
      updated_at = now()
  `;
  process.stdout.write(`\r${Math.min(start + batchSize, documents.length)}/${documents.length}`);
}
console.log("\nImported MMI documents.");
const [row] = await sql<
  { count: number }[]
>`select count(*)::int as count from public.mmi_documents`;
console.log(row);
