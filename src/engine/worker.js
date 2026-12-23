// Runs the engine off the main thread so the map stays smooth.
import * as ort from 'onnxruntime-web/wasm';
import { buildMap } from './index.js';
import { layout } from './layout.js';
import { Embedder } from './embed.js';

let embedder = null;
async function getEmbedder(base) {
  if (embedder) return embedder;
  ort.env.wasm.wasmPaths = { mjs: base + 'vendor/ort/ort-wasm-simd-threaded.mjs', wasm: base + 'vendor/ort/ort-wasm-simd-threaded.wasm' };
  ort.env.wasm.numThreads = 1; // more threads need nested workers, which WebView2 does not load from inside an app
  const [m, v] = await Promise.all([fetch(base + 'models/minilm.onnx').then((r) => r.arrayBuffer()), fetch(base + 'models/vocab.txt').then((r) => r.text())]);
  return (embedder = await Embedder.create(ort, new Uint8Array(m), v));
}

self.onmessage = async ({ data }) => {
  const { id, docs, vecs, overrides, positions, meaning, base } = data;
  try {
    let e = null, warn = null;
    if (meaning && docs.length) {
      self.postMessage({ id, progress: 'Loading the meaning model' });
      e = await Promise.race([getEmbedder(base), new Promise((_, no) => setTimeout(() => no(new Error('It took too long to load.')), 60000))]).catch((x) => { warn = String(x?.message || x); return null; });
    }
    const cache = { vecs };
    let last = 0;
    const map = await buildMap(docs, { embedder: e, cache, overrides, onProgress: (p, a, b) => { const t = Date.now(); if (!b || a === b || t - last > 120) { last = t; self.postMessage({ id, progress: p, a, b }); } } });
    self.postMessage({ id, progress: 'Arranging the map' });
    map.positions = layout(map, positions);
    const live = new Set([...map.notes.map((n) => n.id), ...map.concepts.map((c) => 'c:' + c.label)]);
    self.postMessage({ id, map, vecs: Object.fromEntries(Object.entries(cache.vecs).filter(([k]) => live.has(k))), warn });
  } catch (x) {
    self.postMessage({ id, error: String(x?.stack || x) });
  }
};
