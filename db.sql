-- Run once in the Supabase SQL editor (Dashboard -> SQL Editor -> New query).
-- Progress for one family per row; the family sync code itself is never
-- stored, only its sha256 hash. `data` holds stable-ID mastery for
-- words/frames/phonemes, stars, review queue and updatedAt, and is
-- forward-compatible: new fields are added, old ones are never removed.
--
-- Access model: the app server talks to PostgREST with the anon public
-- key (SUPABASE_ANON_KEY). That key is public by design; protection
-- comes from RLS below plus the fact that rows are keyed by the sha256
-- hash of a random family sync code, so a row can only be found by
-- someone who knows the code. Anon may select/insert/update, never
-- delete. (A determined holder of the anon key could enumerate hashes,
-- but hashes reveal neither codes nor identities; acceptable for a
-- kids' learning progress store, and no personal data is kept.)

create table if not exists sync_profiles (
  code_hash text primary key,
  data jsonb not null,
  schema_version int not null default 1,
  updated_at timestamptz not null default now()
);

-- If the table already exists from an earlier version, add the column.
alter table sync_profiles
  add column if not exists schema_version int not null default 1;

alter table sync_profiles enable row level security;

grant select, insert, update on table sync_profiles to anon;
revoke delete on table sync_profiles from anon;
revoke all on table sync_profiles from authenticated;

drop policy if exists sync_profiles_anon_select on sync_profiles;
create policy sync_profiles_anon_select on sync_profiles
  for select to anon using (true);

drop policy if exists sync_profiles_anon_insert on sync_profiles;
create policy sync_profiles_anon_insert on sync_profiles
  for insert to anon with check (true);

drop policy if exists sync_profiles_anon_update on sync_profiles;
create policy sync_profiles_anon_update on sync_profiles
  for update to anon using (true) with check (true);

-- Intentionally no delete policy: anon cannot delete rows.
