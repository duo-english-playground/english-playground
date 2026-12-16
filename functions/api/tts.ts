// Cloudflare Pages Function: /api/tts (GET).
// No Edge neural voice here (msedge-tts needs Node `ws`); single words use
// real human recordings, sentences use Google Translate TTS — the same
// chain Netlify effectively fell back to when Edge was unreachable.
import { handleTts } from '../../lib/server/tts';

type Ctx = { request: Request };

export const onRequestGet = ({ request }: Ctx) => handleTts(request);
