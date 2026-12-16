-- Run once in Neon / Supabase SQL editor.
create table if not exists sync_profiles (
  code_hash text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
