// OpenGOP optional pronunciation assessment worker.
// Pipeline ported from OpenGOP Studio (Apache-2.0, see /models/LICENSE and
// /models/NOTICE): CMUdict G2P + rule fallback, CTC forced alignment,
// prefix-suffix GOP-AF, 52-dim phone features, Mini-GOPT scorer.
// Runs only when a parent enables it and downloads the models; audio
// never leaves the device.
import * as ort from '/models/ort/ort.wasm.bundle.min.mjs';

const BLK = 0, SIL = 1, UNK = 2, PHONE_OFFSET = 3, VOCAB = 42;
const PHONES = ['AA','AE','AH','AO','AW','AY','B','CH','D','DH','EH','ER','EY','F','G','HH','IH','IY','JH','K','L','M','N','NG','OW','OY','P','R','S','SH','T','TH','UH','UW','V','W','Y','Z','ZH'];
const PHONE_ID = { '<blk>': BLK, '<sil>': SIL, '<unk>': UNK };
PHONES.forEach((p, i) => { PHONE_ID[p] = PHONE_OFFSET + i; });
const VOWELS = new Set(['AA','AE','AH','AO','AW','AY','EH','ER','EY','IH','IY','OW','OY','UH','UW']);
const SIBILANTS = new Set(['S','Z','SH','ZH','CH','JH']);
const VOICELESS = new Set(['P','T','K','F','TH','S','SH','CH','HH']);
const ALIASES = { AX:'AH', AXR:'ER', IX:'IH', UX:'UW', EL:'L', EM:'M', EN:'N', DX:'D', NX:'N', Q:'T', WH:'W', H:'HH' };
const NEG = -1e30, SR = 16000, FRAME_MS = 20, FEAT = 52;
const CACHE_NAME = 'opengop-models-v1';
const MODEL_BASE = '/models';

const logAdd = (a, b) => {
  if (a <= NEG * 0.5) return b;
  if (b <= NEG * 0.5) return a;
  const m = Math.max(a, b);
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
};
function logSumExp(a) {
  let m = NEG;
  for (const v of a) if (v > m) m = v;
  if (m <= NEG * 0.5) return NEG;
  let s = 0;
  for (const v of a) s += Math.exp(v - m);
  return m + Math.log(s);
}
function logSoftmax(logits, frames, vocab) {
  const out = new Float64Array(frames * vocab);
  for (let t = 0; t < frames; t++) {
    const o = t * vocab;
    let m = -Infinity;
    for (let v = 0; v < vocab; v++) if (logits[o + v] > m) m = logits[o + v];
    let s = 0;
    for (let v = 0; v < vocab; v++) s += Math.exp(logits[o + v] - m);
    const lse = m + Math.log(s);
    for (let v = 0; v < vocab; v++) out[o + v] = logits[o + v] - lse;
  }
  return out;
}
const minFrames = ids => ids.length + ids.filter((v, i) => i > 0 && v === ids[i - 1]).length;
function extended(ids) {
  const ext = new Int32Array(2 * ids.length + 1).fill(BLK);
  ids.forEach((id, i) => { ext[2 * i + 1] = id; });
  return ext;
}
/** CTC forward log-likelihood of the phone sequence. */
function ctcForwardLL(lp, frames, vocab, ids) {
  const f = ids.length;
  if (!frames) return NEG;
  if (!f) { let s = 0; for (let t = 0; t < frames; t++) s += lp[t * vocab + BLK]; return s; }
  if (minFrames(ids) > frames) return NEG;
  const ext = extended(ids), S = ext.length;
  const skip = new Uint8Array(S);
  for (let s = 3; s < S; s += 2) if (ext[s] !== ext[s - 2]) skip[s] = 1;
  let prev = new Float64Array(S).fill(NEG), cur = new Float64Array(S).fill(NEG);
  prev[0] = lp[ext[0]];
  if (S > 1) prev[1] = lp[ext[1]];
  for (let t = 1; t < frames; t++) {
    const o = t * vocab;
    for (let s = 0; s < S; s++) {
      let v = prev[s];
      if (s > 0) v = logAdd(v, prev[s - 1]);
      if (skip[s]) v = logAdd(v, prev[s - 2]);
      cur[s] = v + lp[o + ext[s]];
    }
    [prev, cur] = [cur, prev];
  }
  return S === 1 ? prev[0] : logAdd(prev[S - 1], prev[S - 2]);
}
/** Exact leave-one-out GOP-AF via one forward + one backward pass. */
function gopAf(lp, frames, vocab, ids) {
  const f = ids.length, gop = new Float32Array(f);
  if (!f || !frames || minFrames(ids) > frames) return { fullLL: NEG, gop };
  const ext = extended(ids), S = ext.length;
  const skipF = new Uint8Array(S), skipB = new Uint8Array(S);
  for (let s = 3; s < S; s += 2) if (ext[s] !== ext[s - 2]) skipF[s] = 1;
  for (let s = 1; s < S - 2; s += 2) if (ext[s] !== ext[s + 2]) skipB[s] = 1;
  const fwd = new Float64Array(frames * S).fill(NEG);
  fwd[0] = lp[ext[0]];
  if (S > 1) fwd[1] = lp[ext[1]];
  for (let t = 1; t < frames; t++) {
    const o = t * vocab, cur = t * S, prv = (t - 1) * S;
    for (let s = 0; s < S; s++) {
      let v = fwd[prv + s];
      if (s > 0) v = logAdd(v, fwd[prv + s - 1]);
      if (skipF[s]) v = logAdd(v, fwd[prv + s - 2]);
      fwd[cur + s] = v + lp[o + ext[s]];
    }
  }
  const last = (frames - 1) * S;
  const fullLL = logAdd(fwd[last + S - 1], fwd[last + S - 2]);
  if (fullLL <= NEG * 0.5) return { fullLL: NEG, gop };
  if (f === 1) {
    let blank = 0;
    for (let t = 0; t < frames; t++) blank += lp[t * vocab + BLK];
    gop[0] = blank <= NEG * 0.5 ? 0 : fullLL - blank;
    return { fullLL, gop };
  }
  const bwd = new Float64Array(frames * S).fill(NEG);
  bwd[last + S - 1] = lp[(frames - 1) * vocab + ext[S - 1]];
  bwd[last + S - 2] = lp[(frames - 1) * vocab + ext[S - 2]];
  for (let t = frames - 2; t >= 0; t--) {
    const o = t * vocab, cur = t * S, nxt = (t + 1) * S;
    for (let s = 0; s < S; s++) {
      let v = bwd[nxt + s];
      if (s + 1 < S) v = logAdd(v, bwd[nxt + s + 1]);
      if (skipB[s]) v = logAdd(v, bwd[nxt + s + 2]);
      bwd[cur + s] = v + lp[o + ext[s]];
    }
  }
  const head = new Float64Array(frames);
  head[0] = bwd[3];
  for (let t = 1; t < frames; t++) head[t] = fwd[(t - 1) * S] + bwd[t * S + 3];
  const headLL = logSumExp(head);
  gop[0] = headLL <= NEG * 0.5 ? 0 : fullLL - headLL;
  const mid = new Float64Array(Math.max(1, frames - 1));
  for (let n = 1; n < f - 1; n++) {
    if (frames <= 1) { gop[n] = 0; continue; }
    mid.fill(NEG);
    const distinct = ids[n - 1] !== ids[n + 1];
    for (let t = 1; t < frames; t++) {
      const prv = (t - 1) * S;
      const j = distinct ? logAdd(fwd[prv + 2 * n], fwd[prv + 2 * n - 1]) : fwd[prv + 2 * n];
      mid[t - 1] = j + bwd[t * S + 2 * n + 3];
    }
    const ll = logSumExp(mid);
    gop[n] = ll <= NEG * 0.5 ? 0 : fullLL - ll;
  }
  const tailLL = logAdd(fwd[last + 2 * f - 3], fwd[last + 2 * f - 2]);
  gop[f - 1] = tailLL <= NEG * 0.5 ? 0 : fullLL - tailLL;
  return { fullLL, gop };
}
/** Viterbi forced alignment: [startFrame, endFrame) per phone. */
function align(lp, frames, vocab, ids) {
  const f = ids.length;
  if (!f) return [];
  if (!frames) return ids.map(() => [0, 0]);
  if (minFrames(ids) > frames) {
    return ids.map((_, i) => {
      const a = Math.floor(i * frames / f);
      return [a, Math.min(frames, Math.max(a + 1, Math.floor((i + 1) * frames / f)))];
    });
  }
  const ext = extended(ids), S = ext.length;
  const score = new Float64Array(frames * S).fill(NEG);
  const back = new Uint8Array(frames * S);
  score[0] = lp[ext[0]];
  score[1] = lp[ext[1]];
  for (let t = 1; t < frames; t++) {
    const o = t * vocab, cur = t * S, prv = (t - 1) * S;
    for (let s = 0; s < S; s++) {
      let best = score[prv + s], move = 0;
      if (s > 0 && score[prv + s - 1] > best) { best = score[prv + s - 1]; move = 1; }
      if (s >= 2 && ext[s] !== BLK && ext[s] !== ext[s - 2] && score[prv + s - 2] > best) {
        best = score[prv + s - 2]; move = 2;
      }
      score[cur + s] = best + lp[o + ext[s]];
      back[cur + s] = move;
    }
  }
  const last = (frames - 1) * S;
  let state = score[last + S - 1] >= score[last + S - 2] ? S - 1 : S - 2;
  const path = new Int32Array(frames);
  for (let t = frames - 1; t >= 0; t--) {
    path[t] = state;
    if (t > 0) state = Math.max(0, state - back[t * S + state]);
  }
  return ids.map((_, i) => {
    const target = 2 * i + 1;
    let a = -1, b = -1;
    for (let t = 0; t < frames; t++) if (path[t] === target) { if (a < 0) a = t; b = t; }
    if (a >= 0) return [a, b + 1];
    return [Math.min(i, frames - 1), Math.min(i + 1, frames)];
  });
}

// ---- G2P: CMUdict (BSD, see CMUDICT_LICENSE.txt) + morphology + LTS rules ----
const DIGRAPH = [['tion',['SH','AH0','N']],['sion',['ZH','AH0','N']],['ough',['AO1']],['igh',['AY1']],
  ['tch',['CH']],['dge',['JH']],['ch',['CH']],['sh',['SH']],['th',['TH']],['ph',['F']],['wh',['W']],
  ['ng',['NG']],['ck',['K']],['qu',['K','W']],['ee',['IY1']],['ea',['IY1']],['oo',['UW1']],['ou',['AW1']],
  ['ow',['OW1']],['oi',['OY1']],['oy',['OY1']],['ai',['EY1']],['ay',['EY1']],['au',['AO1']],['aw',['AO1']],
  ['ie',['IY1']],['er',['ER0']],['ir',['ER1']],['ur',['ER1']],['ar',['AA1','R']],['or',['AO1','R']]];
const LETTER = { a:['AE1'],b:['B'],c:['K'],d:['D'],e:['EH1'],f:['F'],g:['G'],h:['HH'],i:['IH1'],j:['JH'],
  k:['K'],l:['L'],m:['M'],n:['N'],o:['AA1'],p:['P'],q:['K'],r:['R'],s:['S'],t:['T'],u:['AH1'],v:['V'],
  w:['W'],x:['K','S'],y:['IY0'],z:['Z'] };
const SUFFIX = [['ly',['L','IY0']],['ness',['N','AH0','S']],['ment',['M','AH0','N','T']],['ful',['F','AH0','L']],
  ['less',['L','AH0','S']],['able',['AH0','B','AH0','L']],['er',['ER0']],['est',['AH0','S','T']]];
const WEAK = { a:['AH0','EY1'], the:['DH AH0','DH IY0'], to:['T UW1','T AH0'], of:['AH1 V','AH0 V'],
  and:['AE1 N D','AH0 N D','AE0 N'], for:['F AO1 R','F ER0'], can:['K AE1 N','K AH0 N'] };
const NUMBER_WORD = { 0:'zero',1:'one',2:'two',3:'three',4:'four',5:'five',6:'six',7:'seven',8:'eight',
  9:'nine',10:'ten',11:'eleven',12:'twelve',13:'thirteen',14:'fourteen',15:'fifteen',16:'sixteen',
  17:'seventeen',18:'eighteen',19:'nineteen',20:'twenty',30:'thirty',40:'forty',50:'fifty',60:'sixty',
  70:'seventy',80:'eighty',90:'ninety',100:'hundred',1000:'thousand' };

function splitStress(phone) {
  const p = phone.trim().toUpperCase(), last = p[p.length - 1];
  return (last === '0' || last === '1' || last === '2')
    ? { base: p.slice(0, -1), stress: Number(last) } : { base: p, stress: -1 };
}
const basePhone = phone => {
  const b = ALIASES[splitStress(phone).base] ?? splitStress(phone).base;
  return b in PHONE_ID ? b : '<unk>';
};
const phoneId = phone => PHONE_ID[basePhone(phone)] ?? UNK;

let dictPromise = null;
async function cachedBuffer(url) {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(url);
      if (hit) return await hit.arrayBuffer();
    } catch { /* fall through to network */ }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.arrayBuffer();
}
function loadDict() {
  if (!dictPromise) {
    dictPromise = (async () => {
      const buf = await cachedBuffer(`${MODEL_BASE}/cmudict.json.gz`);
      const bytes = new Uint8Array(buf);
      let text;
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') throw new Error('no gzip support');
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        text = await new Response(stream).text();
      } else text = new TextDecoder().decode(buf);
      const dict = JSON.parse(text);
      for (const [w, variants] of Object.entries(WEAK)) {
        dict[w] = dict[w] ?? [];
        for (const v of variants) if (!dict[w].includes(v)) dict[w].push(v);
      }
      return dict;
    })().catch(e => { dictPromise = null; throw e; });
  }
  return dictPromise;
}
const dictVariants = (dict, word) => {
  const v = dict[word];
  if (!v?.length) return null;
  const parsed = v.map(s => s.split(' ').filter(Boolean)).filter(p => p.length);
  return parsed.length ? parsed : null;
};
function pluralize(phones) {
  const out = [...phones], last = basePhone(out[out.length - 1] ?? '');
  if (SIBILANTS.has(last)) out.push('IH0', 'Z');
  else if (VOICELESS.has(last)) out.push('S');
  else out.push('Z');
  return out;
}
function pastTense(phones) {
  const out = [...phones], last = basePhone(out[out.length - 1] ?? '');
  if (last === 'T' || last === 'D') out.push('IH0', 'D');
  else if (VOICELESS.has(last)) out.push('T');
  else out.push('D');
  return out;
}
function lts(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return ['AH0'];
  const out = [];
  let i = 0;
  while (i < w.length && !(i === w.length - 1 && w[i] === 'e' && out.some(p => VOWELS.has(splitStress(p).base)))) {
    if (w[i] === 'c' && i + 1 < w.length && 'eiy'.includes(w[i + 1])) { out.push('S'); i++; continue; }
    const digraph = DIGRAPH.find(([d]) => w.startsWith(d, i));
    if (digraph) { out.push(...digraph[1]); i += digraph[0].length; continue; }
    if (i + 1 < w.length && w[i] === w[i + 1] && !'aeiou'.includes(w[i])) {
      out.push(...(LETTER[w[i]] ?? [])); i += 2; continue;
    }
    if (w[i] === 'y' && i === 0) out.push('Y');
    else out.push(...(LETTER[w[i]] ?? []));
    i++;
  }
  if (!out.length) return ['AH0'];
  let stressed = false;
  return out.map(p => {
    const { base } = splitStress(p);
    if (!VOWELS.has(base)) return base;
    if (stressed) return `${base}0`;
    stressed = true;
    return `${base}1`;
  });
}
function morphVariants(word, dict) {
  const tryStem = (stem, fn) => {
    const v = dictVariants(dict, stem);
    return v ? v.map(fn) : null;
  };
  if (word.endsWith("'s") && word.length > 2) { const r = tryStem(word.slice(0, -2), pluralize); if (r) return r; }
  if (word.endsWith("'") && word.length > 1) { const r = dictVariants(dict, word.slice(0, -1)); if (r) return r; }
  if (word.includes('-')) {
    const parts = word.split('-').filter(Boolean);
    if (parts.length >= 2) {
      const phones = [];
      for (const part of parts) {
        const v = dictVariants(dict, part) ?? morphVariants(part, dict);
        phones.push(...(v ? v[0] : lts(part)));
      }
      if (phones.length) return [phones];
    }
  }
  if (word.endsWith('ies') && word.length > 4) { const r = tryStem(`${word.slice(0, -3)}y`, pluralize); if (r) return r; }
  if (word.endsWith('es') && word.length > 3) {
    for (const stem of [word.slice(0, -2), word.slice(0, -1)]) {
      const r = tryStem(stem, pluralize); if (r) return r;
    }
  }
  if (word.endsWith('s') && word.length > 2) { const r = tryStem(word.slice(0, -1), pluralize); if (r) return r; }
  if (word.endsWith('ied') && word.length > 4) { const r = tryStem(`${word.slice(0, -3)}y`, pastTense); if (r) return r; }
  if (word.endsWith('ed') && word.length > 3) {
    const stems = [word.slice(0, -2), word.slice(0, -1)];
    if (word.length > 4 && word[word.length - 3] === word[word.length - 4]) stems.push(word.slice(0, -3));
    for (const stem of stems) { const r = tryStem(stem, pastTense); if (r) return r; }
  }
  if (word.endsWith('ing') && word.length > 4) {
    const stem = word.slice(0, -3), stems = [stem, `${stem}e`];
    if (word.length > 5 && word[word.length - 4] === word[word.length - 5]) stems.push(word.slice(0, -4));
    for (const s of stems) { const r = tryStem(s, p => [...p, 'IH0', 'NG']); if (r) return r; }
  }
  for (const [suffix, phones] of SUFFIX) {
    if (word.endsWith(suffix) && word.length > suffix.length + 2) {
      const stem = word.slice(0, -suffix.length);
      const stems = [stem, `${stem}e`];
      if (stem.endsWith('i')) stems.push(`${stem.slice(0, -1)}y`);
      for (const s of stems) { const r = tryStem(s, p => [...p, ...phones]); if (r) return r; }
    }
  }
  return null;
}
function wordVariants(word, dict) {
  const w = word.replace(/’/g, "'").trim().toLowerCase();
  return dictVariants(dict, w) ?? morphVariants(w, dict) ?? [lts(w)];
}
async function phonemize(text) {
  const dict = await loadDict();
  const tokens = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*|\d+/g) ?? [];
  const words = [];
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const names = NUMBER_WORD[token]
        ? [NUMBER_WORD[token]]
        : [...token].map(d => NUMBER_WORD[d]).filter(Boolean);
      for (const name of names) words.push({ text: name, variants: wordVariants(name, dict) });
    } else {
      words.push({ text: token, variants: wordVariants(token, dict) });
    }
  }
  return words;
}
/** Pick the pronunciation variant per word that best fits the audio. */
function resolveVariants(lp, frames, words) {
  const chosen = words.map(() => 0);
  const idsOf = () => words.flatMap((w, i) => w.variants[chosen[i]].map(phoneId));
  let best = ctcForwardLL(lp, frames, VOCAB, idsOf());
  words.forEach((w, i) => {
    if (w.variants.length < 2 || !frames) return;
    let bestIdx = chosen[i];
    w.variants.forEach((_, v) => {
      if (v === chosen[i]) return;
      const prev = chosen[i];
      chosen[i] = v;
      const ll = ctcForwardLL(lp, frames, VOCAB, idsOf());
      if (ll > best + 1e-4) { best = ll; bestIdx = v; }
      chosen[i] = prev;
    });
    chosen[i] = bestIdx;
  });
  return words.map((w, i) => ({
    text: w.text,
    phones: w.variants[chosen[i]],
    basePhones: w.variants[chosen[i]].map(basePhone),
    stress: w.variants[chosen[i]].map(p => splitStress(p).stress),
  }));
}

// ---- Audio prep + prosody (energy / F0 per 20ms frame) ----
function normalizeWaveform(pcm) {
  const out = new Float32Array(pcm.length);
  if (!pcm.length) return out;
  let sumSq = 0, peak = 0;
  for (const v of pcm) { sumSq += v * v; peak = Math.max(peak, Math.abs(v)); }
  const rms = Math.sqrt(sumSq / pcm.length);
  if (rms < 1e-4) {
    pcm.forEach((v, i) => { out[i] = Math.max(-0.99, Math.min(0.99, v)); });
    return out;
  }
  const gain = Math.min(Math.pow(10, -20 / 20) / rms, Math.pow(10, 24 / 20), 0.99 / Math.max(peak, 1e-7));
  pcm.forEach((v, i) => { out[i] = Math.max(-0.99, Math.min(0.99, v * gain)); });
  return out;
}
function standardize(pcm) {
  const out = new Float32Array(pcm.length);
  if (!pcm.length) return out;
  let mean = 0;
  for (const v of pcm) mean += v;
  mean /= pcm.length;
  let varSum = 0;
  for (const v of pcm) varSum += (v - mean) ** 2;
  const sd = Math.sqrt(varSum / pcm.length + 1e-7);
  pcm.forEach((v, i) => { out[i] = (v - mean) / sd; });
  return out;
}
function prosody(pcm, frames) {
  const hop = Math.max(1, Math.round(SR * FRAME_MS / 1000)), win = hop * 2;
  const energyDb = new Float32Array(frames).fill(-60);
  const f0Hz = new Float32Array(frames), voiced = new Float32Array(frames);
  const minLag = Math.max(1, Math.floor(SR / 450)), maxLag = Math.min(win - 1, Math.floor(SR / 75));
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i++) hann[i] = win === 1 ? 1 : 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (win - 1));
  const padded = new Float32Array(win + pcm.length + win);
  padded.set(pcm, win);
  const frame = new Float32Array(win);
  for (let t = 0; t < frames; t++) {
    const o = t * hop;
    if (o + win > padded.length) break;
    let sumSq = 0, sum = 0;
    for (let i = 0; i < win; i++) { const v = padded[o + i]; sumSq += v * v; sum += v; }
    const rms = Math.sqrt(sumSq / win + 1e-12);
    energyDb[t] = Math.max(-60, 20 * Math.log10(Math.max(rms, 1e-6)));
    if (rms < 0.015) continue;
    const mean = sum / win;
    let energy = 0;
    for (let i = 0; i < win; i++) { frame[i] = (padded[o + i] - mean) * hann[i]; energy += frame[i] * frame[i]; }
    if (energy <= 1e-9 || minLag > maxLag) continue;
    let bestLag = 0, bestCorr = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < win - lag; i++) corr += frame[i] * frame[i + lag];
      corr /= energy;
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag - minLag; }
    }
    if (bestCorr >= 0.45) { f0Hz[t] = SR / (minLag + bestLag); voiced[t] = 1; }
  }
  return { energyDb, f0Hz, voiced };
}
const median = values => {
  if (!values.length) return 0;
  const sorted = Float64Array.from(values).sort(), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 52-dim phone features + pooled embeddings, exactly as Mini-GOPT expects. */
function buildFeatures(lp, embeddings, frames, hidden, words, pros) {
  const ids = words.flatMap(w => w.phones.map(phoneId));
  const spans = align(lp, frames, VOCAB, ids);
  const { gop } = gopAf(lp, frames, VOCAB, ids);
  const n = ids.length;
  const features = new Float32Array(n * FEAT);
  const pooled = new Float32Array(n * hidden);
  const meta = [];
  const wordPhoneIdx = [];
  let k = 0;
  words.forEach(word => {
    const idxs = [];
    word.phones.forEach((phone, pos) => {
      const idx = k++;
      idxs.push(idx);
      const [start, end] = spans[idx];
      const wideStart = end - start <= 1 ? Math.max(0, start - 1) : start;
      const wideEnd = end - start <= 1 ? Math.min(frames, end + 1) : end;
      const id = ids[idx], phoneIdx = Math.max(0, id - PHONE_OFFSET);
      const poolStart = clamp(start, 0, Math.max(0, frames - 1));
      const poolEnd = clamp(end, poolStart + 1, frames);
      for (let t = poolStart; t < poolEnd; t++) {
        for (let d = 0; d < hidden; d++) {
          pooled[idx * hidden + d] += embeddings[t * hidden + d] / (poolEnd - poolStart);
        }
      }
      const posterior = new Float64Array(39);
      let weight = 0;
      for (let t = wideStart; t < wideEnd; t++) {
        const o = t * VOCAB;
        const speech = clamp(1 - Math.exp(lp[o + BLK]) - Math.exp(lp[o + SIL]), 1e-4, 1);
        weight += speech;
        for (let p = 0; p < 39; p++) posterior[p] += Math.exp(lp[o + PHONE_OFFSET + p]) * speech;
      }
      let bestLog = NEG, maxLogProb = NEG, blankFrames = 0;
      for (let t = start; t < end; t++) {
        const o = t * VOCAB;
        if (lp[o + id] > maxLogProb) maxLogProb = lp[o + id];
        if (Math.exp(lp[o + BLK]) > 0.7) blankFrames++;
      }
      const g = idx * FEAT;
      let rivalLog = NEG, rival = 0;
      for (let p = 0; p < 39; p++) {
        const logP = Math.log(clamp(posterior[p] / Math.max(weight, 1e-9), 1e-9, 1));
        features[g + p] = logP;
        if (logP > bestLog) bestLog = logP;
        if (p !== phoneIdx && logP > rivalLog) { rivalLog = logP; rival = p; }
      }
      const lpr = features[g + phoneIdx] - bestLog;
      const lpm = features[g + phoneIdx] - rivalLog;
      const canonicalProb = Math.exp(maxLogProb);
      const blankRatio = end > start ? blankFrames / (end - start) : 1;
      const gopValue = gop[idx];
      const deleted = (gopValue <= 0.15 && canonicalProb < 0.25) || (gopValue < -0.5 && canonicalProb < 0.45);
      const startMs = start * FRAME_MS, endMs = end * FRAME_MS;
      const position = word.phones.length === 1 ? 3 : pos === 0 ? 0 : pos === word.phones.length - 1 ? 2 : 1;
      features[g + 39] = clamp(lpr, -15, 0);
      features[g + 40] = clamp(lpm, -15, 15);
      features[g + 41] = clamp(gopValue, -15, 15);
      features[g + 42] = canonicalProb;
      features[g + 43] = blankRatio;
      features[g + 44] = Math.log1p(Math.max(0, endMs - startMs) / 100);
      features[g + 45 + position] = 1;
      const stress = word.stress[pos] ?? -1;
      features[g + 51] = stress === 1 ? 1 : stress === 2 ? 0.5 : 0;
      const zsScore = deleted
        ? clamp(0.35 * Math.exp(Math.min(gopValue, 0)), 0, 0.45)
        : clamp(2 * (0.4 * Math.exp(0.45 * Math.min(lpr, 0))
          + 0.3 / (1 + Math.exp(-0.9 * (lpm + 0.5)))
          + 0.3 / (1 + Math.exp(-0.65 * (gopValue - 0.5)))), 0, 2);
      meta.push({
        word: word.text, base: word.basePhones[pos], start, end,
        gop: gopValue, deleted, rival: deleted ? '<del>' : PHONES[rival], zsScore,
      });
    });
    wordPhoneIdx.push(idxs);
  });
  // Relative energy / pitch features (49, 50) vs the whole word.
  const { energyDb, f0Hz, voiced } = pros;
  words.forEach((word, wi) => {
    const idxs = wordPhoneIdx[wi];
    if (!idxs.length || !energyDb.length) return;
    const wStart = clamp(meta[idxs[0]].start, 0, energyDb.length - 1);
    const wEnd = clamp(meta[idxs[idxs.length - 1]].end, wStart + 1, energyDb.length);
    let energySum = 0;
    const wordF0 = [];
    for (let t = wStart; t < wEnd; t++) {
      energySum += energyDb[t];
      if (voiced[t] > 0.5) wordF0.push(f0Hz[t]);
    }
    const wordEnergy = energySum / (wEnd - wStart), wordPitch = median(wordF0);
    for (const idx of idxs) {
      const pStart = clamp(meta[idx].start, 0, energyDb.length - 1);
      const pEnd = clamp(meta[idx].end, pStart + 1, energyDb.length);
      let sum = 0;
      const phoneF0 = [];
      for (let t = pStart; t < pEnd; t++) {
        sum += energyDb[t];
        if (voiced[t] > 0.5) phoneF0.push(f0Hz[t]);
      }
      const relEnergy = sum / (pEnd - pStart) - wordEnergy;
      const relPitch = phoneF0.length && wordPitch > 1
        ? 12 * Math.log2(Math.max(median(phoneF0), 1) / wordPitch) : 0;
      features[idx * FEAT + 49] = clamp(relEnergy / 10, -3, 3);
      features[idx * FEAT + 50] = clamp(relPitch / 6, -3, 3);
    }
  });
  return { ids, features, pooled, meta };
}

// ---- Sessions (loaded lazily, only after parent opt-in + download) ----
let sessionsPromise = null;
function loadSessions() {
  if (!sessionsPromise) {
    sessionsPromise = (async () => {
      ort.env.wasm.wasmPaths = `${MODEL_BASE}/ort/`;
      ort.env.wasm.numThreads = 1; // no COOP/COEP on Pages: single-thread SIMD
      const [part0, part1, part2, scorerBuf] = await Promise.all([
        cachedBuffer(`${MODEL_BASE}/encoder_ctc_superb_int8.onnx.part00`),
        cachedBuffer(`${MODEL_BASE}/encoder_ctc_superb_int8.onnx.part01`),
        cachedBuffer(`${MODEL_BASE}/encoder_ctc_superb_int8.onnx.part02`),
        cachedBuffer(`${MODEL_BASE}/mini_gopt_scorer.onnx`),
      ]);
      const encoderBuf = new Uint8Array(part0.byteLength + part1.byteLength + part2.byteLength);
      encoderBuf.set(new Uint8Array(part0), 0);
      encoderBuf.set(new Uint8Array(part1), part0.byteLength);
      encoderBuf.set(new Uint8Array(part2), part0.byteLength + part1.byteLength);
      const encoder = await ort.InferenceSession.create(encoderBuf, { executionProviders: ['wasm'] });
      let scorer = null;
      try {
        scorer = await ort.InferenceSession.create(scorerBuf, { executionProviders: ['wasm'] });
      } catch { scorer = null; } // zero-shot GOP scores still work without it
      return { encoder, scorer };
    })().catch(e => { sessionsPromise = null; throw e; });
  }
  return sessionsPromise;
}

async function assess(pcm, text) {
  const words = await phonemize(text);
  if (!words.some(w => w.variants[0].length)) throw new Error('no phones for target');
  const { encoder, scorer } = await loadSessions();
  const normalized = normalizeWaveform(pcm);
  const input = standardize(normalized);
  const out = await encoder.run({
    input_values: new ort.Tensor('float32', input, [1, input.length]),
  });
  const logits = out.ctc_logits, framesTensor = out.superb_frames;
  const frames = logits.dims[1], hidden = framesTensor.dims[2];
  const lp = logSoftmax(logits.data, frames, VOCAB);
  const resolved = resolveVariants(lp, frames, words);
  const pros = prosody(normalized, frames);
  const { ids, features, pooled, meta } = buildFeatures(
    lp, framesTensor.data, frames, hidden, resolved, pros);
  let phoneScores = Float32Array.from(meta.map(m => m.zsScore));
  let utterance = null;
  if (scorer && ids.length) {
    const scored = await scorer.run({
      phone_features: new ort.Tensor('float32', features, [1, ids.length, FEAT]),
      phone_embeddings: new ort.Tensor('float32', pooled, [1, ids.length, hidden]),
      phone_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    });
    phoneScores = Float32Array.from(scored.phone_scores.data, v => clamp(v, 0, 2));
    meta.forEach((m, i) => {
      if (m.deleted && m.gop < -1) {
        phoneScores[i] = Math.min(phoneScores[i], clamp(0.25 * phoneScores[i] + 0.75 * m.zsScore, 0, 0.85));
      }
    });
    const utt = scored.utt_scores.data;
    utterance = { accuracy: utt[0], fluency: utt[1], prosody: utt[2], total: utt[3] };
  }
  const mean = phoneScores.length
    ? phoneScores.reduce((a, b) => a + b, 0) / phoneScores.length : 0;
  const deletedRatio = meta.length
    ? meta.filter(m => m.deleted).length / meta.length : 1;
  const weakWords = [...new Set(meta.filter((m, i) => phoneScores[i] < 0.6).map(m => m.word))];
  return { meanPhone: mean, deletedRatio, weakWords, utterance, phones: ids.length };
}

self.onmessage = async event => {
  const { id, type, pcm, text } = event.data ?? {};
  try {
    if (type === 'warmup') {
      await loadSessions();
      self.postMessage({ id, ok: true });
    } else if (type === 'assess') {
      const result = await assess(new Float32Array(pcm), text);
      self.postMessage({ id, ok: true, result });
    } else {
      self.postMessage({ id, ok: false, error: 'unknown message' });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
