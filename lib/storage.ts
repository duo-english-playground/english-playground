// Cloud storage: progress lives in Supabase Postgres (via /api/sync).
// The browser only remembers the family sync code in localStorage — never
// progress itself. Stable IDs + schemaVersion + additive migrations keep
// old progress forward-compatible; unknown fields are preserved.

export type MasteryState = 'new' | 'learning' | 'familiar' | 'mastered';
export type ItemProgress = {
  id: string;
  state: MasteryState;
  heard: number;        // times listened
  repeated: number;     // times repeated aloud / recorded
  listenCorrect: number;
  listenWrong: number;
  lastSeenAt: number;   // epoch ms
  nextReviewAt: number; // spaced repetition: 1d / 3d / 7d
  updatedAt: number;
  [k: string]: unknown; // forward-compat: keep unknown fields
};
export type ProgressData = {
  schemaVersion: number;
  stars: number;
  items: Record<string, ItemProgress>;
  lessonsDone: Record<string, number>; // unitId -> last completed epoch ms
  gameStats: { played: number; firstTryCorrect: number };
  updatedAt: number;
  [k: string]: unknown;
};

export const SCHEMA_VERSION = 1;
export const emptyProgress = (): ProgressData => ({
  schemaVersion: SCHEMA_VERSION, stars: 0, items: {}, lessonsDone: {},
  gameStats: { played: 0, firstTryCorrect: 0 }, updatedAt: Date.now(),
});

const DAY = 86400000;
export function deriveState(p: ItemProgress): MasteryState {
  const total = p.listenCorrect + p.listenWrong;
  const acc = total ? p.listenCorrect / total : 0;
  if (p.listenCorrect >= 5 && acc >= 0.85 && p.repeated >= 3) return 'mastered';
  if (p.listenCorrect >= 3 && acc >= 0.7) return 'familiar';
  if (p.heard > 0 || total > 0 || p.repeated > 0) return 'learning';
  return 'new';
}
function reviewDelay(state: MasteryState): number {
  return state === 'mastered' ? 7 * DAY : state === 'familiar' ? 3 * DAY : DAY;
}
export function touchItem(data: ProgressData, id: string,
  patch: Partial<Pick<ItemProgress, 'heard' | 'repeated' | 'listenCorrect' | 'listenWrong'>>): ProgressData {
  const now = Date.now();
  const cur: ItemProgress = data.items[id] ?? {
    id, state: 'new', heard: 0, repeated: 0, listenCorrect: 0, listenWrong: 0,
    lastSeenAt: 0, nextReviewAt: 0, updatedAt: now,
  };
  const next: ItemProgress = {
    ...cur,
    heard: cur.heard + (patch.heard ?? 0),
    repeated: cur.repeated + (patch.repeated ?? 0),
    listenCorrect: cur.listenCorrect + (patch.listenCorrect ?? 0),
    listenWrong: cur.listenWrong + (patch.listenWrong ?? 0),
    lastSeenAt: now, updatedAt: now,
  };
  next.state = deriveState(next);
  next.nextReviewAt = now + reviewDelay(next.state);
  return { ...data, items: { ...data.items, [id]: next }, updatedAt: now };
}
export function dueReviews(data: ProgressData, limit = 6): ItemProgress[] {
  const now = Date.now();
  return Object.values(data.items)
    .filter(p => p.state !== 'new' && p.nextReviewAt <= now)
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt).slice(0, limit);
}

// Merge rule (multi-device): union of learned items, max for stars/counts,
// per-item fields take max counters, latest updatedAt wins for state/times.
export function mergeProgress(a: ProgressData, b: ProgressData): ProgressData {
  const items: Record<string, ItemProgress> = { ...a.items };
  for (const [id, p] of Object.entries(b.items ?? {})) {
    const cur = items[id];
    if (!cur) { items[id] = p; continue; }
    const newer = p.updatedAt >= cur.updatedAt ? p : cur;
    const merged: ItemProgress = {
      ...cur, ...p, ...newer,
      heard: Math.max(cur.heard, p.heard),
      repeated: Math.max(cur.repeated, p.repeated),
      listenCorrect: Math.max(cur.listenCorrect, p.listenCorrect),
      listenWrong: Math.max(cur.listenWrong, p.listenWrong),
      lastSeenAt: Math.max(cur.lastSeenAt, p.lastSeenAt),
      nextReviewAt: Math.max(cur.nextReviewAt, p.nextReviewAt),
      updatedAt: Math.max(cur.updatedAt, p.updatedAt),
    };
    merged.state = deriveState(merged);
    items[id] = merged;
  }
  const lessonsDone = { ...a.lessonsDone };
  for (const [k, v] of Object.entries(b.lessonsDone ?? {}))
    lessonsDone[k] = Math.max(lessonsDone[k] ?? 0, v);
  return {
    ...a, ...b,
    schemaVersion: Math.max(a.schemaVersion ?? 1, b.schemaVersion ?? 1),
    stars: Math.max(a.stars ?? 0, b.stars ?? 0),
    items, lessonsDone,
    gameStats: {
      played: Math.max(a.gameStats?.played ?? 0, b.gameStats?.played ?? 0),
      firstTryCorrect: Math.max(a.gameStats?.firstTryCorrect ?? 0, b.gameStats?.firstTryCorrect ?? 0),
    },
    updatedAt: Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0),
  };
}

// ---- Normalise / migrate (additive only, preserve unknown fields) ----
export function normalizeProgress(raw: unknown): ProgressData {
  if (!raw || typeof raw !== 'object') return emptyProgress();
  const r = raw as ProgressData;
  const { syncCode: _legacy, ...rest } = r as ProgressData & { syncCode?: string };
  return {
    ...emptyProgress(), ...rest,
    items: r.items ?? {}, lessonsDone: r.lessonsDone ?? {},
    gameStats: Object.assign({ played: 0, firstTryCorrect: 0 }, r.gameStats ?? {}),
    schemaVersion: Math.max(r.schemaVersion ?? 1, SCHEMA_VERSION),
  };
}

// ---- Family sync code: the ONLY thing kept in the browser ----
const CODE_KEY = 'english-playground-sync-code';
export function getStoredSyncCode(): string | null {
  try { return localStorage.getItem(CODE_KEY); } catch { return null; }
}
export function storeSyncCode(code: string): void {
  try { localStorage.setItem(CODE_KEY, code.trim().toUpperCase()); } catch { /* private mode */ }
}
export function makeSyncCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const rand = new Uint32Array(8);
  crypto.getRandomValues(rand);
  const chars = Array.from(rand, n => alphabet[n % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

// ---- Cloud API client (Supabase via Next.js API routes) ----
export class SyncError extends Error {
  constructor(message: string, public kind: 'unconfigured' | 'network' | 'server') {
    super(message);
  }
}
async function parseError(r: Response): Promise<SyncError> {
  const j = await r.json().catch(() => null);
  if (j?.code === 'DB_NOT_CONFIGURED')
    return new SyncError('云端数据库未配置（缺少 DATABASE_URL），进度暂时无法保存', 'unconfigured');
  return new SyncError(j?.error ?? `云端保存失败（HTTP ${r.status}）`, 'server');
}
/** Load progress for a sync code. Returns null when no profile exists yet. */
export async function fetchProgress(code: string): Promise<ProgressData | null> {
  let r: Response;
  try { r = await fetch(`/api/sync?code=${encodeURIComponent(code)}`, { cache: 'no-store' }); }
  catch { throw new SyncError('网络连接失败，进度还没保存，请检查网络后重试', 'network'); }
  if (!r.ok) throw await parseError(r);
  const j = await r.json().catch(() => null);
  return j?.data ? normalizeProgress(j.data) : null;
}
/** Save progress; server merges with existing row and returns merged data. */
export async function saveProgressToCloud(code: string, data: ProgressData): Promise<ProgressData> {
  let r: Response;
  try {
    r = await fetch('/api/sync', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, data }),
    });
  } catch { throw new SyncError('网络连接失败，进度还没保存，请检查网络后重试', 'network'); }
  if (!r.ok) throw await parseError(r);
  const j = await r.json().catch(() => null);
  return j?.data ? normalizeProgress(j.data) : data;
}
