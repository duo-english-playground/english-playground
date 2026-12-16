import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mergeProgress, normalizeProgress, SCHEMA_VERSION, type ProgressData } from '@/lib/storage';

// Progress storage: Supabase Postgres via PostgREST (REST API).
// Env: SUPABASE_URL (https://<ref>.supabase.co) + SUPABASE_ANON_KEY
// (anon public key; RLS policies on sync_profiles allow anon
// select/insert/update only, no delete). Family sync code -> sha256
// hash is the row key; the raw code is never stored.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (code: string) =>
  createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

const validCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z0-9-]{4,32}$/.test(code.trim());

type Row = { data: ProgressData; schema_version: number; updated_at: string };

class NotConfigured extends Error {}
class UpstreamError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function supabase() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new NotConfigured('SUPABASE_URL / SUPABASE_ANON_KEY not set');
  return { url, key };
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, key } = supabase();
  let r: Response;
  try {
    r = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
  } catch (e) {
    if (e instanceof NotConfigured) throw e;
    throw new UpstreamError(502, `supabase request failed: ${(e as Error)?.name ?? 'network error'}`);
  }
  if (!r.ok) {
    const detail = (await r.text().catch(() => '')).slice(0, 300);
    throw new UpstreamError(502, `supabase HTTP ${r.status}: ${detail}`);
  }
  return r;
}

async function readRow(key: string): Promise<Row | null> {
  const r = await rest(
    `sync_profiles?code_hash=eq.${encodeURIComponent(key)}&select=data,schema_version,updated_at`);
  const rows = (await r.json().catch(() => null)) as Row[] | null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function upsertRow(key: string, data: ProgressData, schemaVersion: number) {
  await rest('sync_profiles?on_conflict=code_hash', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      code_hash: key,
      data,
      schema_version: schemaVersion,
      updated_at: new Date().toISOString(),
    }),
  });
}

function errorResponse(e: unknown) {
  if (e instanceof NotConfigured)
    return NextResponse.json(
      { error: 'storage not configured', code: 'DB_NOT_CONFIGURED' }, { status: 503 });
  console.error('sync failed', e);
  return NextResponse.json(
    { error: e instanceof Error ? e.message : 'sync failed', code: 'DB_ERROR' },
    { status: e instanceof UpstreamError ? e.status : 502 });
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code');
  if (!validCode(code))
    return NextResponse.json({ error: 'valid code required' }, { status: 400 });
  try {
    const row = await readRow(hash(code));
    return NextResponse.json({ data: row ? normalizeProgress(row.data) : null });
  } catch (e) {
    return errorResponse(e);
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
    const cur = await readRow(key);
    const merged = cur ? mergeProgress(normalizeProgress(cur.data), incoming) : incoming;
    await upsertRow(key, merged, Math.max(merged.schemaVersion ?? 1, SCHEMA_VERSION));
    return NextResponse.json({ ok: true, data: merged });
  } catch (e) {
    return errorResponse(e);
  }
}
