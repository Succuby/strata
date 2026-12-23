// One entry point used by both the app's background worker and the tests.
import { analyse } from './notes.js';
import { connect } from './connect.js';
import { fromB64, toB64 } from './embed.js';

/**
 * Rebuild the whole map from its documents.
 * cache: { vecs: {id: base64} } survives between runs so only new text is measured.
 */
export async function buildMap(docs, { embedder = null, cache = {}, overrides = {}, onProgress = () => {} } = {}) {
  docs = docs.map((d) => ({ ...d, a: analyse(d) }));
  for (const d of docs) for (const n of d.a.notes) if (overrides[n.id]?.type) n.type = overrides[n.id].type;
  let vec = null, cvec = null;
  if (embedder) {
    const vecs = cache.vecs || (cache.vecs = {});
    const get = async (items, phase) => {
      const miss = items.filter(([k]) => !vecs[k]);
      const v = miss.length ? await embedder.embed(miss.map((m) => m[1]), (a, b) => onProgress(phase, a, b)) : [];
      miss.forEach(([k], i) => (vecs[k] = toB64(v[i])));
      return items.map(([k]) => fromB64(vecs[k]));
    };
    const notes = docs.flatMap((d) => d.a.notes);
    const vs = await get(notes.map((n) => [n.id, n.text]), 'Measuring meaning');
    vec = new Map(notes.map((n, i) => [n.id, vs[i]]));
    cvec = (labels) => get(labels.map((l) => ['c:' + l, l]), 'Comparing concepts');
  }
  return connect(docs, vec, cvec, onProgress);
}
