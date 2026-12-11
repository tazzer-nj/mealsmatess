create table if not exists public.recipes (
  id text primary key,
  slug text not null unique,
  name text not null,
  description text,
  cuisine text,
  category text,
  country text,
  diet_tags jsonb not null default '[]'::jsonb,
  meal_type text,
  prep_time_minutes integer,
  cook_time_minutes integer,
  cooking_time_minutes integer,
  difficulty text,
  servings integer,
  calories double precision,
  protein_g double precision,
  carbs_g double precision,
  fat_g double precision,
  ingredients jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  fun_fact text,
  tips jsonb not null default '[]'::jsonb,
  created_by text,
  rating double precision,
  is_premium boolean not null default false,
  image_url text,
  image_source text,
  image_attribution jsonb,
  created_at timestamptz not null default now()
);

create index if not exists recipes_created_at_idx on public.recipes (created_at desc);
create index if not exists recipes_slug_idx on public.recipes (slug);
