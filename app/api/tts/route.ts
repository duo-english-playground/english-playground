// Next.js wrapper (Netlify / local dev). Logic lives in lib/server/tts.ts,
// shared with the Cloudflare Pages Function in functions/api/tts.ts.
// This wrapper additionally injects the Node-only msedge-tts synthesizer
// (Edge neural voice en-US-AnaNeural); Cloudflare has no equivalent.
import { NextRequest } from 'next/server';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { handleTts, type EdgeSynth } from '@/lib/server/tts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const edgeSynth: EdgeSynth = async (ssmlInput, rate = 0.85, pitch = '+0%') => {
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
    return buf.byteLength > 500 ? new Uint8Array(buf) : null;
  } catch { return null; }
};

export const GET = (req: NextRequest) => handleTts(req, edgeSynth);
