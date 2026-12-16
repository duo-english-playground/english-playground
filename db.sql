-- Run once in the Supabase SQL editor (Dashboard -> SQL Editor -> New query).
-- Progress for one family per row; the family sync code itself is never
-- stored, only its sha256 hash. `data` holds stable-ID mastery for
-- words/frames/phonemes, stars, review queue and updatedAt, and is
-- forward-compatible: new fields are added, old ones are never removed.

create table if not exists sync_profiles (
  code_hash text primary key,
  data jsonb not null,
  schema_version int not null default 1,
  updated_at timestamptz not null default now()
);

-- If the table already exists from an earlier version, add the column.
alter table sync_profiles
  add column if not exists schema_version int not null default 1;

-- Lock the table down: only the server-side API (direct Postgres
-- connection via DATABASE_URL) may read/write. Browser clients using the
-- Supabase anon/authenticated keys get no access at all.
alter table sync_profiles enable row level security;
revoke all on table sync_profiles from anon;
revoke all on table sync_profiles from authenticated;
-- Intentionally no RLS policies: anon/authenticated are denied by default.
