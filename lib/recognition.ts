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

/** Listen once for a short follow-along utterance. Resolves, never rejects,
 *  and ALWAYS settles: final result, error, end, tap-to-stop, or the hard
 *  timeout — whichever comes first. Android Chrome often never fires
 *  onend after stop(), so stop/final/timeout force-settle after a short
 *  grace instead of waiting for onend (that was the "说完了点没反应" bug).
 *  `registerStop` hands the caller a stop fn (tap-to-stop button);
 *  `onInterim` streams partial transcripts for live UI feedback. */
export function listenOnce(opts: {
  timeoutMs?: number;
  registerStop?: (stop: () => void) => void;
  onInterim?: (text: string) => void;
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
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const bestResult = (): ListenResult => finalAlts.length || interim
      ? { ok: true, transcripts: finalAlts.length ? finalAlts : [interim] }
      : { ok: false, error: 'no-speech' };
    const finish = (r: ListenResult) => {
      if (settled) return; settled = true;
      clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      try { rec.onresult = null; rec.onerror = null; rec.onend = null; } catch { /* noop */ }
      try { rec.abort(); } catch { /* noop */ }
      resolve(r);
    };
    // Force-settle after a grace period if onend never arrives.
    const settleSoon = (ms: number) => {
      if (settled || graceTimer) return;
      graceTimer = setTimeout(() => finish(bestResult()), ms);
    };
    // Hard cap: a result is guaranteed by timeoutMs, no extra waiting.
    const timer = setTimeout(() => {
      try { rec.stop(); } catch { /* noop */ }
      finish(bestResult());
    }, opts.timeoutMs ?? 7000);
    opts.registerStop?.(() => {
      if (settled) return;
      try { rec.stop(); } catch { /* noop */ }
      // onend may never fire on Android; settle with what we have.
      settleSoon(800);
    });
    rec.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          finalAlts = [];
          for (let j = 0; j < res.length; j++) finalAlts.push(res[j].transcript);
        } else if (res[0]) {
          interim = res[0].transcript;
          opts.onInterim?.(interim);
        }
      }
      if (finalAlts.length) {
        try { rec.stop(); } catch { /* noop */ }
        settleSoon(300);
      }
    };
    rec.onerror = e => {
      const known = ['not-allowed', 'no-speech', 'network', 'audio-capture', 'aborted'] as const;
      const err = (known as readonly string[]).includes(e.error)
        ? (e.error as typeof known[number]) : 'unknown';
      // Anything already heard beats a trailing error.
      if (finalAlts.length || interim) finish(bestResult());
      else finish({ ok: false, error: err });
    };
    rec.onend = () => finish(bestResult());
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
    // Same starting sound + close length is a good attempt at this age:
    // guarantee at least "close" for a single-word target.
    if (target[0] === h[0] && Math.abs(target.length - h.length) <= 2) s = Math.max(s, 0.65);
    if (target.startsWith(h) && h.length >= 3) s = Math.max(s, 0.75);
    if (h.startsWith(target) && target.length >= 3) s = Math.max(s, 0.75);
    best = Math.max(best, s);
  }
  return best;
}
// Function words don't carry the lesson; hitting a content ("core") word
// is enough for a 4-year-old even if the rest of the sentence is dropped.
const STOP_WORDS = new Set([
  'i', 'am', 'is', 'are', 'a', 'an', 'the', 'it', 'this', 'that', 'my',
  'you', 'your', 'me', 'we', 'do', 'can', 'what', 'where', 'how', 'many',
]);
/** Compare recognizer alternatives against the target word/sentence.
 *  Thresholds are deliberately forgiving: child speech + recognizer noise
 *  meant the old 0.85 bar almost never passed. correct >= 0.7 or a core
 *  word hit; close >= 0.4. */
export function scoreRepeat(target: string, transcripts: string[]): RepeatScore {
  const targetTokens = normalizeSpeech(target);
  let best: RepeatScore = { verdict: 'miss', score: 0, heard: transcripts[0]?.trim() ?? '', wrongWords: targetTokens };
  for (const t of transcripts) {
    const heard = normalizeSpeech(t);
    if (!heard.length || !targetTokens.length) continue;
    const per = targetTokens.map(tok => tokenScore(tok, heard));
    const score = per.reduce((a, b) => a + b, 0) / per.length;
    // The core word is the last content word (the frame filler in
    // "I like apples", the word itself for single-word targets). Hitting
    // an earlier verb ("like") while saying the wrong noun must not pass.
    let coreIdx = -1;
    targetTokens.forEach((tok, i) => {
      if (!STOP_WORDS.has(tok) && tok.length >= 3) coreIdx = i;
    });
    const coreHit = coreIdx >= 0 && per[coreIdx] >= 0.9;
    // A high sentence average must not pass when the core word itself is
    // wrong ("I like bananas" for "I like apples" averages 0.76).
    const coreOk = coreIdx < 0 || per[coreIdx] >= 0.4;
    const verdict: RepeatVerdict =
      (score >= 0.7 && coreOk) || coreHit ? 'correct'
      : score >= 0.4 ? 'close'
      : 'miss';
    // Prefer the best verdict, then the best score (a core-word hit in a
    // later alternative should win over a higher-scoring near miss).
    const rank = { correct: 2, close: 1, miss: 0 } as const;
    if (rank[verdict] < rank[best.verdict]) continue;
    if (rank[verdict] === rank[best.verdict] && score <= best.score && best.heard) continue;
    const wrongWords = verdict === 'correct'
      ? []
      : targetTokens.filter((_, i) => per[i] < 0.7);
    best = { verdict, score, heard: t.trim(), wrongWords };
  }
  return best;
}
