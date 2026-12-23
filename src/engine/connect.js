// Finds the patterns across everything on the map: shared concepts, themes, similar
// ideas, possible tensions, hidden bridges and gaps. Every link carries its reason.
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import { stems, stem, words, GENERIC, singular } from './text.js';
import { cos } from './embed.js';

const UP = /\b(optimal|essential|effective|increas\w*|improv\w*|enhanc\w*|promot\w*|strengthen\w*|boost\w*|facilitat\w*|benefi\w*|protect\w*|better|higher|greater|upregulat\w*|accelerat\w*|positive(ly)?|gains?)\b/gi;
const DOWN = /\b(decreas\w*|reduc\w*|impair\w*|weaken\w*|inhibit\w*|suppress\w*|disrupt\w*|worse\w*|lower\w*|declin\w*|deficits?|damag\w*|harm\w*|downregulat\w*|negative(ly)?|degrad\w*|loss|fewer)\b/gi;
const NEG = /\b(no \w+ (effects?|differences?|changes?|improvements?|associations?)|no (significant|effect|evidence|difference|association|relationship|correlation|influence|benefit|improvement)|not (significant\w*|associated|affect\w*|improv\w*|increas\w*|differ\w*|observ\w*|found|support\w*|show\w*|replicat\w*)|did not|does not|do not|failed to|neither|without affecting|unaffected|unlikely)\b/i;

const pair = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

/**
 * @param docs  [{ id, title, sentences, refs, a: analyse(doc) }]
 * @param vec   Map noteId -> Int8Array, or null with the meaning model off
 * @param cvec  async (labels) -> Int8Array[] for concept names, or null
 */
export async function connect(docs, vec, cvec, onProgress = () => {}) {
  const notes = docs.flatMap((d) => d.a.notes);
  const concepts = pickConcepts(docs);
  onProgress('Comparing concepts');
  const idx = indexConcepts(docs, concepts);
  if (cvec && concepts.length) { const v = await cvec(concepts.map((c) => c.label)); concepts.forEach((c, i) => (c.vec = v[i])); }
  const related = relate(concepts, idx);
  onProgress('Finding themes');
  const themes = findThemes(concepts, related);
  const byNote = noteConcepts(notes, docs, concepts, idx);
  onProgress('Comparing ideas');
  const similar = similarNotes(notes, vec, byNote, concepts, docs);
  onProgress('Looking for hidden bridges');
  const bridges = hiddenBridges(docs, concepts, idx);
  const gaps = findGaps(themes, concepts, related, docs);
  const cites = sharedCitations(docs);

  for (const n of notes) {
    const w = new Map();
    for (const c of byNote.get(n.id)) if (concepts[c].theme != null) w.set(concepts[c].theme, (w.get(concepts[c].theme) || 0) + concepts[c].weight);
    n.theme = [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  return {
    notes: notes.map((n) => ({ ...n, concepts: byNote.get(n.id).map((c) => concepts[c].id) })),
    concepts: concepts.map(({ vec: _, ...c }) => ({ ...c, docs: [...c.docs] })),
    themes, related, similar, bridges, gaps, cites,
    within: docs.flatMap((d) => d.a.links),
    order: learningOrder(concepts, docs, idx),
  };
}

// ---- Concepts --------------------------------------------------------------------
function pickConcepts(docs) {
  const all = new Map(), big = docs.reduce((a, d) => a + d.sentences.length, 0) > 120;
  for (const d of docs) for (const [t, { c, score }] of d.a.terms.terms) {
    const e = all.get(t) || all.set(t, { label: t, count: 0, score: 0, docs: new Set() }).get(t);
    const need = d.sentences.length < 60 ? 1 : 2;
    e.count += c; e.docs.add(d.id);
    if (c >= need) e.score += score;
  }
  // The same words with a hyphen, plural or different ending count as one concept.
  const merged = new Map();
  for (const e of [...all.values()].sort((a, b) => b.count - a.count)) {
    const k = e.label.split(/[ -]/).map(stem).join(' ');
    const m = merged.get(k);
    if (!m) merged.set(k, { ...e, forms: [e.label] });
    else { m.count += e.count; m.score += e.score * 0.6; e.docs.forEach((x) => m.docs.add(x)); m.forms.push(e.label); }
  }
  const list = [...merged.values()].filter((e) => {
    if ((e.count < 2 && docs.length > 1) || (big && e.count < 3 && e.docs.size < 2)) return false;
    const w = e.label.split(' ');
    return !(w.length === 1 && (w[0].length < 4 || GENERIC.has(singular(w[0])))) && !w.every((x) => GENERIC.has(x));
  });
  for (const e of list) e.rankv = e.score * (1 + 0.45 * Math.min(5, e.docs.size - 1));
  list.sort((a, b) => b.rankv - a.rankv);
  // Keep every document represented, not just the longest.
  const cap = Math.min(260, 24 + docs.length * 16), keep = new Set(list.filter((e) => e.docs.size > 1).slice(0, cap * 0.6));
  for (const d of docs) { let k = 0; for (const e of list) { if (k >= 12) break; if (e.docs.has(d.id)) { keep.add(e); k++; } } }
  for (const e of list) { if (keep.size >= cap) break; keep.add(e); }
  // "wave sleep" is only ever a piece of "slow wave sleep": drop such fragments.
  const kept = [...keep];
  const piece = (s, l) => s !== l && (l.label.endsWith(' ' + s.label) || l.label.startsWith(s.label + ' ')) && s.count <= l.count * 1.3;
  const out = kept.filter((s) => !kept.some((l) => piece(s, l))).sort((a, b) => b.rankv - a.rankv);
  const max = out[0]?.rankv || 1;
  const text = docs.map((d) => d.sentences.map((s) => s.text).join(' ')).join(' ');
  const shown = (l) => { // BDNF should read as BDNF
    if (l.length > 7 || l.includes(' ')) return l;
    const up = text.split(new RegExp(`\\b${l.toUpperCase()}\\b`)).length, low = text.split(new RegExp(`\\b${l}\\b`)).length;
    return up > low ? l.toUpperCase() : l;
  };
  return out.map((e) => ({ id: 'c:' + e.label, label: shown(e.label), forms: e.forms, count: e.count, docs: e.docs, weight: +(0.15 + 0.85 * (e.rankv / max)).toFixed(3) }));
}

/**
 * Where does each concept appear? This scans the sentences themselves, word by word,
 * so "never discussed together" is a statement about the text and not about the tagger.
 */
function indexConcepts(docs, concepts) {
  const norm = (t) => (t.toLowerCase().normalize('NFKC').match(/[a-zà-ÿα-ω0-9]+/g) || []).map(singular);
  const byFirst = new Map();
  const teach = (words, i, only) => { if (words.length) (byFirst.get(words[0]) || byFirst.set(words[0], []).get(words[0])).push({ w: words, i, only }); };
  concepts.forEach((c, i) => c.forms.forEach((f) => teach(norm(f), i)));
  const label = new Map(concepts.flatMap((c, i) => c.forms.map((f) => [f, i])));
  for (const d of docs) for (const [ab, long] of Object.entries(d.a.terms.alias)) if (label.has(long)) teach(norm(ab), label.get(long), d.id); // short forms count in the document that defines them
  const sents = [], at = concepts.map(() => []), paras = concepts.map(() => new Set());
  for (const d of docs) d.sentences.forEach((s, i) => {
    const set = new Set(), t = norm(s.text);
    for (let k = 0; k < t.length; k++) for (const f of byFirst.get(t[k]) || []) if ((!f.only || f.only === d.id) && f.w.every((w, j) => t[k + j] === w)) set.add(f.i);
    const list = [...set], ref = sents.length, para = d.id + ':' + s.para;
    sents.push({ doc: d.id, src: s.src || d.id, i, list, para });
    for (const c of list) { at[c].push(ref); paras[c].add(para); }
  });
  return { sents, at, paras, nParas: new Set(sents.map((s) => s.para)).size || 1 };
}

/** Concept pairs that keep turning up together more than chance would allow. */
function relate(concepts, idx) {
  const N = Math.max(40, idx.sents.length), co = new Map();
  idx.sents.forEach((s, r) => { for (let i = 0; i < s.list.length; i++) for (let j = i + 1; j < s.list.length; j++) { const a = Math.min(s.list[i], s.list[j]), b = Math.max(s.list[i], s.list[j]), k = a * 1000 + b; (co.get(k) || co.set(k, []).get(k)).push(r); } });
  idx.co = co;
  const out = [];
  for (const [k, refs] of co) {
    const a = Math.floor(k / 1000), b = k % 1000, A = concepts[a], B = concepts[b];
    if (nested(A.label, B.label)) continue;
    const p = refs.length / N, npmi = Math.log(p / ((idx.at[a].length / N) * (idx.at[b].length / N))) / -Math.log(p + 1e-9);
    if (npmi < 0.12 || (refs.length < 2 && N > 80)) continue;
    const ds = new Set(refs.map((r) => idx.sents[r].doc));
    out.push({ a: A.id, b: B.id, w: +(npmi * Math.log2(1 + refs.length)).toFixed(3), n: refs.length, docs: [...ds], ev: evid(idx, refs) });
  }
  // Same meaning in different words, noticed by the meaning model.
  for (let i = 0; i < concepts.length; i++) for (let j = i + 1; j < concepts.length; j++) {
    const A = concepts[i], B = concepts[j];
    if (!A.vec || co.has(i * 1000 + j) || nested(A.label, B.label)) continue;
    const c = cos(A.vec, B.vec);
    if (c > 0.66) out.push({ a: A.id, b: B.id, w: +(c * 0.8).toFixed(3), n: 0, docs: [], alike: +c.toFixed(2), ev: [] });
  }
  const per = new Map();
  return out.sort((x, y) => y.w - x.w).filter((e) => {
    const p = per.get(e.a) || 0, q = per.get(e.b) || 0;
    if (p >= 6 && q >= 6) return false;
    per.set(e.a, p + 1); per.set(e.b, q + 1); return true;
  });
}

const nested = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); const x = a.split(/[ -]/).map(stem), y = b.split(/[ -]/).map(stem); const [s, l] = x.length < y.length ? [x, y] : [y, x]; return s.every((w) => l.includes(w)); };
const evid = (idx, refs) => refs.slice(0, 3).map((r) => [idx.sents[r].doc, idx.sents[r].i]);

// ---- Themes -----------------------------------------------------------------------
function findThemes(concepts, related) {
  const g = new Graph({ type: 'undirected' });
  concepts.forEach((c) => g.addNode(c.id));
  for (const e of related) g.mergeEdge(e.a, e.b, { weight: e.w });
  // Nested names ("sleep" / "sleep deprivation") belong together even if never counted as a pair.
  for (let i = 0; i < concepts.length; i++) for (let j = i + 1; j < concepts.length; j++) if (nested(concepts[i].label, concepts[j].label) && !g.hasEdge(concepts[i].id, concepts[j].id)) g.addEdge(concepts[i].id, concepts[j].id, { weight: 0.9 });
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const part = g.size ? louvain(g, { getEdgeWeight: 'weight', resolution: 1, rng }) : {};
  const groups = new Map();
  for (const c of concepts) { const k = part[c.id] ?? c.id; (groups.get(k) || groups.set(k, []).get(k)).push(c); }
  const themes = [];
  for (const cs of [...groups.values()].sort((a, b) => sum(b) - sum(a))) {
    if (cs.length < 3 && themes.length) continue;
    const named = [];
    for (const c of cs) if (named.length < 2 && !named.some((n) => nested(n.label, c.label))) named.push(c);
    const id = 't:' + themes.length;
    cs.forEach((c) => (c.theme = id));
    themes.push({ id, label: named.map((c) => c.label).join(' + '), concepts: cs.map((c) => c.id), docs: [...new Set(cs.flatMap((c) => [...c.docs]))], weight: +sum(cs).toFixed(2) });
    if (themes.length >= 14) break;
  }
  const home = new Map(concepts.map((c) => [c.id, c]));
  for (const c of concepts) if (c.theme == null) {
    const w = new Map();
    for (const e of related) { const o = e.a === c.id ? e.b : e.b === c.id ? e.a : null; const t = o && home.get(o).theme; if (t) w.set(t, (w.get(t) || 0) + e.w); }
    c.theme = [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (c.theme) themes[+c.theme.slice(2)].concepts.push(c.id);
  }
  return themes;
}
const sum = (cs) => cs.reduce((a, c) => a + c.weight, 0);

function noteConcepts(notes, docs, concepts, idx) {
  const base = new Map(); let o = 0;
  for (const d of docs) { base.set(d.id, o); o += d.sentences.length; }
  return new Map(notes.map((n) => {
    const l = (idx.sents[base.get(n.doc) + n.s]?.list || []).slice().sort((a, b) => concepts[b].weight - concepts[a].weight);
    return [n.id, l.filter((c, i) => !l.some((x, j) => j !== i && concepts[x].label !== concepts[c].label && concepts[x].label.includes(concepts[c].label))).slice(0, 6)];
  }));
}

// ---- Ideas that echo or contradict each other across documents ----------------------
function similarNotes(notes, vec, byNote, concepts, docs) {
  const D = new Map(docs.map((d) => [d.id, d]));
  const src = (n) => D.get(n.doc).sentences[n.s].src || n.doc;
  const toks = notes.map((n) => new Set(stems(n.text)));
  const df = new Map(); for (const t of toks) for (const w of t) df.set(w, (df.get(w) || 0) + 1);
  const N = notes.length, idf = (w) => Math.log(1 + N / df.get(w));
  const norm = toks.map((t) => Math.sqrt([...t].reduce((a, w) => a + idf(w) ** 2, 0)) || 1);
  const inv = new Map(); toks.forEach((t, i) => { for (const w of t) (inv.get(w) || inv.set(w, []).get(w)).push(i); });
  const vs = vec ? notes.map((n) => vec.get(n.id)) : null;
  const subjects = new Set(concepts.flatMap((c) => c.label.toLowerCase().split(/[ -]/).map(stem))); // words that name things, not verbs
  const cand = [];
  for (let i = 0; i < N; i++) {
    const lex = new Map();
    for (const w of toks[i]) { const x = idf(w) ** 2; for (const j of inv.get(w)) if (j > i) lex.set(j, (lex.get(j) || 0) + x); }
    const row = [];
    for (let j = i + 1; j < N; j++) {
      const cross = src(notes[i]) !== src(notes[j]);
      const l = (lex.get(j) || 0) / (norm[i] * norm[j]);
      const m = vs && vs[i] && vs[j] ? cos(vs[i], vs[j]) : null;
      const v = m == null ? l * 1.6 : m * 0.8 + l * 0.35;
      const own = cross && (D.get(notes[i].doc).kind === 'notes' || D.get(notes[j].doc).kind === 'notes'); // people expect their own notes to link up
      const vague = (notes[i].type === 'question') !== (notes[j].type === 'question') ? 0.07 : 0; // a question needs a closer match
      if (v - vague < (own ? (m == null ? 0.18 : 0.36) : cross ? 0.46 : 0.62) || (m == null && l < (own ? 0.12 : 0.2))) continue;
      row.push({ i, j, v, l, m, cross });
    }
    row.sort((a, b) => b.v + (b.cross ? 0.15 : 0) - a.v - (a.cross ? 0.15 : 0));
    cand.push(...row.slice(0, 8));
  }
  const used = new Map(), out = [];
  for (const c of cand.sort((a, b) => b.v + (b.cross ? 0.12 : 0) - a.v - (a.cross ? 0.12 : 0))) {
    const a = notes[c.i], b = notes[c.j];
    const ua = used.get(c.i) || 0, ub = used.get(c.j) || 0;
    if (ua >= 4 || ub >= 4) continue;
    used.set(c.i, ua + 1); used.set(c.j, ub + 1);
    const shared = byNote.get(a.id).filter((x) => byNote.get(b.id).includes(x)).map((x) => concepts[x].label);
    const sharedWords = [...toks[c.i]].filter((w) => toks[c.j].has(w));
    const t = a.type !== 'method' && b.type !== 'method' && tension(a.text, b.text, sharedWords.length, c.m ?? c.v);
    const kind = t ? 'tension' : 'similar';
    let why;
    if (t) why = t;
    else {
      const s = [...shared, ...surface(a.text, sharedWords, subjects).filter((w) => !shared.some((x) => nested(x, w)))].slice(0, 3);
      if (c.m != null && (c.l < 0.12 || (!shared.length && s.length < 2))) why = 'They say something similar in different words';
      else why = s.length ? `Both are about ${list(s)}` : 'They have a similar meaning';
    }
    const skip = [a.type, b.type].filter((x) => x === 'method').length;
    const surprise = (c.v + (c.cross ? 0.2 : 0) + (t ? 0.2 : 0) + (c.m != null && c.l < 0.18 ? 0.08 : 0)) * (1 - 0.2 * skip) * (c.m > 0.95 ? 0.5 : 1) * (0.85 + 0.15 * (a.score + b.score));
    out.push({ key: kind[0] + ':' + pair(a.id, b.id), kind, a: a.id, b: b.id, w: +c.v.toFixed(3), cross: c.cross, why, score: +surprise.toFixed(3) });
  }
  // Spread the ranking so one well-connected idea does not fill the top of the list.
  const seen = new Map();
  for (const o of out.sort((x, y) => y.score - x.score)) {
    const n = Math.max(seen.get(o.a) || 0, seen.get(o.b) || 0);
    o.score = +(o.score * 0.82 ** n).toFixed(3);
    seen.set(o.a, (seen.get(o.a) || 0) + 1); seen.set(o.b, (seen.get(o.b) || 0) + 1);
  }
  return out.sort((x, y) => y.score - x.score);
}

const LACK = /\b(deprivation|depriv\w*|lack of|absence|without|loss|restriction|deficien\w*|inhibitors?|knockout)\b/i;
// "slower decline" and "prevents memory loss" are good news, not bad.
const RELIEF = /\b(slow(er|s|ed)?|less|reduc\w*|prevent\w*|lower\w*|decreas\w*|protect\w* against|fewer|no)\s+(\w+\s+){0,3}(decline|loss|impairments?|deficits?|risk|damage|anxiety|dementia|errors?|disease)\b/gi;
function tension(a, b, shared, sim) {
  a = a.replace(RELIEF, 'improves'); b = b.replace(RELIEF, 'improves');
  if (shared < 2 || sim < 0.55) return null;
  const dir = (s) => { const u = (s.match(UP) || []).length, d = (s.match(DOWN) || []).length; return u && !d ? 1 : d && !u ? -1 : 0; };
  // Only a disagreement if both sentences are about the same cause, so compare what comes before the verb.
  const subject = (s) => { const at = [UP, DOWN, NEG].map((r) => s.search(r)).filter((i) => i > 0); return new Set(stems(at.length ? s.slice(0, Math.min(...at)) : s)); };
  const sa = subject(a), sb = subject(b);
  if (![...sa].some((w) => sb.has(w))) return null;
  const na = NEG.test(a), nb = NEG.test(b), da = dir(a), db = dir(b);
  if (na !== nb && (da || db) && LACK.test(a) === LACK.test(b)) return 'One reports an effect, the other reports none';
  if (!na && !nb && da * db === -1 && LACK.test(a) === LACK.test(b)) return 'They point in opposite directions';
  return null;
}

/** Shared words as the reader sees them in the text. */
function surface(text, stemsWanted, subjects) {
  const out = [];
  for (const w of words(text)) if (stemsWanted.includes(stem(w)) && subjects.has(stem(w)) && !GENERIC.has(w) && !out.some((x) => stem(x) === stem(w))) out.push(w);
  return out;
}

const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

// ---- Hidden bridges: A–B in one source, B–C in another, A–C nowhere ------------------
function hiddenBridges(docs, concepts, idx) {
  if (docs.length < 2 && !docs.some((d) => d.kind === 'notes')) return [];
  const N = Math.max(40, idx.sents.length), near = concepts.map(() => new Map());
  for (const [k, refs] of idx.co) {
    const a = Math.floor(k / 1000), b = k % 1000;
    if (nested(concepts[a].label, concepts[b].label)) continue;
    const p = refs.length / N, npmi = Math.log(p / ((idx.at[a].length / N) * (idx.at[b].length / N))) / -Math.log(p + 1e-9);
    if (npmi <= 0.05) continue;
    near[a].set(b, { npmi, refs }); near[b].set(a, { npmi, refs });
  }
  const docsOf = concepts.map((c) => c.docs), out = [];
  for (let a = 0; a < concepts.length; a++) {
    const via = new Map();
    for (const [b, x] of near[a]) for (const [c, y] of near[b]) {
      if (c <= a || near[a].has(c) || idx.co.has(a * 1000 + c)) continue;
      (via.get(c) || via.set(c, []).get(c)).push([b, x, y]);
    }
    for (const [c, bs] of via) {
      if (nested(concepts[a].label, concepts[c].label)) continue;
      if ([...idx.paras[a]].some((p) => idx.paras[c].has(p))) continue; // already discussed side by side
      const together = [...docsOf[a]].filter((d) => docsOf[c].has(d)).length;
      const alike = concepts[a].vec ? cos(concepts[a].vec, concepts[c].vec) : 0;
      if (alike > 0.62) continue; // near-synonyms are no discovery
      const good = [];
      for (const [b, x, y] of bs) {
        const share = idx.paras[b].size / idx.nParas;
        if (share > (idx.nParas > 12 ? 0.4 : 1)) continue; // too common to mean anything
        const e = crossEvidence(idx, x.refs, y.refs, docs);
        if (!e) continue;
        good.push({ b, v: Math.min(x.npmi, y.npmi) * Math.log2(1 + Math.min(x.refs.length, y.refs.length)) * (0.5 + concepts[b].weight) * (1 - share), e });
      }
      if (!good.length) continue;
      good.sort((p, q) => q.v - p.v);
      const s = good.slice(0, 4).reduce((t, g, i) => t + g.v / (i + 1), 0) * (0.35 + Math.sqrt(concepts[a].weight * concepts[c].weight)) * (together ? 0.45 : 1) * (1 + 0.25 * alike);
      out.push({ a, c, s, good });
    }
  }
  out.sort((p, q) => q.s - p.s);
  const useA = new Map(), useB = new Map(), res = [], max = out[0]?.s || 1;
  for (const o of out) {
    const g = o.good.find((x) => (useB.get(x.b) || 0) < 3);
    if (!g || (useA.get(o.a) || 0) >= 2 || (useA.get(o.c) || 0) >= 2) continue;
    useA.set(o.a, (useA.get(o.a) || 0) + 1); useA.set(o.c, (useA.get(o.c) || 0) + 1); useB.set(g.b, (useB.get(g.b) || 0) + 1);
    const A = concepts[o.a], B = concepts[g.b], C = concepts[o.c];
    res.push({
      key: 'b:' + pair(A.id, C.id), kind: 'bridge', a: A.id, b: C.id, via: B.id, also: o.good.filter((x) => x !== g).slice(0, 3).map((x) => concepts[x.b].id),
      ev: g.e, why: `One source connects ${A.label} with ${B.label}, another connects ${B.label} with ${C.label}, and none of them discusses ${A.label} and ${C.label} together.`, score: +(o.s / max).toFixed(3),
    });
    if (res.length >= 40) break;
  }
  return res;
}

function crossEvidence(idx, r1, r2, docs) {
  const D = (crossEvidence.d = crossEvidence.docs === docs ? crossEvidence.d : new Map(docs.map((d) => [d.id, d]))); crossEvidence.docs = docs;
  const q = (r) => { const s = idx.sents[r], t = D.get(s.doc).sentences[s.i]; return (t.caption ? -2 : 0) + (/abstract|discussion|conclusion|introduction/i.test(t.section) ? 1 : 0) + (/\b(method|procedure|statistic|participants|animals)/i.test(t.section) ? -1.5 : 0) + (t.text.length < 260 ? 0.5 : 0); };
  let best = null;
  for (const a of r1.slice(0, 12)) for (const b of r2.slice(0, 12)) {
    if (idx.sents[a].src === idx.sents[b].src) continue;
    const v = q(a) + q(b);
    if (!best || v > best.v) best = { v, a, b };
  }
  return best && best.v > -2 ? [[idx.sents[best.a].doc, idx.sents[best.a].i], [idx.sents[best.b].doc, idx.sents[best.b].i]] : null;
}

// ---- Gaps: themes close in meaning that hardly touch ----------------------------------
function findGaps(themes, concepts, related) {
  const C = new Map(concepts.map((c) => [c.id, c])), cross = new Map();
  for (const e of related) { const a = C.get(e.a).theme, b = C.get(e.b).theme; if (a && b && a !== b) cross.set(pair(a, b), (cross.get(pair(a, b)) || 0) + e.w); }
  const cen = themes.map((t) => {
    const vs = t.concepts.map((id) => C.get(id)).filter((c) => c.vec);
    if (!vs.length) return null;
    const v = new Float32Array(384); for (const c of vs) for (let i = 0; i < 384; i++) v[i] += c.vec[i] * c.weight;
    const n = Math.hypot(...v) || 1; return v.map((x) => (x / n) * 127);
  });
  const out = [];
  for (let i = 0; i < themes.length; i++) for (let j = i + 1; j < themes.length; j++) {
    const near = cen[i] && cen[j] ? cos(cen[i], cen[j]) : 0.4;
    const links = (cross.get(pair(themes[i].id, themes[j].id)) || 0) / Math.sqrt(themes[i].concepts.length * themes[j].concepts.length);
    out.push({ key: 'g:' + pair(themes[i].label, themes[j].label), kind: 'gap', a: themes[i].id, b: themes[j].id, near: +near.toFixed(2), links: +links.toFixed(2), score: near - links });
  }
  return out.filter((g) => g.near > 0.3 && g.links < 0.25).sort((a, b) => b.score - a.score).slice(0, 8);
}

// ---- Shared citations -------------------------------------------------------------------
function sharedCitations(docs) {
  const sig = (r) => {
    const doi = r.match(/10\.\d{4,}\/[^\s\]]+/i)?.[0].toLowerCase().replace(/[.,;]+$/, '');
    return { r, doi, year: r.match(/\b(19|20)\d\d\b/)?.[0], t: new Set(stems(r.replace(/https?:\S+|doi\S*/gi, ''))) };
  };
  const S = docs.map((d) => d.refs.map(sig)), out = [];
  for (let i = 0; i < docs.length; i++) for (let j = i + 1; j < docs.length; j++) {
    const hit = [];
    for (const a of S[i]) for (const b of S[j]) {
      if (a.doi && a.doi === b.doi) { hit.push(a.r); break; }
      if (a.year !== b.year || a.t.size < 5 || b.t.size < 5) continue;
      let c = 0; for (const w of a.t) if (b.t.has(w)) c++;
      if (c / Math.min(a.t.size, b.t.size) > 0.65) { hit.push(a.r); break; }
    }
    if (hit.length) out.push({ a: docs[i].id, b: docs[j].id, n: hit.length, refs: hit.slice(0, 8) });
  }
  return out.sort((a, b) => b.n - a.n);
}

// ---- Learning order: what builds on what ---------------------------------------------------
function learningOrder(concepts, docs, idx) {
  const top = concepts.slice(0, 40).map((c, i) => i), first = new Map();
  // A concept others lean on, but which rarely leans on them, comes first.
  const lean = (a, b) => { // how much of a's surroundings mention b
    const ps = idx.paras[a]; let n = 0; for (const p of ps) if (idx.paras[b].has(p)) n++;
    return n / (ps.size || 1);
  };
  docs.forEach((d) => { const base = idx.sents.findIndex((s) => s.doc === d.id); for (const c of top) { const f = idx.at[c].find((r) => idx.sents[r].doc === d.id); if (f != null) (first.get(c) || first.set(c, []).get(c)).push((f - base) / d.sentences.length); } });
  const val = top.map((a) => {
    let s = 0; for (const b of top) if (a !== b) s += lean(b, a) - lean(a, b);
    const f = first.get(a) || [1];
    return [a, s - 2 * (f.reduce((x, y) => x + y, 0) / f.length)];
  });
  return val.sort((x, y) => y[1] - x[1]).map(([i]) => concepts[i].id);
}
