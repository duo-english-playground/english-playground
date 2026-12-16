// Pronunciation via server TTS proxy (/api/tts -> Google Translate TTS mp3),
// played with an Audio element. Mobile browsers often lack an English voice
// pack, making speechSynthesis silent, so device TTS is only a fallback.
// TTS is queue-based: speakQueue reads lines one by one via onend so lines
// never truncate each other. speak() interrupts by default (word taps),
// pass { interrupt: false } to chain after the current utterance.
export type SpeakOptions = {
  rate?: number; interrupt?: boolean; onEnd?: () => void;
  /** Preloaded audio object URL (internal, used by speakQueue). */
  src?: string;
};

export function ttsUrl(text: string): string {
  return `/api/tts?v=6&lang=en&text=${encodeURIComponent(text)}`;
}

// ---- Preloaded audio cache: tap-to-hear must not wait on the network ----
// Lesson/game entry preloads every word of the sub-lesson; speak() then
// plays the cached blob URL instantly. Cache is keyed by exact text and
// capped so a long session cannot grow it without bound.
const audioCache = new Map<string, string>(); // text -> blob URL (ready)
const audioPending = new Map<string, Promise<string | undefined>>();
const CACHE_MAX = 240;

async function fetchAudioBlob(text: string, retry = false): Promise<string | undefined> {
  for (let attempt = 0; attempt < (retry ? 2 : 1); attempt++) {
    try {
      const ctl = new AbortController();
      const killer = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`${ttsUrl(text)}${attempt ? '&retry=1' : ''}`, { signal: ctl.signal });
      clearTimeout(killer);
      if (!r.ok) continue;
      const blob = await r.blob();
      if (blob.size > 100) return URL.createObjectURL(blob);
    } catch { /* timeout/network: retry once when asked */ }
  }
  return undefined;
}

function cachePut(text: string, url: string) {
  const existing = audioCache.get(text);
  if (existing && existing !== url) {
    try { URL.revokeObjectURL(existing); } catch { /* noop */ }
  }
  if (!existing && audioCache.size >= CACHE_MAX) {
    const oldest = audioCache.keys().next().value;
    if (oldest !== undefined) {
      const old = audioCache.get(oldest);
      audioCache.delete(oldest);
      if (old && old !== url) { try { URL.revokeObjectURL(old); } catch { /* noop */ } }
    }
  }
  audioCache.set(text, url);
}

/** Preload pronunciation audio for texts (deduped, silent).
 *  Concurrency is capped: a lesson preloads ~44 texts, and firing them
 *  all at once saturates the browser's per-host connections so the
 *  first word the child taps waits behind story/song audio. Texts are
 *  queued in call order (lesson words first), 4 at a time. */
const PRELOAD_CONCURRENCY = 4;
let preloadActive = 0;
const preloadQueue: Array<() => void> = [];
function pumpPreload() {
  while (preloadActive < PRELOAD_CONCURRENCY && preloadQueue.length) {
    const job = preloadQueue.shift()!;
    preloadActive++;
    job();
  }
}
export function preloadSpeech(texts: Iterable<string>, priority = false): void {
  if (typeof window === 'undefined') return;
  const queued: Array<() => void> = [];
  for (const raw of texts) {
    const text = raw?.trim();
    if (!text || audioCache.has(text) || audioPending.has(text)) continue;
    let resolveJob!: (url: string | undefined) => void;
    const job = new Promise<string | undefined>(res => { resolveJob = res; });
    audioPending.set(text, job);
    queued.push(() => {
      fetchAudioBlob(text, true).then(url => {
        audioPending.delete(text);
        if (url) cachePut(text, url);
        preloadActive--;
        resolveJob(url);
        pumpPreload();
      });
    });
  }
  if (priority) preloadQueue.unshift(...queued);
  else preloadQueue.push(...queued);
  pumpPreload();
}

let currentAudio: HTMLAudioElement | null = null;
let playGen = 0;
function stopAudio() {
  playGen++;
  if (currentAudio) {
    try {
      currentAudio.onplaying = null; currentAudio.onended = null; currentAudio.onerror = null;
      currentAudio.pause(); currentAudio.removeAttribute('src'); currentAudio.load();
    } catch { /* noop */ }
    currentAudio = null;
  }
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => v.lang?.toLowerCase().startsWith('en-us'))
    ?? voices.find(v => v.lang?.toLowerCase().startsWith('en'));
}

function speakFallback(text: string, opts: SpeakOptions, finish: () => void) {
  if (!('speechSynthesis' in window)) { finish(); return; }
  try {
    const synth = window.speechSynthesis;
    const doSpeak = () => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = opts.rate ?? 0.72; u.pitch = 1.1;
      const en = pickVoice();
      if (en) u.voice = en;
      u.onend = finish;
      u.onerror = finish;
      synth.resume();
      synth.speak(u);
    };
    if (pickVoice() || synth.getVoices().length > 0) {
      // cancel() then immediate speak() is dropped on some Android browsers.
      synth.cancel();
      setTimeout(doSpeak, 50);
    } else {
      // Voices load asynchronously; wait once for them.
      let waited = false;
      const onVoices = () => {
        if (waited) return; waited = true;
        synth.removeEventListener?.('voiceschanged', onVoices);
        synth.cancel();
        setTimeout(doSpeak, 50);
      };
      synth.addEventListener?.('voiceschanged', onVoices);
      synth.getVoices();
      setTimeout(onVoices, 600);
    }
  } catch { finish(); }
}


export function speak(text: string, rateOrOpts: number | SpeakOptions = 0.72): boolean {
  if (typeof window === 'undefined') {
    if (typeof rateOrOpts === 'object') rateOrOpts.onEnd?.();
    return false;
  }
  const opts: SpeakOptions = typeof rateOrOpts === 'number' ? { rate: rateOrOpts } : rateOrOpts;
  if (opts.interrupt !== false) { stopAudio(); try { window.speechSynthesis?.cancel(); } catch { /* noop */ } }
  const gen = playGen;
  let done = false;
  let safety: ReturnType<typeof setTimeout> | null = null;
  const finish = () => {
    if (done) return; done = true;
    if (safety) clearTimeout(safety);
    opts.onEnd?.();
  };
  // Safety net ONLY if audio never starts (load hang). Once it is playing,
  // 'ended' decides — the old fixed timeout fired mid-line on slow loads
  // and cut the chant's last line off via the celebrate voice.
  const armSafety = (ms: number) => {
    if (safety) clearTimeout(safety);
    safety = setTimeout(() => { if (gen === playGen && !done) finish(); }, ms);
  };
  armSafety(20000);
  let attempt = 0;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  const clearStart = () => { if (startTimer) { clearTimeout(startTimer); startTimer = null; } };
  const tryPlay = async () => {
    if (done || gen !== playGen) return;
    attempt++;
    // Resolve source: explicit src > ready cache > in-flight preload >
    // fresh fetch. Cached/preloaded audio plays with no network wait.
    let src = attempt === 1 ? (opts.src ?? audioCache.get(text)) : undefined;
    if (!src && attempt === 1 && audioPending.has(text)) {
      src = await Promise.race([
        audioPending.get(text)!,
        new Promise<undefined>(res => setTimeout(() => res(undefined), 2500)),
      ]);
      if (done || gen !== playGen) return;
    }
    if (!src) src = await fetchAudioBlob(text, false);
    if (done || gen !== playGen) return;
    if (!src) {
      if (attempt < 2) { void tryPlay(); return; }
      speakFallback(text, opts, finish); return;
    }
    if (!opts.src) cachePut(text, src);
    try {
      const a = new Audio(src);
      a.preload = 'auto';
      // Server voice already slowed; gentle extra slow only. Clear,
      // natural human reading — no pitch shifting (it sounded strange).
      a.playbackRate = Math.min(1, Math.max(0.85, (opts.rate ?? 0.72) / 0.85));
      currentAudio = a;
      let started = false;
      const onFail = () => {
        clearStart();
        if (done || gen !== playGen || started) return;
        try { a.pause(); } catch { /* noop */ }
        if (attempt < 2) { void tryPlay(); return; } // one automatic retry
        speakFallback(text, opts, finish);
      };
      // No sound within 3.5s = hung load: retry once, then device voice.
      // (Previously this waited up to 20s, which felt like "no sound".)
      clearStart();
      startTimer = setTimeout(onFail, 3500);
      a.onplaying = () => {
        started = true;
        clearStart();
        // Now bound by real duration (+ slack), not a guess.
        const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : 30000;
        armSafety(dur + 5000);
      };
      a.onended = () => { clearStart(); if (currentAudio === a) currentAudio = null; finish(); };
      a.onerror = onFail;
      a.play().catch(onFail);
    } catch {
      clearStart();
      if (attempt < 2) void tryPlay(); else speakFallback(text, opts, finish);
    }
  };
  void tryPlay();
  return true;
}

export function cancelSpeech(): void {
  stopAudio();
  try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
}

/** Read lines sequentially; onLine(i) fires as each line starts. Returns a stop fn.
 *  Each line waits for its audio to truly finish AND a minimum display time
 *  (at least 2s, scaled by length), plus a 600ms gap — so even if audio
 *  fails instantly, lines never fast-forward. */
export function speakQueue(
  lines: string[],
  opts: { rate?: number; onLine?: (i: number) => void; onDone?: () => void } = {},
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let i = 0;
  // Preload every line up front (parallel, one retry each) so the last
  // line is never waiting on / failing its network fetch when reached.
  preloadSpeech(lines, true);
  const preloads = lines.map(line => audioPending.get(line)
    ?? Promise.resolve(audioCache.get(line)));
  const cleanup = () => { /* shared cache owns the blob URLs */ };
  const next = async () => {
    if (stopped) return;
    if (i >= lines.length) { cleanup(); opts.onDone?.(); return; }
    const idx = i++;
    const line = lines[idx];
    const src = await preloads[idx].catch(() => undefined);
    if (stopped) return;
    opts.onLine?.(idx);
    const started = Date.now();
    const minMs = Math.max(2200, line.length * 170);
    let advanced = false;
    const advance = () => {
      if (advanced || stopped) return;
      advanced = true;
      const wait = Math.max(600, minMs - (Date.now() - started) + 600);
      timer = setTimeout(() => { void next(); }, wait);
    };
    speak(line, { rate: opts.rate ?? 0.8, src, interrupt: idx === 0, onEnd: advance });
  };
  void next();
  return () => { stopped = true; if (timer) clearTimeout(timer); cleanup(); cancelSpeech(); };
}

export const speakTwice = (text: string): boolean => {
  if (typeof window === 'undefined') return false;
  speakQueue([text, text], { rate: 0.72 });
  return true;
};

// ---- WebAudio synthesized sound effects (no audio files) ----
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}
function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.16) {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + start;
  const o = ac.createOscillator(); const g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
export const sfx = {
  click: () => tone(660, 0, 0.09, 'triangle', 0.08),
  pop: () => { tone(520, 0, 0.08, 'sine', 0.14); tone(880, 0.05, 0.1, 'sine', 0.12); },
  correct: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.22, 'triangle', 0.16)),
  wrong: () => { tone(220, 0, 0.25, 'sine', 0.1); tone(196, 0.12, 0.3, 'sine', 0.09); },
  star: () => [784, 988, 1175, 1568, 2093].forEach((f, i) => tone(f, i * 0.08, 0.3, 'sine', 0.14)),
  fanfare: () => [523, 523, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.32, 'triangle', 0.16)),
  beat: (accent = false) => tone(accent ? 1180 : 880, 0, 0.06, 'square', accent ? 0.05 : 0.03),
  clap: () => { tone(1500, 0, 0.05, 'square', 0.04); tone(1200, 0.04, 0.05, 'square', 0.035); },
};
