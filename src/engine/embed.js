// The small offline "meaning" model (MiniLM, 384 dimensions). It turns a sentence
// into numbers so that similar meanings land close together. It writes no text.

export class Tokenizer {
  constructor(vocabText) {
    this.vocab = new Map(vocabText.split(/\r?\n/).map((t, i) => [t, i]));
    this.unk = this.vocab.get('[UNK]'); this.cls = this.vocab.get('[CLS]'); this.sep = this.vocab.get('[SEP]');
  }
  encode(text, max = 128) {
    const ids = [this.cls];
    const s = text.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
    for (const w of s.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || []) {
      if (w.length > 60) { ids.push(this.unk); continue; }
      let i = 0; const parts = [];
      while (i < w.length) {
        let j = w.length, id;
        for (; j > i; j--) if ((id = this.vocab.get((i ? '##' : '') + w.slice(i, j))) !== undefined) break;
        if (id === undefined) { parts.length = 0; parts.push(this.unk); break; }
        parts.push(id); i = j;
      }
      ids.push(...parts);
      if (ids.length >= max - 1) break;
    }
    ids.length = Math.min(ids.length, max - 1);
    ids.push(this.sep);
    return ids;
  }
}

export class Embedder {
  constructor(ort, session, tokenizer) { Object.assign(this, { ort, session, tok: tokenizer }); }
  static async create(ort, model, vocabText) {
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return new Embedder(ort, session, new Tokenizer(vocabText));
  }
  /** Returns one Int8Array(384) per text: unit vectors scaled by 127. */
  async embed(texts, onProgress = () => {}) {
    const order = texts.map((t, i) => [i, this.tok.encode(t)]).sort((a, b) => a[1].length - b[1].length);
    const out = new Array(texts.length), B = 16;
    for (let s = 0; s < order.length; s += B) {
      const batch = order.slice(s, s + B), L = Math.max(...batch.map((b) => b[1].length)), n = batch.length;
      const ids = new BigInt64Array(n * L), mask = new BigInt64Array(n * L), types = new BigInt64Array(n * L);
      batch.forEach(([, t], r) => t.forEach((v, c) => { ids[r * L + c] = BigInt(v); mask[r * L + c] = 1n; }));
      const T = (d) => new this.ort.Tensor('int64', d, [n, L]);
      const res = await this.session.run({ input_ids: T(ids), attention_mask: T(mask), token_type_ids: T(types) });
      const h = res.last_hidden_state.data, D = 384;
      batch.forEach(([i, t], r) => {
        const v = new Float32Array(D);
        for (let c = 0; c < t.length; c++) for (let d = 0; d < D; d++) v[d] += h[(r * L + c) * D + d];
        let norm = 0; for (const x of v) norm += x * x; norm = Math.sqrt(norm) || 1;
        out[i] = Int8Array.from(v, (x) => Math.round((x / norm) * 127));
      });
      onProgress(Math.min(s + B, order.length), order.length);
    }
    return out;
  }
}

export function cos(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / 16129; }
export const toB64 = (v) => btoa(String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset, v.length)));
export const fromB64 = (s) => Int8Array.from(atob(s), (c) => (c.charCodeAt(0) << 24) >> 24);
