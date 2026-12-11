import { neon } from "@neondatabase/serverless";

type NeonSql = ReturnType<typeof neon>;

let client: NeonSql | null | undefined;

function connectionString(): string {
  return (
    process.env["DATABASE_URL"] ||
    process.env["NEON_DATABASE_URL"] ||
    process.env["POSTGRES_URL"] ||
    ""
  ).trim();
}

export function isNeonConfigured(): boolean {
  return Boolean(connectionString());
}

export function getNeonSql(): NeonSql | null {
  if (!isNeonConfigured()) return null;
  if (client === undefined) {
    client = neon(connectionString());
  }
  return client;
}

export type NeonProbe = {
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
};

/** Server-only connectivity probe. Never returns the connection string or driver error text. */
export async function probeNeon(): Promise<NeonProbe> {
  const sql = getNeonSql();
  if (!sql) return { configured: false, connected: false, latencyMs: null };
  const started = Date.now();
  try {
    await sql`select 1 as ok`;
    return { configured: true, connected: true, latencyMs: Date.now() - started };
  } catch {
    return { configured: true, connected: false, latencyMs: Date.now() - started };
  }
}
