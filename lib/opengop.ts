// OpenGOP optional enhancement: parent opt-in only, default OFF.
// Nothing is downloaded until a parent turns it on in the parent corner
// (~76MB: encoder + scorer + onnxruntime-web WASM + CMUdict, cached in
// the Cache API afterwards). Assessment runs in a Web Worker on-device;
// any failure falls back to speech recognition + parent rating.
import type { RepeatVerdict } from './recognition';

const ENABLED_KEY = 'opengop-enabled';
export const OPENGOP_CACHE = 'opengop-models-v1';
/** Files downloaded on opt-in, with approximate sizes for progress UI. */
export const OPENGOP_FILES: { url: string; label: string; mb: number }[] = [
  // Encoder is 50.5MB, over the Cloudflare Pages 25MB per-file limit,
  // so it ships as three parts and the worker reassembles it from cache.
  { url: '/models/encoder_ctc_superb_int8.onnx.part00', label: '发音模型 1/3', mb: 20 },
  { url: '/models/encoder_ctc_superb_int8.onnx.part01', label: '发音模型 2/3', mb: 20 },
  { url: '/models/encoder_ctc_superb_int8.onnx.part02', label: '发音模型 3/3', mb: 10.5 },
  { url: '/models/mini_gopt_scorer.onnx', label: '评分模型', mb: 9.9 },
  { url: '/models/ort/ort-wasm-simd-threaded.wasm', label: '运行引擎', mb: 12.3 },
  { url: '/models/ort/ort-wasm-simd-threaded.mjs', label: '运行引擎', mb: 0.1 },
  { url: '/models/ort/ort.wasm.bundle.min.mjs', label: '运行引擎', mb: 0.1 },
  { url: '/models/cmudict.json.gz', label: '发音词典', mb: 0.9 },
  { url: '/opengop-worker.js', label: '评估程序', mb: 0.1 },
];
export const OPENGOP_TOTAL_MB = Math.round(
  OPENGOP_FILES.reduce((n, f) => n + f.mb, 0));

export const opengopEnabled = (): boolean => {
  try { return localStorage.getItem(ENABLED_KEY) === '1'; } catch { return false; }
};
export const setOpengopEnabled = (on: boolean) => {
  try {
    if (on) localStorage.setItem(ENABLED_KEY, '1');
    else localStorage.removeItem(ENABLED_KEY);
  } catch { /* private mode: stays off */ }
};

/** True only when every model file is already in the Cache API. */
export async function opengopDownloaded(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(OPENGOP_CACHE);
    for (const f of OPENGOP_FILES) {
      if (!(await cache.match(f.url))) return false;
    }
    return true;
  } catch { return false; }
}

/** Download all model files into the Cache API with progress (0..1).
 *  Already-cached files are skipped, so re-enabling is instant. */
export async function downloadOpengop(
  onProgress: (ratio: number, label: string) => void,
): Promise<void> {
  if (typeof caches === 'undefined') throw new Error('这个浏览器不支持本地缓存');
  const cache = await caches.open(OPENGOP_CACHE);
  let doneMb = 0;
  for (const file of OPENGOP_FILES) {
    if (await cache.match(file.url)) {
      doneMb += file.mb;
      onProgress(doneMb / OPENGOP_TOTAL_MB, file.label);
      continue;
    }
    const res = await fetch(file.url);
    if (!res.ok || !res.body) throw new Error(`下载失败（${res.status}）：${file.label}`);
    const total = Number(res.headers.get('content-length')) || file.mb * 1024 * 1024;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onProgress((doneMb + file.mb * Math.min(1, received / total)) / OPENGOP_TOTAL_MB,
          file.label);
      }
    }
    const blob = new Blob(chunks as BlobPart[], {
      type: file.url.endsWith('.js') || file.url.endsWith('.mjs')
        ? 'text/javascript' : 'application/octet-stream',
    });
    await cache.put(file.url, new Response(blob));
    doneMb += file.mb;
    onProgress(doneMb / OPENGOP_TOTAL_MB, file.label);
  }
}

export async function deleteOpengopCache(): Promise<void> {
  try { await caches.delete(OPENGOP_CACHE); } catch { /* noop */ }
}

// ---- Worker plumbing ----
interface WorkerReply {
  id: number; ok: boolean; error?: string;
  result?: { meanPhone: number; deletedRatio: number; weakWords: string[]; phones: number };
}
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, {
  resolve: (r: WorkerReply) => void; timer: ReturnType<typeof setTimeout>;
}>();
function getWorker(): Worker {
  if (!worker) {
    worker = new Worker('/opengop-worker.js', { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const entry = pending.get(e.data.id);
      if (!entry) return;
      pending.delete(e.data.id);
      clearTimeout(entry.timer);
      entry.resolve(e.data);
    };
    worker.onerror = () => {
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer);
        entry.resolve({ id, ok: false, error: 'worker error' });
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}
function callWorker(message: Record<string, unknown>, timeoutMs: number,
  transfer: Transferable[] = []): Promise<WorkerReply> {
  const id = nextId++;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ id, ok: false, error: 'timeout' });
    }, timeoutMs);
    pending.set(id, { resolve, timer });
    try {
      getWorker().postMessage({ ...message, id }, transfer);
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      resolve({ id, ok: false, error: 'worker unavailable' });
    }
  });
}

/** Decode a recorded blob to mono 16kHz PCM for the model. */
export async function decodeTo16k(blob: Blob): Promise<Float32Array> {
  const AudioCtx = window.AudioContext
    ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, frames, 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

export interface OpengopResult {
  verdict: RepeatVerdict;
  weakWords: string[];
}
/** Assess a recording against the target text. Returns null on any
 *  failure (not downloaded, timeout, decode error) so callers fall back
 *  to recognition / parent rating and never block the lesson.
 *  Thresholds are lenient and encouraging for a 4-year-old; no numeric
 *  score is ever shown. Phone scores are 0..2 (studio "good" = 1.6+). */
export async function assessWithOpengop(
  blob: Blob, target: string,
): Promise<OpengopResult | null> {
  try {
    if (!opengopEnabled() || !(await opengopDownloaded())) return null;
    const pcm = await decodeTo16k(blob);
    if (pcm.length < 1600) return null; // under 0.1s: nothing to assess
    // Trim leading/trailing silence so alignment sees mostly speech.
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    if (peak < 0.01) return null;
    const threshold = peak * 0.08;
    let start = 0, end = pcm.length;
    while (start < end && Math.abs(pcm[start]) < threshold) start++;
    while (end > start && Math.abs(pcm[end - 1]) < threshold) end--;
    const pad = 1600; // keep 0.1s of context each side
    const trimmed = pcm.slice(Math.max(0, start - pad), Math.min(pcm.length, end + pad));
    const reply = await callWorker(
      { type: 'assess', pcm: trimmed.buffer, text: target }, 20000, [trimmed.buffer]);
    if (!reply.ok || !reply.result) return null;
    const { meanPhone, deletedRatio, weakWords } = reply.result;
    const verdict: RepeatVerdict =
      meanPhone >= 1.0 && deletedRatio < 0.5 ? 'correct'
      : meanPhone >= 0.55 ? 'close'
      : 'miss';
    return { verdict, weakWords };
  } catch {
    return null;
  }
}
