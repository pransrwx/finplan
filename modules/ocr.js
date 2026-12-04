// Offline OCR with the vendored, pinned Tesseract.js. Lazy-loaded on first scan; worker terminated after use.
// No CDN: worker, core and language data all come from ./vendor/tesseract/ on this site.

const BASE = new URL('../vendor/tesseract/', import.meta.url);

export const OCR_DOWNLOAD_NOTE = 'Reading receipts needs a one-time download of about 6 MB of text recognition files from FinPlan\u2019s own site. After that, scanning works offline. Nothing about your receipt leaves this iPhone.';

let libPromise = null;
function loadLib() {
  if (!libPromise) libPromise = import('../vendor/tesseract/tesseract.esm.min.js').then((m) => m.default || m);
  return libPromise;
}

// image: Blob | HTMLCanvasElement. onProgress(fraction 0..1, label)
export async function runOCR(image, onProgress = () => {}) {
  const T = await loadLib();
  onProgress(0.05, 'Loading text recognition');
  const worker = await T.createWorker('eng', 1, {
    workerPath: new URL('worker.min.js', BASE).href,
    corePath: BASE.href,
    langPath: BASE.href.replace(/\/$/, ''),
    workerBlobURL: false,
    cacheMethod: 'none',
    gzip: true,
    logger: (m) => {
      if (!m || typeof m.progress !== 'number') return;
      const stage = String(m.status || '');
      const base = stage.includes('recogniz') ? 0.4 : 0.1;
      const span = stage.includes('recogniz') ? 0.6 : 0.3;
      onProgress(Math.min(1, base + span * m.progress), stage.includes('recogniz') ? 'Reading receipt' : 'Preparing');
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: String(data.text || '').slice(0, 4000), confidence: Math.max(0, Math.min(100, Math.round(Number(data.confidence) || 0))) };
  } finally {
    try {
      await worker.terminate();
    } catch {
      /* ignore */
    }
  }
}
