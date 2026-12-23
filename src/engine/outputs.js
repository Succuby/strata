import { stem, words } from './text.js';

// Turns the map into things people use: study points, flashcards, research leads, exports.

const DANGLING = /^(this|these|it|they|he|she|such|those|both|however|in contrast|moreover|also|here|in this|importantly, (this|these)|therefore|thus|hence|then|as such|nevertheless|nonetheless|accordingly|similarly)\b/i;
const NEEDS_PAPER = /\b(figs?|figures?|tables?|expts?|eqn?s?|experiments? (\d|[ivx]+\b)|et al)\b/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function studyPoints(map, { perTheme = 7 } = {}) {
  const rank = new Map(map.order.map((c, i) => [c, i]));
  const links = new Map();
  for (const s of map.similar) if (s.cross) for (const id of [s.a, s.b]) links.set(id, (links.get(id) || 0) + 1);
  const topics = map.themes.map((t) => {
    const notes = map.notes.filter((n) => n.theme === t.id && n.type !== 'method')
      .map((n) => ({ n, v: n.score * (1 + 0.12 * Math.min(4, links.get(n.id) || 0)) * (DANGLING.test(n.text) ? 0.7 : 1) * (n.type === 'definition' ? 1.3 : 1) }))
      .sort((a, b) => b.v - a.v).slice(0, perTheme).map((x) => x.n);
    const cs = t.concepts.filter((c) => rank.has(c)).sort((a, b) => rank.get(a) - rank.get(b)).slice(0, 6);
    const pos = cs.length ? Math.min(...cs.slice(0, 2).map((c) => rank.get(c))) : 99;
    return { theme: t, concepts: cs, notes, pos };
  });
  return topics.filter((t) => t.notes.length).sort((a, b) => a.pos - b.pos);
}

/** Fill-in-the-blank cards, plus "what links these two?" cards from hidden bridges. */
export function flashcards(map, max = 80) {
  const C = new Map(map.concepts.map((c) => [c.id, c])), used = new Map(), out = [];
  const good = map.notes.filter((n) => ['definition', 'claim', 'cause', 'evidence', 'idea'].includes(n.type) && n.text.length > 45 && n.text.length < 260 && !DANGLING.test(n.text) && !NEEDS_PAPER.test(n.text))
    .sort((a, b) => b.score * (b.type === 'definition' ? 1.6 : 1) - a.score * (a.type === 'definition' ? 1.6 : 1));
  for (const n of good) {
    if (out.length >= max) break;
    const options = n.concepts.map((c) => C.get(c)).filter(Boolean).sort((a, b) => (used.get(a.id) || 0) - (used.get(b.id) || 0) || b.weight - a.weight);
    for (const c of options) {
      const re = new RegExp('(?<![\\w-])(' + c.forms.map((f) => esc(f).replace(/y$/, '(?:y|ies)').replace(/[ -]/g, '[ -]') + '(?:s|es)?').sort((a, b) => b.length - a.length).join('|') + ')(?![\\w-])', 'gi');
      const hit = n.text.match(re);
      if (!hit || (used.get(c.id) || 0) >= 4) continue;
      const q = n.text.replace(re, '_____');
      if (q.replace(/_____/g, '').trim().split(/\s+/).length < 5) continue;
      // "sleepers" would give away "sleep".
      const key = words(hit[0]).filter((w) => w.length > 3).map((w) => stem(w).slice(0, 5));
      if (words(q).some((w) => key.some((k) => k.length > 3 && w.startsWith(k)))) continue;
      used.set(c.id, (used.get(c.id) || 0) + 1);
      out.push({ id: 'k:' + n.id, q, a: hit[0], note: n.id, concept: c.id });
      break;
    }
  }
  for (const b of map.bridges.slice(0, 6)) out.push({ id: 'k:' + b.key, q: `What could connect ${C.get(b.a)?.label} and ${C.get(b.b)?.label}?`, a: cap(C.get(b.via)?.label || ''), bridge: b.key });
  return out;
}

export function researchLeads(map) {
  const C = new Map(map.concepts.map((c) => [c.id, c.label])), T = new Map(map.themes.map((t) => [t.id, t.label]));
  return {
    hypotheses: map.bridges.slice(0, 15).map((b) => ({ ...b, text: `Is ${C.get(b.a)} related to ${C.get(b.b)}, possibly through ${C.get(b.via)}?` })),
    tensions: map.similar.filter((s) => s.kind === 'tension' && s.cross).slice(0, 15),
    open: map.notes.filter((n) => n.type === 'question').sort((a, b) => b.score - a.score).slice(0, 25),
    limits: map.notes.filter((n) => n.type === 'limitation').sort((a, b) => b.score - a.score).slice(0, 15),
    gaps: map.gaps.map((g) => ({ ...g, text: `${cap(T.get(g.a) || '')} and ${T.get(g.b)} are close in meaning, but your sources barely connect them.` })),
    cites: map.cites,
  };
}

// ---- Exports ---------------------------------------------------------------------------
const cite = (docs) => { const D = new Map(docs.map((d) => [d.id, d])); return (n) => { const d = D.get(n.doc); return d ? `${d.title}${d.kind === 'pdf' ? `, p. ${n.page}` : ''}` : ''; }; };

export function studyMarkdown(map, docs) {
  const c = cite(docs), L = new Map(map.concepts.map((x) => [x.id, x.label]));
  let s = '# Study guide\n\n';
  s += '## Suggested learning order\n\n' + map.order.slice(0, 15).map((x, i) => `${i + 1}. ${L.get(x)}`).join('\n') + '\n\n';
  for (const t of studyPoints(map)) s += `## ${cap(t.theme.label)}\n\n` + t.notes.map((n) => `- ${n.text} *(${c(n)})*`).join('\n') + '\n\n';
  return s;
}

export function researchMarkdown(map, docs) {
  const c = cite(docs), r = researchLeads(map), N = new Map(map.notes.map((n) => [n.id, n])), D = new Map(docs.map((d) => [d.id, d]));
  const T = new Map(docs.map((d) => [d.id, d.title]));
  let s = '# Research leads\n\nFound by pattern matching. Each one is a lead to check, not a conclusion.\n\n';
  const part = (h, items) => { if (items.length) s += `## ${h}\n\n${items.join('\n')}\n\n`; };
  part('Hidden bridges', r.hypotheses.map((b) => `- **${b.text}**\n${b.ev.map(([d, i]) => { const x = D.get(d)?.sentences[i]; return x ? `  - ${x.text} *(${T.get(d)}, p. ${x.page})*` : ''; }).join('\n')}`));
  part('Possible tensions', r.tensions.map((t) => `- ${t.why}\n  - ${N.get(t.a).text} *(${c(N.get(t.a))})*\n  - ${N.get(t.b).text} *(${c(N.get(t.b))})*`));
  part('Open questions in the sources', r.open.map((n) => `- ${n.text} *(${c(n)})*`));
  part('Gaps between themes', r.gaps.map((g) => `- ${g.text}`));
  part('Stated limitations', r.limits.map((n) => `- ${n.text} *(${c(n)})*`));
  part('References your sources share', r.cites.flatMap((x) => x.refs.map((q) => `- ${q} *(${T.get(x.a)}; ${T.get(x.b)})*`)));
  return s;
}

/** Tab-separated, ready for Anki's text import. */
export const cardsTsv = (map) => flashcards(map, 200).map((c) => [c.q, c.a].map((x) => x.replace(/[\t\n]/g, ' ')).join('\t')).join('\n') + '\n';

/** Every link on the map in one flat list. */
export function allLinks(map, marks = {}) {
  const out = [], N = new Map(map.notes.map((n) => [n.id, n])), L = new Map([...map.concepts, ...map.themes].map((c) => [c.id, c.label]));
  const at = (...ids) => ids.map((i) => N.get(i)).filter(Boolean).map((n) => [n.doc, n.s]);
  const how = { supports: 'Evidence that follows the statement in the same section', 'example of': 'Example given right after the statement', 'contrasts with': 'Opens with a contrast word such as "however"', 'leads to': 'Opens with a conclusion word such as "therefore"' };
  for (const n of map.notes) for (const c of n.concepts) out.push({ source: n.id, target: c, relation: 'mentions', reason: `The note mentions ${L.get(c)}`, evidence: at(n.id) });
  for (const [a, b, rel] of map.within) out.push({ source: a, target: b, relation: rel, reason: how[rel], evidence: at(a, b) });
  for (const e of map.related) out.push({ source: e.a, target: e.b, relation: e.alike ? 'similar meaning' : 'appears with', weight: e.w, reason: e.alike ? 'The meaning model places these terms close together' : `Mentioned in the same sentence ${e.n} times, more than chance would explain`, evidence: e.ev });
  for (const s of map.similar) out.push({ source: s.a, target: s.b, relation: s.kind === 'tension' ? 'possible tension' : 'similar idea', weight: s.w, reason: s.why, evidence: at(s.a, s.b), review: marks[s.key] });
  for (const b of map.bridges) out.push({ source: b.a, target: b.b, relation: 'hidden bridge', via: b.via, weight: b.score, reason: b.why, evidence: b.ev, review: marks[b.key] });
  for (const c of map.concepts) if (c.theme) out.push({ source: c.id, target: c.theme, relation: 'part of', reason: 'Often appears with the other concepts in this theme' });
  return out;
}

/** One JSON object per line: easy to feed to a model or a script. */
export function jsonl(map, docs, marks = {}) {
  const D = new Map(docs.map((d) => [d.id, d])), rows = [];
  for (const d of docs) rows.push({ kind: 'source', id: d.id, title: d.title, pages: d.pageCount });
  for (const t of map.themes) rows.push({ kind: 'theme', id: t.id, label: t.label });
  for (const c of map.concepts) rows.push({ kind: 'concept', id: c.id, label: c.label, mentions: c.count, sources: c.docs, theme: c.theme });
  for (const n of map.notes) rows.push({ kind: 'note', id: n.id, type: n.type, text: n.text, source: n.doc, page: n.page, section: n.section, importance: n.score, concepts: n.concepts });
  for (const l of allLinks(map, marks)) {
    const o = { kind: 'link', ...l };
    if (l.evidence) o.evidence = l.evidence.map(([d, i]) => ({ source: d, page: D.get(d)?.sentences[i].page, text: D.get(d)?.sentences[i].text }));
    o.review = l.review === 'yes' ? 'confirmed' : l.review === 'no' ? 'rejected' : undefined;
    rows.push(o);
  }
  return rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
}

export function graphml(map, docs, marks = {}) {
  const x = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const D = new Map(docs.map((d) => [d.id, d.title]));
  const node = (id, o) => `<node id="${x(id)}">${Object.entries(o).map(([k, v]) => `<data key="${k}">${x(v)}</data>`).join('')}</node>`;
  const keys = ['label', 'kind', 'type', 'source', 'page'].map((k) => `<key id="${k}" for="node" attr.name="${k}" attr.type="string"/>`).join('') +
    '<key id="relation" for="edge" attr.name="relation" attr.type="string"/><key id="weight" for="edge" attr.name="weight" attr.type="double"/><key id="reason" for="edge" attr.name="reason" attr.type="string"/>';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<graphml xmlns="http://graphml.graphdrawing.org/xmlns">${keys}<graph edgedefault="undirected">\n` +
    [...map.themes.map((t) => node(t.id, { label: t.label, kind: 'theme' })), ...map.concepts.map((c) => node(c.id, { label: c.label, kind: 'concept' })), ...map.notes.map((n) => node(n.id, { label: n.text, kind: 'note', type: n.type, source: D.get(n.doc), page: n.page }))].join('\n') + '\n' +
    allLinks(map, marks).filter((l) => l.review !== 'no').map((l, i) => `<edge id="e${i}" source="${x(l.source)}" target="${x(l.target)}"><data key="relation">${x(l.relation)}</data><data key="weight">${l.weight ?? 1}</data>${l.reason ? `<data key="reason">${x(l.reason)}</data>` : ''}</edge>`).join('\n') + '\n</graph></graphml>\n';
}
