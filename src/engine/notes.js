// Takes a document apart: which sentences carry its ideas, what kind of idea each
// one is, how they support each other, and which key terms they are about.
import nlp from 'compromise/two';
import { STOP, GENERIC, stems, singular, words, hash } from './text.js';

// ---- What kind of statement is this? -----------------------------------------
// Order matters: the first rule that matches wins.
const RULES = [
  ['question', /\?$/],
  ['question', /\b(remains? (unclear|unknown|to be (determined|elucidated|seen|established)|poorly understood|elusive|controversial|an open)|(is|are) (still )?(unclear|unknown|poorly understood|not (yet |well |fully |clearly )*understood|largely unknown)|further (research|stud(y|ies)|work|investigations?|experiments?) (is|are|will|would|should|could|may|must|needs?)|future (research|stud(y|ies)|work|investigations?) (is|are|will|would|should|could|may|must|needs?|on)|open question|has not (yet )?been (studied|explored|investigated|examined|established)|have not (yet )?been (studied|explored|investigated|examined)|little is known|(rarely|never) been (studied|explored|investigated)|relatively unstudied|warrants? further)\b/i],
  ['limitation', /\b(limitations?|caveat|drawback|shortcoming|should be interpreted with caution|cannot (exclude|rule out)|can not (exclude|rule out)|did not (control|account) for|small sample)\b/i],
  ['definition', /\b(is|are|was|were) (defined|known|referred to|termed|described) as\b|\bcan be defined as\b|\brefers? to\b|\bis (called|termed)\b|\bwe (define|call|refer to|denote)\b|\bthe term\b.*\b(means|describes|refers)\b/i],
  ['definition', /^(an?|the)?\s*[\w-]+(\s[\w-]+){0,3}(\s\([^)]{2,20}\))?,? (is|are) (an?|the) (\w+ly )?[\w-]+(\s[\w-]+){0,5} (that|which|of|in which|where|for|used|consisting|caused|characteri[sz]ed)\b/i],
  ['assumption', /\b(we|i|they) (assume|hypothesi[sz]ed?|predict(ed)?|expect(ed)?|postulated?|speculated?)\b|\b(assuming|under the assumption|it is assumed|presumably|our hypothesis|hypothesi[sz]ed that)\b/i],
  ['example', /\b(for example|for instance|e\.g\.|such as .* and|to illustrate|an example of)\b/i],
  ['cause', /\b(leads? to|led to|results? in|resulted in|causes?|caused|triggers?|triggered|induces?|induced|due to|because of|because|contributes? to|promotes?|promoted|impairs?|impaired|prevents?|facilitates?|mediates?|mediated by|depends? on|dependent on|enables?|gives? rise to|protects? against)\b/i],
  ['claim', /\b(we|our results?|our findings?|our data|these (results|findings|data)|this (study|paper|work|finding|result)|the (present|current) (study|results|findings|data|work)|results?|findings?|data) (\w+ )?(show(s|ed|n)?|suggests?|suggested|demonstrates?|demonstrated|indicates?|indicated|reveal(s|ed)?|found|finds?|conclude[ds]?|argue[ds]?|propose[ds]?|support(s|ed)?|confirm(s|ed)?|provides?|provided|present|introduce)\b|\b(in conclusion|taken together|overall,|in summary|importantly|therefore|thus,|hence,|we believe|plays? an? (\w+ )?role)\b/i],
  ['evidence', /\b(p\s?[<=>]\s?0?\.\d|significant(ly)?|\d+(\.\d+)?\s?%|compared (to|with)|correlat(ed|es|ion)|associated with|higher than|lower than|greater than|less than|outperform(s|ed)?|achieves?|achieved|t\(\d+|f\(\d+|odds ratio|confidence interval)\b/i],
  ['method', /\b(we|were|was) (used?|using|measured|recorded|trained|tested|performed|conducted|collected|administered|assessed|evaluated|applied|calculated|computed|analy[sz]ed|randomly|assigned|injected|instructed|asked|employ(ed)?|adopt(ed)?|implemented)\b|\bwas (carried out|determined|obtained) (by|using|from)\b/i],
];
export const TYPES = ['claim', 'definition', 'cause', 'evidence', 'example', 'method', 'assumption', 'limitation', 'question', 'idea'];
const WEIGHT = { claim: 1.35, definition: 1.3, cause: 1.2, question: 1.1, limitation: 0.95, assumption: 1.05, evidence: 1, example: 0.85, idea: 0.8, method: 0.5 };

export function classify(text, section = '') {
  const inMethods = /\b(methods?|materials|procedures?|participants|subjects|animals|statistical analys[ei]s|surgery|experimental setup|training)\b/i.test(section);
  if (/^(this|the) (overview|section|chapter|article|review|text) (describes|covers|explains|summari[sz]es|introduces|presents)\b/i.test(text)) return 'idea';
  for (const [type, re] of RULES) {
    if (!re.test(text)) continue;
    if (type === 'limitation' && /\b(address(ed|es)?|overcome|overcame|avoid(ed|s)?|solved?) (this|these|the|that) limitation/i.test(text)) continue;
    if (type === 'question' && /\bunknown (is|are|was|were) /i.test(text)) continue;
    if (inMethods && ['evidence', 'cause', 'claim', 'example'].includes(type)) return 'method';
    if (type === 'definition' && /\b(group|table|figure|fig)\b/i.test(text.slice(0, 40))) continue;
    return type;
  }
  return inMethods ? 'method' : 'idea';
}

// ---- Key terms -----------------------------------------------------------------
const BADTAG = ['Pronoun', 'Determiner', 'Value', 'Date', 'Possessive', 'Url', 'Email', 'Unit', 'Month', 'WeekDay', 'Person'];

/** Noun phrases of a sentence, as { key, label } with singular last word. */
export function phrases(text, alias) {
  const out = [];
  let run = [];
  const flush = () => {
    while (run.length && (run[run.length - 1].adj || run[run.length - 1].gen)) run.pop();
    while (run.length && run[0].gen) run.shift();
    if (run.length && run.length <= 4) {
      const ws = run.map((r) => r.w);
      ws[ws.length - 1] = singular(ws[ws.length - 1]);
      out.push(ws.join(' '));
      if (ws.length === 3) { if (!run[1].adj) out.push(ws.slice(1).join(' ')); }
      if (ws.length > 1 && !GENERIC.has(ws[ws.length - 1])) out.push('~' + ws[ws.length - 1]); // weak vote for the head noun
    }
    run = [];
  };
  for (const s of nlp(text.replace(/\[[\d,\s–-]+\]/g, '').replace(/[()"“”;:]/g, ' , ').replace(/([A-Za-z])-(?=\d)/g, '$1_')).document) for (const t of s) {
    const w = t.text.replace(/_/g, '-').toLowerCase().replace(/['’]s$/, '').replace(/^[-–]+|[-–]+$/g, '');
    const tags = t.tags;
    const adj = tags.has('Adjective'), noun = tags.has('Noun') || tags.has('Acronym') || /^[A-Z]{2,6}s?$/.test(t.text);
    const ok = (noun || adj) && w.length > 1 && /^[a-zà-ÿα-ω][a-zà-ÿα-ω0-9-]*$/.test(w) && !STOP.has(w) && !BADTAG.some((b) => tags.has(b) && !/^[A-Z]{2,6}$/.test(t.text));
    if (!ok) { flush(); continue; }
    run.push({ w: alias.get(t.text) || w, adj: adj && !noun, gen: GENERIC.has(w) || GENERIC.has(singular(w)) });
    if (/[,.]/.test(t.post)) flush();
  }
  flush();
  return out;
}

/** "rapid eye movement (REM)" teaches us that REM and the long form are one thing. */
export function findAcronyms(sentences) {
  const map = new Map();
  for (const { text } of sentences) for (const m of text.matchAll(/((?:[A-Za-z][\w’'-]*\s+){1,6})\(([A-Z][A-Za-z]{1,6})s?\)/g)) {
    const ab = m[2], letters = ab.replace(/[^A-Za-z]/g, '').toLowerCase(), ws = m[1].trim().split(/[\s]+/);
    if (map.has(ab) || !/[A-Z].*[A-Z]/.test(ab)) continue;
    for (let n = Math.min(ws.length, letters.length + 1); n >= 1; n--) {
      const tail = ws.slice(-n);
      if (tail[0][0].toLowerCase() !== letters[0] || STOP.has(tail[0].toLowerCase())) continue;
      const s = tail.join(' ').toLowerCase(); let i = 0;
      for (const ch of s) if (ch === letters[i]) i++;
      const initials = tail.flatMap((w) => w.split('-')).map((w) => w[0].toLowerCase()).join('');
      if (i === letters.length && (initials.includes(letters.slice(0, 2)) || n <= 2) && n >= Math.min(2, letters.length - 1) && n <= 4) { map.set(ab, s); break; }
    }
  }
  return map;
}

/** Find each document's key terms. Returns sentences' term lists and per-term stats. */
export function docTerms(doc) {
  const alias = findAcronyms(doc.sentences);
  const count = new Map(), weak = new Map(), per = [];
  for (const s of doc.sentences) {
    const set = new Set();
    for (const p of phrases(s.text, alias)) {
      if (p[0] === '~') { weak.set(p.slice(1), (weak.get(p.slice(1)) || 0) + 1); continue; }
      if (p.length < 3 || p.length > 48) continue;
      set.add(p);
    }
    for (const p of set) count.set(p, (count.get(p) || 0) + 1);
    per.push([...set]);
  }
  // The tagger sometimes misses the first word of a fixed phrase ("[slow] wave sleep").
  // If a term almost always follows the same word, that word belongs to it.
  const flat = doc.sentences.map((s) => ' ' + (s.text.toLowerCase().match(/[a-zà-ÿ0-9]+(?:-[a-z0-9]+)*/g) || []).join(' ') + ' ').join('.');
  const grow = new Map();
  const repeated = [...count].filter(([p, c]) => c > 1 && p.includes(' ') && p.split(' ').length < 4).sort((a, b) => b[1] - a[1]).slice(0, 400);
  for (const [p] of repeated) {
    const prev = new Map(); let total = 0;
    for (let i = flat.indexOf(' ' + p); i > 0; i = flat.indexOf(' ' + p, i + 1)) { total++; const w = flat.slice(Math.max(0, i - 30), i).match(/([a-zà-ÿ0-9-]+)$/)?.[1]; if (w) prev.set(w, (prev.get(w) || 0) + 1); }
    const [w, k] = [...prev].sort((a, b) => b[1] - a[1])[0] || [];
    if (w && k >= 2 && k / total >= 0.75 && !STOP.has(w) && !GENERIC.has(w) && w.length > 2) grow.set(p, w + ' ' + p);
  }
  if (grow.size) {
    count.clear();
    per.forEach((l, i) => { per[i] = [...new Set(l.map((p) => grow.get(p) || p))]; for (const p of per[i]) count.set(p, (count.get(p) || 0) + 1); });
  }
  const n = doc.sentences.length, terms = new Map(), places = new Map();
  per.forEach((l, i) => { for (const p of l) (places.get(p) || places.set(p, new Set()).get(p)).add(doc.sentences[i].section); });
  for (const [p, c] of count) {
    const len = p.split(' ').length;
    if (len === 1 && (GENERIC.has(p) || c + (weak.get(p) || 0) < 2)) continue;
    const spread = places.get(p).size;
    terms.set(p, { c, score: Math.log2(1 + c) * (len === 1 ? 0.8 : 1 + 0.35 * Math.min(len, 3)) * (1 + 0.15 * Math.min(spread, 5)) });
  }
  return { per, terms, n, alias: Object.fromEntries(alias) };
}

// ---- Which sentences matter? ----------------------------------------------------
/** TextRank inside chunks, then position, wording and heading bonuses. */
export function rankSentences(doc) {
  const S = doc.sentences, N = S.length, toks = S.map((s) => [...new Set(stems(s.text))]);
  const df = new Map();
  for (const t of toks) for (const w of t) df.set(w, (df.get(w) || 0) + 1);
  const idf = (w) => Math.log(1 + N / df.get(w));
  const rank = new Float64Array(N);
  const CH = 160;
  for (let a = 0; a < N; a += CH) {
    const z = Math.min(N, a + CH), n = z - a, W = Array.from({ length: n }, () => []);
    const inv = new Map();
    for (let i = 0; i < n; i++) {
      const sim = new Map();
      for (const w of toks[a + i]) { const x = idf(w); for (const j of inv.get(w) || []) sim.set(j, (sim.get(j) || 0) + x); if (df.get(w) > 1) (inv.get(w) || inv.set(w, []).get(w)).push(i); }
      for (const [j, v] of sim) { const q = v / (Math.log(2 + toks[a + i].length) + Math.log(2 + toks[a + j].length)); W[i].push([j, q]); W[j].push([i, q]); }
    }
    const sum = W.map((r) => r.reduce((p, [, v]) => p + v, 0) || 1);
    let r = new Float64Array(n).fill(1);
    for (let k = 0; k < 25; k++) { const q = new Float64Array(n).fill(0.15); for (let i = 0; i < n; i++) for (const [j, v] of W[i]) q[j] += (0.85 * r[i] * v) / sum[i]; r = q; }
    const max = Math.max(...r) || 1;
    for (let i = 0; i < n; i++) rank[a + i] = r[i] / max;
  }
  const titleStems = new Set(stems(doc.title));
  let para = -1;
  return S.map((s, i) => {
    let v = 0.25 + rank[i];
    const type = classify(s.text, s.section);
    if (/^abstract|^summary/i.test(s.section)) v *= 1.5;
    else if (/conclusion|discussion|key (points|ideas)/i.test(s.section)) v *= 1.2;
    if (s.para !== para) v *= 1.1;
    para = s.para;
    v *= 1 + 0.08 * Math.min(4, toks[i].filter((w) => titleStems.has(w)).length);
    if (s.caption) v *= 0.4;
    const len = s.text.length; if (len < 50) v *= 0.7; if (len > 320) v *= 0.8;
    if (/^(this|these|it|they|he|she|such|that|those|both|however,? (this|these|it|they))\b/i.test(s.text)) v *= 0.75; // needs its neighbours to make sense
    if (/\b(fig(ure)?|table|eqn?|section)s?\.?\s*\(?\d/i.test(s.text)) v *= 0.7;
    return { type, v: v * WEIGHT[type] };
  });
}

const slug = (d, t) => d + '-' + hash(t).slice(0, 9);

/** The full takedown of one document into notes. */
export function analyse(doc) {
  const ranked = rankSentences(doc), S = doc.sentences;
  const mine = doc.kind === 'notes';
  const budget = mine ? S.length : Math.min(500, Math.max(14, Math.round(14 + S.length * 0.22)));
  const order = ranked.map((r, i) => [r.v, i]).sort((a, b) => b[0] - a[0]);
  const picked = [], seen = [];
  for (const [v, i] of order) {
    if (picked.length >= budget) break;
    if (!mine) {
      const t = new Set(stems(S[i].text));
      if (t.size < 3 || seen.some((q) => { let c = 0; for (const w of t) if (q.has(w)) c++; return c / Math.min(q.size, t.size) > 0.75; })) continue;
      seen.push(t);
    }
    picked.push([v, i]);
  }
  const top = picked[0]?.[0] || 1;
  const notes = picked.map(([v, i], rank) => ({
    id: slug(doc.id, S[i].text), doc: doc.id, s: i, text: S[i].text, type: ranked[i].type, page: S[i].page, section: S[i].section,
    score: +(v / top).toFixed(3), rank, core: !mine && rank < 5 ? 1 : 0,
  }));
  const uniq = [...new Map(notes.map((n) => [n.id, n])).values()].sort((a, b) => a.s - b.s);
  // Argument structure: who supports whom, read from order and signal words.
  const links = [];
  const anchors = ['claim', 'definition', 'cause', 'idea'];
  uniq.forEach((n, k) => {
    const back = uniq.slice(Math.max(0, k - 4), k).reverse().filter((m) => m.section === n.section);
    const prev = back[0], anchor = back.find((m) => anchors.includes(m.type));
    if (n.type === 'example' && anchor) links.push([n.id, anchor.id, 'example of']);
    else if (/^(however|but|in contrast|conversely|on the other hand|nevertheless|although|yet)\b/i.test(n.text) && prev && n.s - prev.s <= 2) links.push([n.id, prev.id, 'contrasts with']);
    else if (/^(therefore|thus|hence|consequently|as a result|accordingly|so,)\b/i.test(n.text) && prev && n.s - prev.s <= 3) links.push([prev.id, n.id, 'leads to']);
    else if (n.type === 'evidence' && anchor) links.push([n.id, anchor.id, 'supports']);
  });
  return { notes: uniq, links, terms: docTerms(doc) };
}

export const label = (t) => t;
