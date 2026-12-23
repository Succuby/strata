// Opens PDFs with pdf.js, reads scans with Tesseract, and draws highlighted pages.
import * as pdfjs from 'pdfjs-dist';
import { extractPdf } from '../engine/pdf.js';
import { store } from './platform.js';

const BASE = new URL('/', location.href).href;
pdfjs.GlobalWorkerOptions.workerSrc = BASE + 'vendor/pdf/pdf.worker.min.mjs';
const V = BASE + 'vendor/pdf/';
const openPdf = (data) => pdfjs.getDocument({ data, verbosity: 0, cMapUrl: V + 'cmaps/', standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', iccUrl: V + 'iccs/' }).promise;

let ocrWorker = null;
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  const { createWorker } = await import('tesseract.js');
  const O = BASE + 'vendor/ocr/';
  ocrWorker = await createWorker('eng', 1, { workerPath: O + 'worker.min.js', workerBlobURL: false, corePath: O + 'core', langPath: O + 'lang', gzip: true, cacheMethod: 'none' });
  await ocrWorker.setParameters({ tessedit_pageseg_mode: '3' }); // find columns instead of reading straight across them
  return ocrWorker;
}
async function stopOcr() { if (ocrWorker) { await ocrWorker.terminate(); ocrWorker = null; } }

async function ocrPage(page) {
  const vp1 = page.getViewport({ scale: 1 }), scale = Math.min(3, 2200 / Math.max(vp1.width, vp1.height)), vp = page.getViewport({ scale });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await page.render({ canvas: c, viewport: vp }).promise;
  const w = await getOcr();
  const { data } = await w.recognize(c, {}, { blocks: true });
  const out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs) {
    const hs = p.lines.map((l) => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b), size = Math.round((hs[hs.length >> 1] / scale) * 0.8);
    for (const l of p.lines) if (l.confidence > 35 && l.text.trim()) out.push({ text: l.text.trim(), x: l.bbox.x0 / scale, y: l.bbox.y0 / scale, w: (l.bbox.x1 - l.bbox.x0) / scale, h: (l.bbox.y1 - l.bbox.y0) / scale, base: l.bbox.y1 / scale, size, font: 'scan' });
  }
  // Letter heights wobble in scans: snap near-equal sizes together so paragraphs stay whole.
  const body = out.map((l) => l.size).sort((a, b) => a - b)[out.length >> 1];
  for (const l of out) if (Math.abs(l.size - body) <= Math.max(1.5, body * 0.2)) l.size = body;
  return out;
}

export async function readPdf(bytes, name, onProgress) {
  const pdf = await openPdf(bytes.slice());
  try { return await extractPdf(pdf, { name, onProgress, ocr: ocrPage }); } finally { await stopOcr(); pdf.loadingTask.destroy(); }
}

const cache = new Map();
async function getDoc(id) {
  if (!cache.has(id)) {
    if (cache.size > 3) { const [k, p] = cache.entries().next().value; cache.delete(k); p.then((d) => d.loadingTask.destroy()).catch(() => {}); }
    const p = store.getPdf(id).then(openPdf); p.catch(() => cache.delete(id)); cache.set(id, p);
  }
  return cache.get(id);
}
export const forget = () => { for (const p of cache.values()) p.then((d) => d.loadingTask.destroy()).catch(() => {}); cache.clear(); };

let job = 0;
/** Draws one page into host at the given width, with the passage marked. */
export async function drawPage(host, id, n, width, rects) {
  const mine = ++job;
  const pdf = await getDoc(id), page = await pdf.getPage(n);
  if (mine !== job) return;
  const v1 = page.getViewport({ scale: 1 }), s = width / v1.width, dpr = Math.min(2, devicePixelRatio || 1), vp = page.getViewport({ scale: s * dpr });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = width + 'px'; c.style.height = v1.height * s + 'px';
  await page.render({ canvas: c, viewport: vp }).promise;
  if (mine !== job) return;
  host.replaceChildren(c);
  let first = null;
  for (const [p, x, y, w, ht] of rects || []) if (p === n) {
    const m = document.createElement('div'); m.className = 'mark';
    Object.assign(m.style, { left: x * s - 1 + 'px', top: y * s + 'px', width: w * s + 2 + 'px', height: ht * s + 'px' });
    host.append(m); first ||= m;
  }
  first?.scrollIntoView({ block: 'center' });
}
