// Pronunciation via server TTS proxy (/api/tts -> Google Translate TTS mp3),
// played with an Audio element. Mobile browsers often lack an English voice
// pack, making speechSynthesis silent, so device TTS is only a fallback.
// TTS is queue-based: speakQueue reads lines one by one via onend so lines
// never truncate each other. speak() interrupts by default (word taps),
// pass { interrupt: false } to chain after the current utterance.
export type SpeakOptions = { rate?: number; interrupt?: boolean; onEnd?: () => void };

let currentAudio: HTMLAudioElement | null = null;
let playGen = 0;

function stopAudio() {
  playGen++;
  if (currentAudio) {
    try { currentAudio.pause(); currentAudio.removeAttribute('src'); currentAudio.load(); } catch { /* noop */ }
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
  const finish = () => { if (!done) { done = true; opts.onEnd?.(); } };
  // Safety net if neither ended nor error fires.
  const est = Math.max(2000, (text.length / 8) * 1000 / (opts.rate ?? 0.72));
  setTimeout(() => { if (gen === playGen) finish(); }, est + 4000);
  try {
    const a = new Audio(`/api/tts?v=2&lang=en&text=${encodeURIComponent(text)}`);
    a.preload = 'auto';
    // Server voice already slowed (Edge rate 0.85); gentle extra slow only.
    a.playbackRate = Math.min(1, Math.max(0.85, (opts.rate ?? 0.72) / 0.85));
    currentAudio = a;
    let fellBack = false;
    const fallback = () => {
      if (fellBack || done || gen !== playGen) return;
      fellBack = true;
      speakFallback(text, opts, finish);
    };
    a.onended = () => { if (currentAudio === a) currentAudio = null; finish(); };
    a.onerror = fallback;
    a.play().catch(fallback);
    return true;
  } catch {
    speakFallback(text, opts, finish);
    return true;
  }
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
  const next = () => {
    if (stopped) return;
    if (i >= lines.length) { opts.onDone?.(); return; }
    const idx = i++;
    const line = lines[idx];
    opts.onLine?.(idx);
    const started = Date.now();
    const minMs = Math.max(2000, line.length * 150);
    let advanced = false;
    const advance = () => {
      if (advanced || stopped) return;
      advanced = true;
      const wait = Math.max(600, minMs - (Date.now() - started) + 600);
      timer = setTimeout(next, wait);
    };
    speak(line, { rate: opts.rate ?? 0.8, interrupt: idx === 0, onEnd: advance });
  };
  next();
  return () => { stopped = true; if (timer) clearTimeout(timer); cancelSpeech(); };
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
