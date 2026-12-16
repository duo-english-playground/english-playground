import { NextRequest, NextResponse } from 'next/server';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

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
  'Netlify-Vary': 'query=text',
  'CDN-Cache-Control': 'no-store',
};

function mp3(buf: Buffer, type = 'audio/mpeg') {
  return new NextResponse(new Uint8Array(buf), {
    headers: { 'Content-Type': type, 'Cache-Control': HEADERS['Cache-Control'], 'Netlify-Vary': 'query=text', 'CDN-Cache-Control': 'no-store', 'Content-Length': String(buf.byteLength) },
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

async function edgeNeural(text: string): Promise<Buffer | null> {
  try {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 12000 });
    await tts.setMetadata('en-US-AnaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(xmlEscape(text), { rate: 0.85 });
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('edge tts timeout')), 12000);
      audioStream.on('data', (d: Buffer) => chunks.push(Buffer.from(d)));
      audioStream.on('close', () => { clearTimeout(timer); resolve(); });
      audioStream.on('error', (e: Error) => { clearTimeout(timer); reject(e); });
    });
    const buf = Buffer.concat(chunks);
    return buf.byteLength > 500 ? buf : null;
  } catch { return null; }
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
  if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 });
  if (text.length > 200) return NextResponse.json({ error: 'text too long' }, { status: 400 });
  if (!/^[a-zA-Z-]{2,10}$/.test(lang)) return NextResponse.json({ error: 'bad lang' }, { status: 400 });

  // 1. Single word (incl. hyphenated like bye-bye): real human recording.
  if (/^[A-Za-z][A-Za-z-]*$/.test(text)) {
    const human = await humanRecording(text);
    if (human) return mp3(human.buf, human.type);
  }
  // 2. Edge neural voice.
  const edge = await edgeNeural(text);
  if (edge) return mp3(edge);
  // 3. Google Translate TTS.
  const google = await googleTts(text, lang);
  if (google) return mp3(google);

  return NextResponse.json({ error: 'all tts sources failed' }, { status: 502 });
}
