// Next.js wrapper (Netlify / local dev). Logic lives in lib/server/sync.ts,
// shared with the Cloudflare Pages Function in functions/api/sync.ts.
import { NextRequest } from 'next/server';
import { handleSyncGet, handleSyncPut } from '@/lib/server/sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const env = () => ({
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
});

export const GET = (req: NextRequest) => handleSyncGet(req, env());
export const PUT = (req: NextRequest) => handleSyncPut(req, env());
