import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mergeProgress, normalizeProgress, SCHEMA_VERSION, type ProgressData } from '@/lib/storage';

// Progress storage, in priority order:
// 1. Netlify Blobs (site-scoped store, zero config on Netlify: no database
//    password, no DATABASE_URL env var, no free-tier inactivity pause).
// 2. Supabase/Postgres via DATABASE_URL, only if Blobs is unavailable
//    (e.g. local dev) and the env var is set.
// Family sync code -> sha256 hash is the key; the raw code is never stored.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (code: string) =>
  createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

const validCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z0-9-]{4,32}$/.test(code.trim());

type Stored = { data: ProgressData; schemaVersion: number; updatedAt: string };

async function blobStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: 'sync-profiles', consistency: 'strong' });
}

async function readBlob(key: string): Promise<Stored | null> {
  const store = await blobStore();
  return (await store.get(key, { type: 'json' })) as Stored | null;
}

async function writeBlob(key: string, value: Stored) {
  const store = await blobStore();
  await store.setJSON(key, value);
}

const g = globalThis as unknown as { _pgPool?: import('pg').Pool };
async function db() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!g._pgPool) {
    const { Pool } = await import('pg');
    const local = /@(localhost|127\.0\.0\.1)/.test(url);
    g._pgPool = new Pool({
      connectionString: url,
      ssl: local ? undefined : { rejectUnauthorized: false },
      max: 1,
    });
  }
  return g._pgPool;
}

async function readPg(key: string): Promise<Stored | null> {
  const pool = await db();
  if (!pool) throw new Error('no storage configured');
  const r = await pool.query(
    'select data, schema_version from sync_profiles where code_hash = $1', [key]);
  const row = r.rows[0];
  return row ? { data: row.data, schemaVersion: row.schema_version, updatedAt: '' } : null;
}

async function writePg(key: string, value: Stored) {
  const pool = await db();
  if (!pool) throw new Error('no storage configured');
  await pool.query(
    `insert into sync_profiles (code_hash, data, schema_version, updated_at)
     values ($1, $2, $3, now())
     on conflict (code_hash) do update
       set data = excluded.data, schema_version = excluded.schema_version,
           updated_at = now()`,
    [key, JSON.stringify(value.data), value.schemaVersion]);
}

async function readStored(key: string): Promise<Stored | null> {
  try {
    return await readBlob(key);
  } catch (e) {
    console.error('blobs read unavailable, trying postgres', e);
    return readPg(key);
  }
}

async function writeStored(key: string, value: Stored) {
  try {
    await writeBlob(key, value);
  } catch (e) {
    console.error('blobs write unavailable, trying postgres', e);
    await writePg(key, value);
  }
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code');
  if (!validCode(code))
    return NextResponse.json({ error: 'valid code required' }, { status: 400 });
  try {
    const row = await readStored(hash(code));
    return NextResponse.json({ data: row ? normalizeProgress(row.data) : null });
  } catch (e) {
    console.error('sync GET failed', e);
    return NextResponse.json(
      { error: 'storage not configured', code: 'DB_NOT_CONFIGURED' }, { status: 503 });
  }
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!validCode(body?.code) || !body?.data || typeof body.data !== 'object')
    return NextResponse.json({ error: 'code and data required' }, { status: 400 });
  if (JSON.stringify(body.data).length > 512_000)
    return NextResponse.json({ error: 'data too large' }, { status: 413 });
  const incoming = normalizeProgress(body.data as ProgressData);
  const key = hash(body.code);
  try {
    const cur = await readStored(key);
    const merged = cur ? mergeProgress(normalizeProgress(cur.data), incoming) : incoming;
    await writeStored(key, {
      data: merged,
      schemaVersion: Math.max(merged.schemaVersion ?? 1, SCHEMA_VERSION),
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, data: merged });
  } catch (e) {
    console.error('sync PUT failed', e);
    return NextResponse.json(
      { error: 'storage not configured', code: 'DB_NOT_CONFIGURED' }, { status: 503 });
  }
}
