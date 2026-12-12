-- Neon-backed document store used by the app data layer.
-- Firebase remains the identity and file-storage provider; Firestore is no longer
-- required for application reads and writes.

create table if not exists public.documents (
  path text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (path, id)
);

create index if not exists documents_path_idx on public.documents (path);
create index if not exists documents_path_updated_idx on public.documents (path, updated_at desc);
create index if not exists documents_data_gin on public.documents using gin (data jsonb_path_ops);

create table if not exists public.counters (
  path text not null,
  id text not null,
  value bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (path, id)
);

create index if not exists counters_path_idx on public.counters (path);
