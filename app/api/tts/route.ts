import { NextRequest, NextResponse } from 'next/server';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { songById } from '@/lib/songs';

// Server-side TTS proxy — mobile browsers often have no English voice pack,
// so speechSynthesis is silent. Voice chain, best first:
// 1. Single word: real human recording from DictionaryAPI / Wikimedia Commons
//    (prefer -us.mp3).
// 2. Sentences/chant/story (or word not found): Microsoft Edge neural voice
//    en-US-AnaNeural (child female voice, near-human, free, no key).
// 3. Google Translate TTS.
// Client falls back to speechSynthesis only if this endpoint fails entirely.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = {
  'Content-Type': 'audio/mpeg',
  // Netlify CDN caches by path and ignores ?text= unless told to vary,
  // which served the same audio for every word. Vary on the text param
  // and keep shared caching off; browsers may still cache per-URL.
  'Cache-Control': 'private, max-age=86400',
  'Netlify-Vary': 'query=text|mode|line|song',
  'CDN-Cache-Control': 'no-store',
};

function mp3(buf: Buffer, type = 'audio/mpeg') {
  return new NextResponse(new Uint8Array(buf), {
    headers: { 'Content-Type': type, 'Cache-Control': HEADERS['Cache-Control'], 'Netlify-Vary': 'query=text|mode|line|song', 'CDN-Cache-Control': 'no-store', 'Content-Length': String(buf.byteLength) },
  });
}

async function fetchAudio(url: string): Promise<Buffer | null> {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'EnglishPlayground/1.0 (kids english learning app; contact duocai@muse.ai)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.startsWith('audio') && ct !== 'application/ogg') return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.byteLength > 500 ? buf : null;
  } catch { return null; }
}

async function humanRecording(word: string): Promise<{ buf: Buffer; type: string } | null> {
  const w = word.toLowerCase();
  // Wikimedia Commons human pronunciations (En-us-<word>.ogg), verified live.
  for (const name of [`En-us-${w}.ogg`, `En-${w}.ogg`]) {
    const buf = await fetchAudio(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}`);
    if (buf) return { buf, type: 'audio/ogg' };
  }
  // DictionaryAPI phonetics audio (prefer -us.mp3) as second human source.
  try {
    const r = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`,
      { signal: AbortSignal.timeout(6000) },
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
    const buf = await fetchAudio(pick);
    return buf ? { buf, type: 'audio/mpeg' } : null;
  } catch { return null; }
}

const xmlEscape = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

async function edgeSynth(ssmlInput: string, rate = 0.85, pitch = '+0%'): Promise<Buffer | null> {
  try {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 15000 });
    await tts.setMetadata('en-US-AnaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(ssmlInput, { rate, pitch });
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('edge tts timeout')), 15000);
      audioStream.on('data', (d: Buffer) => chunks.push(Buffer.from(d)));
      audioStream.on('close', () => { clearTimeout(timer); resolve(); });
      audioStream.on('error', (e: Error) => { clearTimeout(timer); reject(e); });
    });
    const buf = Buffer.concat(chunks);
    return buf.byteLength > 500 ? buf : null;
  } catch { return null; }
}

async function edgeNeural(text: string): Promise<Buffer | null> {
  return edgeSynth(xmlEscape(text), 0.85);
}

// Singing: give every word a melody pitch (relative semitones, do-mi-sol
// children's-song contour) via nested SSML <prosody>, slowed down, so Ana
// sings the line instead of reading it. Contour varies by line index and
// the last line resolves back down to do.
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

async function edgeSing(text: string, line: number, songNotes?: number[]): Promise<Buffer | null> {
  // 1. Nested per-word prosody in one synthesis (smoothest).
  const nested = await edgeSynth(singSsml(text, line, songNotes), 0.8);
  if (nested) return nested;
  // 2. Fallback: synthesize phrase chunks at melody pitches and concat the
  // mp3 frames (players handle concatenated mp3 fine).
  const melody = songNotes && songNotes.length ? songNotes : MELODIES[((line % MELODIES.length) + MELODIES.length) % MELODIES.length];
  const chunks = text.split(/(?<=[,!?])\s+|,\s+/).map(s => s.trim()).filter(Boolean);
  const parts: Buffer[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const st = melody[Math.min(melody.length - 1, Math.floor(i * melody.length / Math.max(1, chunks.length)))];
    const buf = await edgeSynth(xmlEscape(chunks[i]), 0.72, st >= 0 ? `+${st}st` : `${st}st`);
    if (!buf) return null;
    parts.push(buf);
  }
  const buf = Buffer.concat(parts);
  return buf.byteLength > 500 ? buf : null;
}

async function googleTts(text: string, lang: string): Promise<Buffer | null> {
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.byteLength > 100 ? buf : null;
  } catch { return null; }
}

export async function GET(req: NextRequest) {
  const text = (req.nextUrl.searchParams.get('text') ?? '').trim();
  const lang = (req.nextUrl.searchParams.get('lang') ?? 'en').trim() || 'en';
  const sing = req.nextUrl.searchParams.get('mode') === 'sing';
  const line = Math.max(0, Math.min(15, parseInt(req.nextUrl.searchParams.get('line') ?? '0', 10) || 0));
  const song = songById(req.nextUrl.searchParams.get('song'));
  const songNotes = song?.lines[line]?.notes;
  if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 });
  if (text.length > 200) return NextResponse.json({ error: 'text too long' }, { status: 400 });
  if (!/^[a-zA-Z-]{2,10}$/.test(lang)) return NextResponse.json({ error: 'bad lang' }, { status: 400 });

  // 1. Single word (incl. hyphenated like bye-bye): real human recording.
  //    Skipped in sing mode — a chant line must be sung, not read.
  if (!sing && /^[A-Za-z][A-Za-z-]*$/.test(text)) {
    const human = await humanRecording(text);
    if (human) return mp3(human.buf, human.type);
  }
  // 2. Edge neural voice (singing contour in sing mode).
  const edge = sing ? await edgeSing(text, line, songNotes) : await edgeNeural(text);
  if (edge) return mp3(edge);
  // 3. Google Translate TTS.
  const google = await googleTts(text, lang);
  if (google) return mp3(google);

  return NextResponse.json({ error: 'all tts sources failed' }, { status: 502 });
}
