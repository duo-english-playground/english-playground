// Cloudflare Pages Function: /api/sync (GET/PUT).
// Env vars (Pages project -> Settings -> Variables and Secrets):
// SUPABASE_URL, SUPABASE_ANON_KEY — same values as on Netlify.
import { handleSyncGet, handleSyncPut, type SyncEnv } from '../../lib/server/sync';

type Ctx = { request: Request; env: SyncEnv };

export const onRequestGet = ({ request, env }: Ctx) => handleSyncGet(request, env);
export const onRequestPut = ({ request, env }: Ctx) => handleSyncPut(request, env);
