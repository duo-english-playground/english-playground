// Framework-agnostic /api/tts handler (Web APIs only), shared by:
// - app/api/tts/route.ts   (Next.js on Netlify / local dev; injects the
//                           Node-only msedge-tts synthesizer)
// - functions/api/tts.ts   (Cloudflare Pages Functions; no Edge voice —
//                           msedge-tts needs Node `ws`, and the Edge
//                           endpoint was unreachable from Netlify anyway)
//
// Voice chain, best first:
// 1. Single word: real human recording from Wikimedia Commons /
//    DictionaryAPI (prefer -us.mp3).
// 2. Sentences/chant/story (or word not found): Microsoft Edge neural
//    voice en-US-AnaNeural — only when an edgeSynth is injected.
// 3. Google Translate TTS.
// Client falls back to speechSynthesis only if this endpoint fails entirely.
import { songById } from '../songs';

/** Synthesize SSML/text to mp3 bytes, or null on failure. Node-only. */
export type EdgeSynth = (ssmlInput: string, rate?: number, pitch?: string) => Promise<Uint8Array | null>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });

function audioResponse(buf: Uint8Array, type = 'audio/mpeg') {
  return new Response(buf as BodyInit, {
    headers: {
      'Content-Type': type,
      // Cache per full URL (query included). Netlify-Vary stops the Netlify
      // CDN caching by path only, which once served "hello" for every word;
      // Cloudflare keys its cache on the full URL and ignores the header.
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'Netlify-Vary': 'query=text|mode|line|song',
      'CDN-Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      'Content-Length': String(buf.byteLength),
    },
  });
}

async function fetchAudio(url: string, timeoutMs = 3000): Promise<Uint8Array | null> {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'EnglishPlayground/1.0 (kids english learning app; contact duocai@muse.ai)' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.startsWith('audio') && ct !== 'application/ogg') return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.byteLength > 500 ? buf : null;
  } catch { return null; }
}

async function humanRecording(word: string): Promise<{ buf: Uint8Array; type: string } | null> {
  const w = word.toLowerCase();
  // Race every human source in parallel with short timeouts: the old
  // serial chain (Wikimedia x2, then DictionaryAPI, 8s each) could take
  // 10s+ before Google fallback even started — the main "tap, long
  // silence" cause. First real recording wins; all fail fast.
  const candidates: Promise<{ buf: Uint8Array; type: string } | null>[] = [
    ...[`En-us-${w}.ogg`, `En-${w}.ogg`].map(async name => {
      const buf = await fetchAudio(
        `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}`, 2500);
      return buf ? { buf, type: 'audio/ogg' } : null;
    }),
    (async () => {
      try {
        const r = await fetch(
          `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`,
          { signal: AbortSignal.timeout(2500) },
        );
        if (!r.ok) return null;
        const data = (await r.json()) as Array<{ phonetics?: Array<{ audio?: string }> }>;
        const audios = (Array.isArray(data) ? data : [])
          .flatMap(e => e.phonetics ?? [])
          .map(p => p.audio ?? '')
          .filter(a => a.startsWith('http'));
        const pick = audios.find(a => a.includes('-us.mp3'))
          ?? audios.find(a => a.endsWith('.mp3'))
          ?? audios[0];
        if (!pick) return null;
        const buf = await fetchAudio(pick, 2500);
        return buf ? { buf, type: 'audio/mpeg' } : null;
      } catch { return null; }
    })(),
  ];
  return new Promise(resolve => {
    let pending = candidates.length;
    let settled = false;
    for (const c of candidates) {
      c.then(hit => {
        if (settled) return;
        if (hit) { settled = true; resolve(hit); }
        else if (--pending === 0) { settled = true; resolve(null); }
      }).catch(() => {
        if (!settled && --pending === 0) { settled = true; resolve(null); }
      });
    }
  });
}

const xmlEscape = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// Singing: give every word a melody pitch (relative semitones, do-mi-sol
// children's-song contour) via nested SSML <prosody>, slowed down, so Ana
// sings the line instead of reading it. Contour varies by line index and
// the last line resolves back down to do. (Edge-only; unused on Cloudflare.)
const MELODIES: number[][] = [
  [0, 4, 7, 4, 0, 4, 7, 4],   // do mi sol mi
  [7, 4, 2, 4, 7, 4, 2, 0],   // sol mi re mi ... do
  [0, 4, 7, 9, 7, 4, 7, 9],   // do mi sol la
  [7, 9, 7, 4, 2, 4, 2, 0],   // sol la sol mi re mi re do
];

function singSsml(text: string, line: number, songNotes?: number[]): string {
  const melody = songNotes && songNotes.length ? songNotes : MELODIES[((line % MELODIES.length) + MELODIES.length) % MELODIES.length];
  const tokens = text.split(/(\s+)/).filter(t => t.length > 0);
  let wi = 0;
  const words = tokens.filter(t => !/^\s+$/.test(t));
  return tokens.map(tok => {
    if (/^\s+$/.test(tok)) return ' ';
    const isLast = wi === words.length - 1;
    let st = melody[Math.min(melody.length - 1, Math.floor(wi * melody.length / Math.max(1, words.length)))];
    if (isLast && !songNotes && line % MELODIES.length === MELODIES.length - 1) st = 0;
    if (isLast && songNotes) st = melody[melody.length - 1];
    wi++;
    const pitch = st >= 0 ? `+${st}st` : `${st}st`;
    return `<prosody pitch="${pitch}" rate="0.72">${xmlEscape(tok)}</prosody>`;
  }).join('');
}

async function edgeSing(edgeSynth: EdgeSynth, text: string, line: number, songNotes?: number[]): Promise<Uint8Array | null> {
  // 1. Nested per-word prosody in one synthesis (smoothest).
  const nested = await edgeSynth(singSsml(text, line, songNotes), 0.8);
  if (nested) return nested;
  // 2. Fallback: synthesize phrase chunks at melody pitches and concat the
  // mp3 frames (players handle concatenated mp3 fine).
  const melody = songNotes && songNotes.length ? songNotes : MELODIES[((line % MELODIES.length) + MELODIES.length) % MELODIES.length];
  const chunks = text.split(/(?<=[,!?])\s+|,\s+/).map(s => s.trim()).filter(Boolean);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const st = melody[Math.min(melody.length - 1, Math.floor(i * melody.length / Math.max(1, chunks.length)))];
    const buf = await edgeSynth(xmlEscape(chunks[i]), 0.72, st >= 0 ? `+${st}st` : `${st}st`);
    if (!buf) return null;
    parts.push(buf);
  }
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  if (total <= 500) return null;
  const buf = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.byteLength; }
  return buf;
}

async function googleTts(text: string, lang: string): Promise<Uint8Array | null> {
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.byteLength > 100 ? buf : null;
  } catch { return null; }
}

// Warm-instance memory cache: repeat words skip upstream entirely.
const memCache = new Map<string, { buf: Uint8Array; type: string }>();
function memPut(key: string, val: { buf: Uint8Array; type: string }) {
  if (memCache.size >= 300) {
    const oldest = memCache.keys().next().value;
    if (oldest !== undefined) memCache.delete(oldest);
  }
  memCache.set(key, val);
}

export async function handleTts(req: Request, edgeSynth?: EdgeSynth): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const text = (params.get('text') ?? '').trim();
  const lang = (params.get('lang') ?? 'en').trim() || 'en';
  const sing = params.get('mode') === 'sing';
  const line = Math.max(0, Math.min(15, parseInt(params.get('line') ?? '0', 10) || 0));
  const song = songById(params.get('song'));
  const songNotes = song?.lines[line]?.notes;
  if (!text) return json({ error: 'text required' }, 400);
  if (text.length > 200) return json({ error: 'text too long' }, 400);
  if (!/^[a-zA-Z-]{2,10}$/.test(lang)) return json({ error: 'bad lang' }, 400);

  const cacheKey = `${lang}|${sing ? `sing:${song?.id ?? ''}:${line}` : ''}|${text.toLowerCase()}`;
  const cached = memCache.get(cacheKey);
  if (cached) return audioResponse(cached.buf, cached.type);
  const serve = (buf: Uint8Array, type = 'audio/mpeg') => {
    memPut(cacheKey, { buf, type });
    return audioResponse(buf, type);
  };

  // 1. Single word (incl. hyphenated like bye-bye): real human recording,
  //    hedged — if no human source answers within 1.2s, Google starts in
  //    parallel and whichever finishes first wins. Skipped in sing mode.
  if (!sing && /^[A-Za-z][A-Za-z-]*$/.test(text)) {
    const humanP = humanRecording(text);
    const hedged = await Promise.race([
      humanP,
      new Promise<null>(res => setTimeout(() => res(null), 1200)),
    ]);
    if (hedged) return serve(hedged.buf, hedged.type);
    // First non-null wins; a fast failure must not cancel the other source.
    const winner = await new Promise<{ buf: Uint8Array; type: string } | null>(resolve => {
      let pending = 2; let settled = false;
      const done = (v: { buf: Uint8Array; type: string } | null) => {
        if (settled) return;
        if (v) { settled = true; resolve(v); }
        else if (--pending === 0) { settled = true; resolve(null); }
      };
      humanP.then(h => done(h ? { buf: h.buf, type: h.type } : null)).catch(() => done(null));
      googleTts(text, lang).then(g => done(g ? { buf: g, type: 'audio/mpeg' } : null)).catch(() => done(null));
    });
    if (winner) return serve(winner.buf, winner.type);
    // Both raced sources failed; fall through to Edge/Google retry below.
  }
  // 2. Edge neural voice (singing contour in sing mode), when available.
  if (edgeSynth) {
    const edge = sing
      ? await edgeSing(edgeSynth, text, line, songNotes)
      : await edgeSynth(xmlEscape(text), 0.85);
    if (edge) return serve(edge);
  }
  // 3. Google Translate TTS.
  const google = await googleTts(text, lang);
  if (google) return serve(google);

  return json({ error: 'all tts sources failed' }, 502);
}
