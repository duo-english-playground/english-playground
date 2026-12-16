// Framework-agnostic /api/sync handler (Web APIs only), shared by:
// - app/api/sync/route.ts   (Next.js on Netlify / local dev)
// - functions/api/sync.ts   (Cloudflare Pages Functions)
//
// Progress storage: Supabase Postgres via PostgREST (REST API).
// Env: SUPABASE_URL (https://<ref>.supabase.co) + SUPABASE_ANON_KEY
// (anon public key; RLS policies on sync_profiles allow anon
// select/insert/update only, no delete). Family sync code -> sha256
// hash is the row key; the raw code is never stored.
import { mergeProgress, normalizeProgress, SCHEMA_VERSION, type ProgressData } from '../storage';

export type SyncEnv = { SUPABASE_URL?: string; SUPABASE_ANON_KEY?: string };

const validCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z0-9-]{4,32}$/.test(code.trim());

async function hash(code: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(code.trim().toUpperCase()));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

type Row = { data: ProgressData; schema_version: number; updated_at: string };

class NotConfigured extends Error {}
class UpstreamError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });

async function rest(env: SyncEnv, path: string, init: RequestInit = {}): Promise<Response> {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new NotConfigured('SUPABASE_URL / SUPABASE_ANON_KEY not set');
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

async function readRow(env: SyncEnv, key: string): Promise<Row | null> {
  const r = await rest(env,
    `sync_profiles?code_hash=eq.${encodeURIComponent(key)}&select=data,schema_version,updated_at`);
  const rows = (await r.json().catch(() => null)) as Row[] | null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function upsertRow(env: SyncEnv, key: string, data: ProgressData, schemaVersion: number) {
  await rest(env, 'sync_profiles?on_conflict=code_hash', {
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
    return json({ error: 'storage not configured', code: 'DB_NOT_CONFIGURED' }, 503);
  console.error('sync failed', e);
  return json(
    { error: e instanceof Error ? e.message : 'sync failed', code: 'DB_ERROR' },
    e instanceof UpstreamError ? e.status : 502);
}

export async function handleSyncGet(req: Request, env: SyncEnv): Promise<Response> {
  const code = new URL(req.url).searchParams.get('code');
  if (!validCode(code)) return json({ error: 'valid code required' }, 400);
  try {
    const row = await readRow(env, await hash(code));
    return json({ data: row ? normalizeProgress(row.data) : null });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function handleSyncPut(req: Request, env: SyncEnv): Promise<Response> {
  const body = (await req.json().catch(() => null)) as
    { code?: unknown; data?: unknown } | null;
  if (!validCode(body?.code) || !body?.data || typeof body.data !== 'object')
    return json({ error: 'code and data required' }, 400);
  if (JSON.stringify(body.data).length > 512_000)
    return json({ error: 'data too large' }, 413);
  const incoming = normalizeProgress(body.data as ProgressData);
  const key = await hash(body.code);
  try {
    const cur = await readRow(env, key);
    const merged = cur ? mergeProgress(normalizeProgress(cur.data), incoming) : incoming;
    await upsertRow(env, key, merged, Math.max(merged.schemaVersion ?? 1, SCHEMA_VERSION));
    return json({ ok: true, data: merged });
  } catch (e) {
    return errorResponse(e);
  }
}
