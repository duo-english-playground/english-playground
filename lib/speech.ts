// Pronunciation via server TTS proxy (/api/tts -> Google Translate TTS mp3),
// played with an Audio element. Mobile browsers often lack an English voice
// pack, making speechSynthesis silent, so device TTS is only a fallback.
// TTS is queue-based: speakQueue reads lines one by one via onend so lines
// never truncate each other. speak() interrupts by default (word taps),
// pass { interrupt: false } to chain after the current utterance.
import { songById } from './songs';

export type SpeakOptions = {
  rate?: number; interrupt?: boolean; onEnd?: () => void;
  mode?: 'sing'; line?: number; song?: string;
  /** Preloaded audio object URL (internal, used by speakQueue). */
  src?: string;
};

export function ttsUrl(text: string, opts: SpeakOptions = {}): string {
  const mode = opts.mode === 'sing'
    ? `&mode=sing&line=${opts.line ?? 0}${opts.song ? `&song=${encodeURIComponent(opts.song)}` : ''}` : '';
  return `/api/tts?v=5&lang=en${mode}&text=${encodeURIComponent(text)}`;
}

let currentAudio: HTMLAudioElement | null = null;
let playGen = 0;
let singSources: AudioBufferSourceNode[] = [];
let singVoiceGain: GainNode | null = null;

function stopSingVoice() {
  const nodes = singSources; singSources = [];
  nodes.forEach(n => { try { n.stop(); } catch { /* already stopped */ } });
  if (singVoiceGain) { try { singVoiceGain.disconnect(); } catch { /* noop */ } singVoiceGain = null; }
}

function stopAudio() {
  playGen++;
  stopSingVoice();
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


const clampRate = (r: number) => Math.min(1.5, Math.max(0.75, r));

/** Piano-ish note: triangle fundamental + quiet octave harmonic, quick
 *  attack, long decay. Scheduled lookahead, never timer-driven. */
function pianoNote(freq: number, startAt: number, dur: number, vol = 0.05) {
  const ac = audio(); if (!ac) return;
  const bus = accompanimentBus(ac);
  [[freq, vol, 'triangle'], [freq * 2, vol * 0.35, 'sine']].forEach(([f, v, type]) => {
    const o = ac.createOscillator(); const g = ac.createGain();
    o.type = type as OscillatorType; o.frequency.setValueAtTime(f as number, startAt);
    g.gain.setValueAtTime(0, startAt);
    g.gain.linearRampToValueAtTime(v as number, startAt + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    o.connect(g).connect(bus);
    o.start(startAt); o.stop(startAt + dur + 0.05);
    singNodes.push(o);
    o.onended = () => { singNodes = singNodes.filter(n => n !== o); try { g.disconnect(); } catch { /* noop */ } };
  });
}

/** Accompaniment for one sung line, anchored at t0 so it is sample-synced
 *  with the voice: real melody on piano + soft C/F/G chord pad under it. */
function scheduleAccompaniment(notes: number[], t0: number, beat: number, lineIdx = 0) {
  const ac = audio(); if (!ac) return;
  stopSing();
  const base = 523.25; // C5 do
  const lineDur = beat * notes.length + beat * 0.8;
  const C = [130.81, 196.0, 261.63, 329.63];
  const G = [98.0, 146.83, 196.0, 246.94];
  const F = [87.31, 130.81, 174.61, 220.0];
  const resolves = notes[notes.length - 1] === 0;
  const chords = resolves ? [G, C] : (lineIdx % 2 === 1 ? [F, G] : [C, G]);
  chords.forEach((chord, ci) => {
    const startAt = t0 + ci * (lineDur / 2);
    chord.forEach(f => padNote(f, startAt, lineDur / 2 + 0.9, 0.014, 'triangle'));
  });
  notes.forEach((st, i) => {
    // Last note rings longer, like a real song ending.
    const dur = i === notes.length - 1 ? beat * 2.4 : beat * 1.9;
    pianoNote(base * Math.pow(2, st / 12), t0 + i * beat, dur, 0.045);
  });
}

/**
 * Client-side singing. The server Edge voice is unreachable from Netlify
 * (measured: mode=sing returns the flat Google fallback in ~0.9s), so the
 * pitch contour is applied here instead: fetch the spoken line, decode it,
 * and granular-resynthesize it — 120ms grains every 60ms, source position
 * mapped linearly across the line (time-stretch to nursery tempo, ~0.55s
 * per beat) while each grain's playbackRate follows the real melody note
 * at that moment (rate = 2^((note-median)/12), clamped 0.75-1.5). Pitch
 * and duration are decoupled, so the voice rises/falls with the tune
 * without speeding up or slowing down. Accompaniment is scheduled on the
 * same t0. Returns false (caller falls back to plain Audio playback) if
 * anything fails before the first grain sounds.
 */
async function singSpeak(
  text: string, opts: SpeakOptions, gen: number, finish: () => void,
): Promise<boolean> {
  const song = songById(opts.song);
  const notes = song?.lines[opts.line ?? 0]?.notes;
  const ac = audio();
  if (!song || !notes?.length || !ac) return false;
  try {
    await ac.resume();
    const url = opts.src ?? ttsUrl(text, {}); // clean spoken voice; pitch is ours
    const resp = await fetch(url);
    if (!resp.ok) return false;
    const raw = await resp.arrayBuffer();
    if (raw.byteLength < 500) return false;
    const buffer = await ac.decodeAudioData(raw.slice(0));
    if (gen !== playGen || buffer.duration < 0.3) return false;

    const beat = 0.55; // nursery tempo, seconds per melody step
    const lineDur = notes.length * beat + beat * 0.8; // last note held
    const sorted = [...notes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const rateAt = (outSec: number) => {
      const idx = Math.min(notes.length - 1, Math.floor(outSec / beat));
      return clampRate(Math.pow(2, (notes[idx] - median) / 12));
    };

    const t0 = ac.currentTime + 0.08;
    scheduleAccompaniment(notes, t0, beat, opts.line ?? 0);

    const master = ac.createGain();
    master.gain.value = 0.95;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp).connect(ac.destination);
    singVoiceGain = master;

    const grainDur = 0.12, hop = 0.06;
    const sources: AudioBufferSourceNode[] = [];
    for (let out = 0; out < lineDur; out += hop) {
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const r0 = rateAt(out), r1 = rateAt(out + hop);
      src.playbackRate.setValueAtTime(r0, t0 + out);
      src.playbackRate.linearRampToValueAtTime(r1, t0 + out + hop); // smooth glide
      const g = ac.createGain();
      // Triangular (Hann-like) window; 50% overlap sums to ~constant.
      g.gain.setValueAtTime(0, t0 + out);
      g.gain.linearRampToValueAtTime(0.85, t0 + out + grainDur / 2);
      g.gain.linearRampToValueAtTime(0, t0 + out + grainDur);
      src.connect(g).connect(master);
      // Source position maps linearly over the whole line: stretch factor
      // is buffer.duration/lineDur regardless of pitch rate.
      const srcPos = Math.min(
        (out / lineDur) * buffer.duration,
        Math.max(0, buffer.duration - grainDur * r0 - 0.02),
      );
      src.start(t0 + out, srcPos, grainDur * Math.max(r0, r1) + 0.02);
      src.onended = () => { try { g.disconnect(); } catch { /* noop */ } };
      sources.push(src);
    }
    singSources = sources;
    // Finish only after the last held note has fully sounded.
    setTimeout(() => { if (gen === playGen) finish(); }, (lineDur + 0.35) * 1000);
    return true;
  } catch {
    return false;
  }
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
  const tryPlay = () => {
    if (done || gen !== playGen) return;
    attempt++;
    try {
      const src = attempt === 1 && opts.src ? opts.src
        : `${ttsUrl(text, opts)}${attempt > 1 ? `&retry=${attempt}` : ''}`;
      const a = new Audio(src);
      a.preload = 'auto';
      // Server voice already slowed (Edge rate 0.85; sing slower still);
      // gentle extra slow only, and never slow singing further.
      a.playbackRate = opts.mode === 'sing' ? 1
        : Math.min(1, Math.max(0.85, (opts.rate ?? 0.72) / 0.85));
      currentAudio = a;
      let started = false;
      const onFail = () => {
        if (done || gen !== playGen || started) return;
        if (attempt < 2) { tryPlay(); return; } // one automatic retry
        speakFallback(text, opts, finish);
      };
      a.onplaying = () => {
        started = true;
        if (opts.mode === 'sing') {
          const sg = songById(opts.song);
          const ns = sg?.lines[opts.line ?? 0]?.notes;
          const ac = audio();
          if (ns?.length && ac) scheduleAccompaniment(ns, ac.currentTime + 0.05, 0.55, opts.line ?? 0);
        }
        // Now bound by real duration (+ slack), not a guess.
        const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : 30000;
        armSafety(dur + 5000);
      };
      a.onended = () => { if (currentAudio === a) currentAudio = null; finish(); };
      a.onerror = onFail;
      a.play().catch(onFail);
    } catch {
      if (attempt < 2) tryPlay(); else speakFallback(text, opts, finish);
    }
  };
  if (opts.mode === 'sing') {
    void singSpeak(text, opts, gen, finish).then(ok => {
      if (!ok && !done && gen === playGen) tryPlay(); // plain Audio fallback
    });
  } else {
    tryPlay();
  }
  return true;
}

export function cancelSpeech(): void {
  stopAudio();
  stopSing();
  try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
}

/** Read lines sequentially; onLine(i) fires as each line starts. Returns a stop fn.
 *  Each line waits for its audio to truly finish AND a minimum display time
 *  (at least 2s, scaled by length), plus a 600ms gap — so even if audio
 *  fails instantly, lines never fast-forward. */
export function speakQueue(
  lines: string[],
  opts: { rate?: number; mode?: 'sing'; song?: string; onLine?: (i: number) => void; onDone?: () => void } = {},
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let i = 0;
  // Preload every line up front (parallel, one retry each) so the last
  // line is never waiting on / failing its network fetch when reached.
  const preloads = lines.map((line, idx) => (async (): Promise<string | undefined> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(ttsUrl(line, opts.mode === 'sing' ? {} : { mode: opts.mode, line: idx, song: opts.song }));
        if (!r.ok) continue;
        const blob = await r.blob();
        if (blob.size > 500) return URL.createObjectURL(blob);
      } catch { /* retry once, then speak() falls back to direct URL */ }
    }
    return undefined;
  })());
  const objectUrls: string[] = [];
  preloads.forEach(p => p.then(u => { if (u) objectUrls.push(u); }));
  const cleanup = () => objectUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* noop */ } });
  const next = async () => {
    if (stopped) return;
    if (i >= lines.length) { cleanup(); opts.onDone?.(); return; }
    const idx = i++;
    const line = lines[idx];
    const src = await preloads[idx].catch(() => undefined);
    if (stopped) return;
    opts.onLine?.(idx);
    const started = Date.now();
    const singNotes = opts.mode === 'sing' ? songById(opts.song)?.lines[idx]?.notes : undefined;
    const minMs = singNotes?.length
      ? singNotes.length * 550 + 440
      : Math.max(2200, line.length * 170);
    let advanced = false;
    const advance = () => {
      if (advanced || stopped) return;
      advanced = true;
      const wait = Math.max(600, minMs - (Date.now() - started) + 600);
      timer = setTimeout(() => { void next(); }, wait);
    };
    speak(line, { rate: opts.rate ?? 0.8, mode: opts.mode, line: idx, song: opts.song, src, interrupt: idx === 0, onEnd: advance });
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
// Soft continuous accompaniment bus: one master gain through a low-pass
// filter, created once. Every note of a line is scheduled in a single
// lookahead pass against one absolute start time, so nothing depends on
// timers firing on the main thread (the old per-note/clap scheduling
// sounded staccato and "卡" on mobile).
let singBus: GainNode | null = null;
let singNodes: OscillatorNode[] = [];
function accompanimentBus(ac: AudioContext): GainNode {
  if (!singBus) {
    singBus = ac.createGain();
    singBus.gain.value = 1;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.4;
    singBus.connect(lp).connect(ac.destination);
  }
  return singBus;
}
/** One legato note: slow attack, long overlapping release — no clicks. */
function padNote(freq: number, startAt: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(); const g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, startAt);
  const attack = Math.min(0.45, dur * 0.35);
  const release = Math.min(0.7, dur * 0.45);
  g.gain.setValueAtTime(0, startAt);
  g.gain.linearRampToValueAtTime(vol, startAt + attack);
  g.gain.setValueAtTime(vol, Math.max(startAt + attack, startAt + dur - release));
  g.gain.linearRampToValueAtTime(0, startAt + dur);
  o.connect(g).connect(accompanimentBus(ac));
  o.start(startAt); o.stop(startAt + dur + 0.05);
  singNodes.push(o);
  o.onended = () => { singNodes = singNodes.filter(n => n !== o); try { g.disconnect(); } catch { /* noop */ } };
}
/** Fade out and cancel any scheduled accompaniment (stop button / replay). */
function stopSing() {
  const ac = ctx; if (!ac || !singBus || singNodes.length === 0) { singNodes = []; return; }
  const t = ac.currentTime;
  try {
    singBus.gain.cancelScheduledValues(t);
    singBus.gain.setValueAtTime(singBus.gain.value, t);
    singBus.gain.linearRampToValueAtTime(0, t + 0.15);
    singBus.gain.setValueAtTime(1, t + 0.2);
  } catch { /* noop */ }
  const nodes = singNodes; singNodes = [];
  nodes.forEach(n => { try { n.stop(t + 0.18); } catch { /* already stopped */ } });
}

// Same do-mi-sol contours the server sings (MELODIES in app/api/tts).
const SING_MELODIES = [
  [0, 4, 7, 4, 0, 4, 7, 4],
  [7, 4, 2, 4, 7, 4, 2, 0],
  [0, 4, 7, 9, 7, 4, 7, 9],
  [7, 9, 7, 4, 2, 4, 2, 0],
];

export const sfx = {
  click: () => tone(660, 0, 0.09, 'triangle', 0.08),
  pop: () => { tone(520, 0, 0.08, 'sine', 0.14); tone(880, 0.05, 0.1, 'sine', 0.12); },
  correct: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.22, 'triangle', 0.16)),
  wrong: () => { tone(220, 0, 0.25, 'sine', 0.1); tone(196, 0.12, 0.3, 'sine', 0.09); },
  star: () => [784, 988, 1175, 1568, 2093].forEach((f, i) => tone(f, i * 0.08, 0.3, 'sine', 0.14)),
  fanfare: () => [523, 523, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.32, 'triangle', 0.16)),
  beat: (accent = false) => tone(accent ? 1180 : 880, 0, 0.06, 'square', accent ? 0.05 : 0.03),
  clap: () => { tone(1500, 0, 0.05, 'square', 0.04); tone(1200, 0.04, 0.05, 'square', 0.035); },
  stopSing,
  /** Soft pad + sparse legato melody under one sung chant line.
   *  No claps/beat ticks; the whole line is scheduled at once (lookahead)
   *  with overlapping envelopes, well under the voice. */
  singLine: (line: number, notes?: number[], stepSec = 0.55) => {
    const ac = audio(); if (!ac) return;
    const melody = notes && notes.length ? notes : SING_MELODIES[((line % 4) + 4) % 4];
    scheduleAccompaniment(melody, ac.currentTime + 0.08, Math.max(0.55, stepSec), line);
  },
};
