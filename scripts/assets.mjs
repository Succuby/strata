// Collects everything the app needs at run time into public/, so the finished
// program never has to download anything. Only this build step uses the network.
import { cp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const V = 'public/vendor', M = 'public/models', N = 'node_modules';
await rm(V, { recursive: true, force: true });
await mkdir(M, { recursive: true });

const copies = [
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf/pdf.worker.min.mjs'],
  ['pdfjs-dist/cmaps', 'pdf/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdf/standard_fonts'],
  ['pdfjs-dist/wasm', 'pdf/wasm'],
  ['pdfjs-dist/iccs', 'pdf/iccs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.mjs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.wasm'],
  ['tesseract.js/dist/worker.min.js', 'ocr/worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'ocr/core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'ocr/core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'ocr/lang/eng.traineddata.gz'],
];
for (const f of ['DejaVuSerifCondensed.ttf', 'DejaVuSerifCondensed-Bold.ttf']) copies.push([`dejavu-fonts-ttf/ttf/${f}`, `fonts/${f}`]);
for (const [from, to] of copies) await cp(`${N}/${from}`, `${V}/${to}`, { recursive: true });

const base = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/';
const lock = JSON.parse(await readFile('scripts/models.lock.json', 'utf8').catch(() => '{}'));
for (const [from, to] of [['onnx/model_quantized.onnx', 'minilm.onnx'], ['vocab.txt', 'vocab.txt']]) {
  let buf = await readFile(`${M}/${to}`).catch(() => null);
  if (!buf) {
    const r = await fetch(base + from);
    if (!r.ok) throw new Error(`${from}: ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer());
  }
  const sha = createHash('sha256').update(buf).digest('hex');
  if (lock[to] && lock[to] !== sha) throw new Error(`${to} does not match its recorded checksum`);
  lock[to] = sha;
  await writeFile(`${M}/${to}`, buf);
}
await writeFile('scripts/models.lock.json', JSON.stringify(lock, null, 2) + '\n');
console.log('Assets ready');
