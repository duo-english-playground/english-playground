// Follow-along pronunciation assessment via the browser SpeechRecognition
// API (webkitSpeechRecognition on Chrome/Android; en-US). Recognition is
// live-only — there is no API to transcribe a recorded blob — so it runs
// while the child speaks. iOS Safari and some in-app browsers do not
// support it; callers must offer the parent 3-level self-rating fallback
// instead of unconditional praise.

export type RepeatVerdict = 'correct' | 'close' | 'miss';
export interface RepeatScore {
  verdict: RepeatVerdict;
  /** 0..1 similarity of the best transcript to the target. */
  score: number;
  /** What the recognizer heard (best alternative), '' if nothing. */
  heard: string;
  /** Target words that did not match well — point these out gently. */
  wrongWords: string[];
}
export type ListenResult =
  | { ok: true; transcripts: string[] }
  | { ok: false; error: 'unsupported' | 'not-allowed' | 'no-speech' | 'network' | 'audio-capture' | 'aborted' | 'unknown' };

interface RecognitionAlternative { transcript: string }
interface RecognitionResultItem { isFinal: boolean; length: number; [i: number]: RecognitionAlternative }
interface RecognitionEventLike { resultIndex: number; results: { length: number; [i: number]: RecognitionResultItem } }
interface RecognitionErrorLike { error: string }
export interface SpeechRecognitionLike {
  lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: RecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
}

export function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}
export const recognitionSupported = (): boolean => !!speechRecognitionCtor();

/** Listen once for a short follow-along utterance. Resolves, never rejects.
 *  `registerStop` hands the caller a stop fn (tap-to-stop button). */
export function listenOnce(opts: {
  timeoutMs?: number;
  registerStop?: (stop: () => void) => void;
} = {}): Promise<ListenResult> {
  const Ctor = speechRecognitionCtor();
  if (!Ctor) return Promise.resolve({ ok: false, error: 'unsupported' });
  return new Promise(resolve => {
    let rec: SpeechRecognitionLike;
    try { rec = new Ctor(); } catch { resolve({ ok: false, error: 'unsupported' }); return; }
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    let settled = false;
    let finalAlts: string[] = [];
    let interim = '';
    const finish = (r: ListenResult) => {
      if (settled) return; settled = true;
      clearTimeout(timer);
      try { rec.onresult = null; rec.onerror = null; rec.onend = null; } catch { /* noop */ }
      resolve(r);
    };
    // Hard cap so a stuck recognizer never leaves the child waiting.
    const timer = setTimeout(() => {
      try { rec.stop(); } catch { /* noop */ }
      // Give onend a brief chance to deliver a final result.
      setTimeout(() => finish(finalAlts.length || interim
        ? { ok: true, transcripts: finalAlts.length ? finalAlts : [interim] }
        : { ok: false, error: 'no-speech' }), 600);
    }, opts.timeoutMs ?? 7000);
    opts.registerStop?.(() => { try { rec.stop(); } catch { /* noop */ } });
    rec.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          finalAlts = [];
          for (let j = 0; j < res.length; j++) finalAlts.push(res[j].transcript);
        } else if (res[0]) interim = res[0].transcript;
      }
      if (finalAlts.length) { try { rec.stop(); } catch { /* noop */ } }
    };
    rec.onerror = e => {
      const known = ['not-allowed', 'no-speech', 'network', 'audio-capture', 'aborted'] as const;
      const err = (known as readonly string[]).includes(e.error)
        ? (e.error as typeof known[number]) : 'unknown';
      // A final transcript already captured beats a trailing error.
      if (finalAlts.length) finish({ ok: true, transcripts: finalAlts });
      else finish({ ok: false, error: err });
    };
    rec.onend = () => finish(finalAlts.length || interim
      ? { ok: true, transcripts: finalAlts.length ? finalAlts : [interim] }
      : { ok: false, error: 'no-speech' });
    try { rec.start(); } catch { finish({ ok: false, error: 'unknown' }); }
  });
}

// ---- Scoring: forgiving for a 4-year-old, but honest ----
const DIGITS: Record<string, string> = {
  '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five',
  '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten',
};
// Recognizer homophones / near-misses that should count as the target.
const HOMOPHONES: Record<string, string> = {
  by: 'bye', buy: 'bye', hi: 'hello', hey: 'hello',
  too: 'two', to: 'two', for: 'four', ate: 'eight',
  mom: 'mommy', mum: 'mommy', mummy: 'mommy', dad: 'daddy',
  ok: 'okay', yeah: 'yes', yep: 'yes',
};
export function normalizeSpeech(text: string): string[] {
  return text.toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/i'm/g, 'i am').replace(/it's/g, 'it is')
    .replace(/you're/g, 'you are').replace(/what's/g, 'what is')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/).filter(Boolean)
    .map(t => DIGITS[t] ?? HOMOPHONES[t] ?? t);
}
function levRatio(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}
function tokenScore(target: string, heard: string[]): number {
  let best = 0;
  for (const h of heard) {
    let s = levRatio(target, h);
    // Same starting sound + close length is a good attempt at this age.
    if (target[0] === h[0] && Math.abs(target.length - h.length) <= 2) s = Math.max(s, 0.6);
    if (target.startsWith(h) && h.length >= 3) s = Math.max(s, 0.75);
    best = Math.max(best, s);
  }
  return best;
}
/** Compare recognizer alternatives against the target word/sentence. */
export function scoreRepeat(target: string, transcripts: string[]): RepeatScore {
  const targetTokens = normalizeSpeech(target);
  let best: RepeatScore = { verdict: 'miss', score: 0, heard: transcripts[0]?.trim() ?? '', wrongWords: targetTokens };
  for (const t of transcripts) {
    const heard = normalizeSpeech(t);
    if (!heard.length || !targetTokens.length) continue;
    const per = targetTokens.map(tok => tokenScore(tok, heard));
    const score = per.reduce((a, b) => a + b, 0) / per.length;
    if (score <= best.score) continue;
    const wrongWords = targetTokens.filter((_, i) => per[i] < 0.7);
    const verdict: RepeatVerdict =
      score >= 0.85 && wrongWords.length === 0 ? 'correct'
      : score >= 0.5 || per.some(s => s >= 0.85) ? 'close'
      : 'miss';
    best = { verdict, score, heard: t.trim(), wrongWords };
  }
  return best;
}
