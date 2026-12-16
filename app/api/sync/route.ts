import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mergeProgress, normalizeProgress, SCHEMA_VERSION, type ProgressData } from '@/lib/storage';

// Progress storage: Supabase Postgres (free tier via Vercel Marketplace),
// accessed only from the server through DATABASE_URL (pooled connection).
// Family sync code -> sha256 hash is the row key; the raw code is never
// stored. No DATABASE_URL => explicit 503, never a silent local fallback.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (code: string) =>
  createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

const validCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z0-9-]{4,32}$/.test(code.trim());

// Reuse one pool across invocations on the same server instance.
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

const notConfigured = () => NextResponse.json(
  { error: 'DATABASE_URL not configured', code: 'DB_NOT_CONFIGURED' }, { status: 503 });

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code');
  if (!validCode(code))
    return NextResponse.json({ error: 'valid code required' }, { status: 400 });
  const pool = await db();
  if (!pool) return notConfigured();
  try {
    const r = await pool.query(
      'select data, schema_version from sync_profiles where code_hash = $1', [hash(code)]);
    const row = r.rows[0];
    return NextResponse.json({ data: row ? normalizeProgress(row.data) : null });
  } catch (e) {
    console.error('sync GET failed', e);
    return NextResponse.json({ error: 'database error' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!validCode(body?.code) || !body?.data || typeof body.data !== 'object')
    return NextResponse.json({ error: 'code and data required' }, { status: 400 });
  if (JSON.stringify(body.data).length > 512_000)
    return NextResponse.json({ error: 'data too large' }, { status: 413 });
  const pool = await db();
  if (!pool) return notConfigured();
  const incoming = normalizeProgress(body.data as ProgressData);
  try {
    // Merge server-side so two devices never overwrite each other:
    // learned items union, stars/counts max (see mergeProgress).
    const cur = await pool.query(
      'select data from sync_profiles where code_hash = $1', [hash(body.code)]);
    const merged = cur.rows[0]
      ? mergeProgress(normalizeProgress(cur.rows[0].data), incoming)
      : incoming;
    await pool.query(
      `insert into sync_profiles (code_hash, data, schema_version, updated_at)
       values ($1, $2, $3, now())
       on conflict (code_hash) do update
         set data = excluded.data, schema_version = excluded.schema_version,
             updated_at = now()`,
      [hash(body.code), JSON.stringify(merged),
       Math.max(merged.schemaVersion ?? 1, SCHEMA_VERSION)]);
    return NextResponse.json({ ok: true, data: merged });
  } catch (e) {
    console.error('sync PUT failed', e);
    return NextResponse.json({ error: 'database error' }, { status: 500 });
  }
}
