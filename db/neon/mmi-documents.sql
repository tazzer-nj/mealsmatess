-- MMI document knowledge base. Additive only: safe to re-run.
create table if not exists public.mmi_documents (
  id text primary key,
  kind text not null check (kind in ('recipe', 'faq', 'food-safety')),
  title text not null,
  text text not null,
  source text not null,
  license text not null,
  license_url text,
  citations jsonb not null default '[]'::jsonb,
  checksum_sha256 text not null,
  human_verified boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists mmi_documents_fts_idx
  on public.mmi_documents
  using gin (to_tsvector('english', title || ' ' || text));

create index if not exists mmi_documents_kind_idx on public.mmi_documents (kind);
