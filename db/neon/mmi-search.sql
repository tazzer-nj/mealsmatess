-- MMI phase 4: PostgreSQL full-text retrieval for the public recipe catalog.
-- Safe to re-run. The application falls back to lexical ILIKE if this index is absent.
create index if not exists recipes_mmi_fts_idx
  on public.recipes
  using gin (
    to_tsvector(
      'english',
      coalesce(name, '') || ' ' ||
      coalesce(description, '') || ' ' ||
      coalesce(ingredients::text, '')
    )
  );

analyze public.recipes;
