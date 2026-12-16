// Pronunciation via Web Speech API (en-US, slow) + WebAudio sound effects.
// TTS is queue-based: speakQueue reads lines one by one via onend so lines
// never truncate each other. speak() interrupts by default (word taps),
// pass { interrupt: false } to chain after the current utterance.
export type SpeakOptions = { rate?: number; interrupt?: boolean; onEnd?: () => void };

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => v.lang?.toLowerCase().startsWith('en-us'))
    ?? voices.find(v => v.lang?.toLowerCase().startsWith('en'));
}

export function speak(text: string, rateOrOpts: number | SpeakOptions = 0.72): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (typeof rateOrOpts === 'object') rateOrOpts.onEnd?.();
    return false;
  }
  const opts: SpeakOptions = typeof rateOrOpts === 'number' ? { rate: rateOrOpts } : rateOrOpts;
  try {
    if (opts.interrupt !== false) window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = opts.rate ?? 0.72; u.pitch = 1.1;
    const en = pickVoice();
    if (en) u.voice = en;
    let done = false;
    const finish = () => { if (!done) { done = true; opts.onEnd?.(); } };
    u.onend = finish;
    u.onerror = finish;
    // Fallback: some Android voices never fire onend.
    if (opts.onEnd) {
      const est = Math.max(1200, (text.length / 9) * 1000 / (opts.rate ?? 0.72));
      setTimeout(finish, est + 2500);
    }
    window.speechSynthesis.speak(u);
    return true;
  } catch { opts.onEnd?.(); return false; }
}

export function cancelSpeech(): void {
  try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
}

/** Read lines sequentially; onLine(i) fires as each line starts. Returns a stop fn. */
export function speakQueue(
  lines: string[],
  opts: { rate?: number; onLine?: (i: number) => void; onDone?: () => void } = {},
): () => void {
  let stopped = false;
  let i = 0;
  const next = () => {
    if (stopped) return;
    if (i >= lines.length) { opts.onDone?.(); return; }
    const idx = i++;
    opts.onLine?.(idx);
    speak(lines[idx], { rate: opts.rate ?? 0.8, interrupt: idx === 0, onEnd: () => setTimeout(next, 260) });
  };
  next();
  return () => { stopped = true; cancelSpeech(); };
}

export const speakTwice = (text: string): boolean => {
  let ok = true;
  const stop = speakQueue([text, text], { rate: 0.72 });
  void stop;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) ok = false;
  return ok;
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
