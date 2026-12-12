import { getNeonSql, isNeonConfigured } from "@/server/neon.server";

export type MmiDocumentRow = {
  id: string;
  kind: string;
  title: string;
  text: string;
  source: string;
  license: string;
  citations: unknown;
  rank: number;
};

const STOP_WORDS = new Set(
  `a an and are as at be been but by can could did do does for from had has have he her here him his how i if in into is it its just me more most my no not of on or our out she should so some than that the their them then there these they this those to too up us was we were what when where which who why will with would you your recipe recipes make making cook cooking need want give show find please tell about minute minutes quick easy meal dish dinner lunch breakfast`.split(
    /\s+/,
  ),
);

export function isMmiDocumentRetrievalEnabled(): boolean {
  return process.env["MMI_DOCUMENT_RETRIEVAL"] !== "false" && isNeonConfigured();
}

function searchTerms(message: string): string[] {
  return Array.from(
    new Set(
      message
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.filter((token) => token.length > 2 && !STOP_WORDS.has(token)) ?? [],
    ),
  ).slice(0, 8);
}

export async function retrieveMmiDocuments(message: string, limit = 3): Promise<MmiDocumentRow[]> {
  const sql = getNeonSql();
  if (!sql) return [];
  const terms = searchTerms(message);
  if (terms.length === 0) return [];
  const query = terms.join(" ");
  const rows = (await sql`
    select id, kind, title, text, source, license, citations,
      ts_rank_cd(
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(text, '')),
        websearch_to_tsquery('english', ${query})
      ) as rank
    from public.mmi_documents
    where kind in ('faq', 'food-safety')
      and to_tsvector('english', coalesce(title, '') || ' ' || coalesce(text, ''))
        @@ websearch_to_tsquery('english', ${query})
    order by rank desc, updated_at desc
    limit ${limit}
  `) as MmiDocumentRow[];
  return rows.filter((row) => row.rank > 0);
}

export function formatMmiDocumentContext(documents: MmiDocumentRow[]): string {
  return documents
    .map((document, index) => {
      const citations = Array.isArray(document.citations) ? document.citations : [];
      return [
        `[${index + 1}] ${document.title} (${document.source}; ${document.license})`,
        document.text.slice(0, 1_500),
        ...(citations.length > 0 ? [`Citations: ${citations.join(", ")}`] : []),
      ].join("\n");
    })
    .join("\n\n");
}

export async function buildMmiDocumentContext(message: string, limit = 3): Promise<string> {
  const documents = await retrieveMmiDocuments(message, limit);
  return formatMmiDocumentContext(documents);
}
