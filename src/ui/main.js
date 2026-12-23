import { h, fill, icon } from './dom.js';
import { store, pickDocs, onDrop, pickMap, exportText, exportPdf, native } from './platform.js';
import { readPdf, drawPage, forget } from './reader.js';
import { MapView, short } from './map3d.js';
import { library } from './library.js';
import { extractText } from '../engine/pdf.js';
import { hash } from '../engine/text.js';
import { TYPES } from '../engine/notes.js';
import { studyPoints, flashcards, researchLeads, studyMarkdown, researchMarkdown, cardsTsv, jsonl, graphml } from '../engine/outputs.js';

const EMPTY = { notes: [], concepts: [], themes: [], related: [], similar: [], bridges: [], gaps: [], cites: [], within: [], order: [], positions: {} };
const S = { docs: [], map: EMPTY, vecs: {}, marks: {}, overrides: {}, cards: {}, pages: {}, settings: {}, path: '', view: 'map', sel: null, hidden: new Set(), filter: 'all', back: null };
const DEFAULTS = { meaning: true, ocr: true, theme: 'system', detail: 0.45, colorBy: 'type' };
const HUES = ['#2b7a9e', '#c0572f', '#6c8a2c', '#8a5aa8', '#c1902a', '#2f8f7a', '#b84a72', '#5f6fc0', '#8c6a4a', '#4a8c4a'];
const LABEL = { claim: 'Claim', definition: 'Definition', cause: 'Cause and effect', evidence: 'Evidence', example: 'Example', method: 'Method', assumption: 'Assumption', limitation: 'Limitation', question: 'Open question', idea: 'Idea' };
const KIND = { bridge: 'Hidden bridge', tension: 'Possible tension', similar: 'Similar ideas' };
const LIGHT = { bg: '#e6edeb', plane: '#9db8b1', planeAlpha: 0.13, ring: '#9ab4ae', theme: '#13292a', concept: '#20706a', shared: '#5a6d6d', accent: '#d4640f', types: { claim: '#3a6ea5', definition: '#7a56a6', cause: '#3a6ea5', evidence: '#84979a', example: '#84979a', method: '#a9b7b8', assumption: '#a58b5a', limitation: '#a58b5a', question: '#b3303f', idea: '#6f94b8' }, edges: { tree: '#8fa8a4', bridge: '#d4640f', tension: '#c02f43', similar: '#2f8a80', within: '#3a6ea5' } };
const DARK = { bg: '#0e1b1d', plane: '#4f8079', planeAlpha: 0.055, ring: '#3d6560', theme: '#f3eee2', concept: '#6fc0b4', shared: '#a9bcb9', accent: '#ff9d47', types: { claim: '#82b4e8', definition: '#c2a0ea', cause: '#82b4e8', evidence: '#7f9698', example: '#7f9698', method: '#566c6e', assumption: '#d0b27a', limitation: '#d0b27a', question: '#ff8894', idea: '#93b1cc' }, edges: { tree: '#4b6c6a', bridge: '#ff9d47', tension: '#ff6f7f', similar: '#5cc4b4', within: '#82b4e8' } };

const set = (k) => S.settings[k] ?? DEFAULTS[k];
const docOf = (id) => S.docs.find((d) => d.id === id);
const colorOf = (id) => { const i = S.docs.findIndex((d) => d.id === id); return HUES[(i < 0 ? 0 : i) % HUES.length]; };
let N = new Map(), C = new Map(), T = new Map(), map3d, busyBox, toastEl;
const nameOf = (id) => C.get(id)?.label ?? T.get(id)?.label ?? N.get(id)?.text ?? '';
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const kept = (l) => S.marks[l.key] !== 'no';
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

// ---- Shell -------------------------------------------------------------------------
const el = {};
function shell() {
  const tab = (id, t) => (el['tab_' + id] = h('button', { role: 'tab', onclick: () => go(id) }, t, h('span.count')));
  el.search = h('input', { type: 'search', placeholder: 'Search ideas and concepts', 'aria-label': 'Search ideas and concepts', oninput: search, onkeydown: (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); el.hits.querySelector('button')?.focus(); } if (e.key === 'Enter') el.hits.querySelector('button')?.click(); } });
  el.hits = h('div.menu', { hidden: true });
  fill(document.getElementById('app'),
    h('header', {},
      el.name = menuButton('', () => [['New map', 'Start with an empty file', newMap], ['Open map', 'Choose a .strata file', openMap], ['Save a copy', 'Everything, PDFs included, in one file', saveCopy]], 'leftside', 'bare name'),
      h('nav', { role: 'tablist' }, tab('map', 'Map'), tab('links', 'Connections'), tab('study', 'Study'), tab('research', 'Research'), tab('library', 'Library')),
      h('div.search', {}, icon('search'), el.search, el.hits),
      menuButton([icon('out'), 'Export'], () => [
        ['Study guide', 'Markdown, by topic', () => save('Study guide.md', 'Markdown', studyMarkdown)], ['Flashcards', 'Text file for Anki import', () => save('Flashcards.txt', 'Text', cardsTsv)],
        ['Research leads', 'Markdown, with sources', () => save('Research leads.md', 'Markdown', researchMarkdown)],
        ['Data for AI training', 'JSONL: ideas, links, reasons, evidence', () => save('Strata data.jsonl', 'JSON Lines', jsonl)], ['Graph', 'GraphML, opens in Gephi or yEd', () => save('Strata graph.graphml', 'GraphML', graphml)]]),
      h('button.bare', { 'aria-label': 'Settings', title: 'Settings', onclick: settings }, icon('gear'))),
    h('aside.src', {}, h('div.top', {}, h('button.pri', { onclick: async () => importDocs(await pickDocs()) }, icon('plus'), 'Add documents'), h('button', { onclick: () => noteDialog() }, icon('pen'), 'Write a note')), el.list = h('div.list')),
    h('main', {},
      el.v_map = h('div.view.map'), el.v_links = h('div.view.page', { hidden: true }), el.v_study = h('div.view.page', { hidden: true }), el.v_research = h('div.view.page', { hidden: true }), el.v_library = h('div.view.page', { hidden: true }),
      busyBox = h('div.busy', { hidden: true, role: 'status' })),
    el.info = h('aside.info', { hidden: true, 'aria-label': 'Details' }));

  map3d = new MapView(el.v_map, { onSelect: (id) => select(id, { fly: false }) });
  el.flat = h('button', { onclick: () => { const on = !map3d.flatGoal; map3d.setFlat(on); el.flat.textContent = on ? 'Show in 3D' : 'Flatten to 2D'; } }, 'Flatten to 2D');
  el.v_map.append(
    el.legend = h('div.legend'),
    el.ctrl = h('div.ctrl', {},
      h('label', {}, 'Big picture', h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: String(set('detail')), 'aria-label': 'Level of detail', oninput: (e) => { map3d.setDetail(+e.target.value); setting('detail', +e.target.value); } }), 'Every detail'),
      h('label', {}, 'Colour by', el.colorBy = h('select', { onchange: (e) => { setting('colorBy', e.target.value); map3d.setColorBy(e.target.value); legend(); } }, h('option', { value: 'type' }, 'Kind of idea'), h('option', { value: 'source' }, 'Source'))),
      el.flat, h('button', { onclick: () => { select(null); map3d.home(); } }, icon('home'), 'Whole map')),
    el.empty = h('div.empty', {}, h('h1', {}, 'Drop in some PDFs and see what connects them'), h('p.mute', {}, 'Strata takes each document apart into claims, definitions, evidence and open questions, then looks for links between them. Two or more on related topics work best.'),
      h('div.row.wrap', {}, h('button.pri', { onclick: async () => importDocs(await pickDocs()) }, icon('plus'), 'Add documents'), h('button', { onclick: () => go('library') }, 'Find free books'), h('button', { onclick: samples }, 'Try four sample articles')), h('p.small.mute', {}, 'Your documents and notes stay on this computer.')));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { closeMenus(); if (el.hits.hidden) select(null); el.hits.hidden = true; }
    if (S.reading && S.turn && !e.ctrlKey && !e.altKey && !e.target.closest?.('input, select, textarea, dialog') && ['PageDown', 'PageUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); S.turn(/Down|Right/.test(e.key) ? 1 : -1); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); el.search.focus(); el.search.select(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); noteDialog(); }
  });
  addEventListener('click', (e) => { if (!e.target.closest('.has-menu')) closeMenus(); if (!e.target.closest('.search')) el.hits.hidden = true; });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
  const over = h('div.drop', { hidden: true }, 'Drop to add to your map'); document.body.append(over);
  onDrop((on) => (over.hidden = !on), (files) => { over.hidden = true; importDocs(files); });
}
const closeMenus = () => document.querySelectorAll('.has-menu > .menu').forEach((m) => (m.hidden = true));
function menuButton(content, items, side = '', cls = '') {
  const m = h('div.menu' + (side ? '.' + side : ''), { hidden: true });
  const b = h('button', { class: cls, 'aria-haspopup': 'true', onclick: () => { const open = m.hidden; closeMenus(); if (!open) return; fill(m, items().map(([t, d, f]) => h('button', { onclick: () => { m.hidden = true; f(); } }, h('span', {}, t, h('span.small.mute', {}, d))))); m.hidden = false; m.querySelector('button').focus(); } }, content);
  const w = h('div.has-menu', {}, b, m); w.button = b; return w;
}
function theme() {
  const dark = set('theme') === 'dark' || (set('theme') === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; S.colors = dark ? DARK : LIGHT; map3d.setColors(S.colors); legend();
}
function legend() {
  const K = S.colors, dot = (c, t) => h('span', {}, h('b.chip', { style: { background: c } }), t), ln = (c, t, d) => h('span', {}, h(d ? 'i.dash' : 'i', { style: { borderColor: c } }), t);
  fill(el.legend, S.map.notes.length ? [set('colorBy') === 'type' ? [dot(K.types.claim, 'Claim or cause'), dot(K.types.definition, 'Definition'), dot(K.types.question, 'Open question'), dot(K.types.assumption, 'Assumption or limit'), dot(K.types.evidence, 'Evidence')] : [], ln(K.edges.bridge, 'Hidden bridge', 1), ln(K.edges.tension, 'Possible tension'), ln(K.edges.similar, 'Similar ideas')] : []);
}
function toast(msg, act, fn) { toastEl?.remove(); toastEl = h('div.toast', { role: 'status' }, msg, act && h('button', { onclick: () => { toastEl.remove(); fn(); } }, act)); document.body.append(toastEl); const t = toastEl; setTimeout(() => t.remove(), act ? 9000 : 5000); }
function busy(text, a, b, stop) { if (!text) { busyBox.hidden = true; return; } busyBox.hidden = false; fill(busyBox, h('div', {}, text), h('progress', b ? { value: a || 0, max: b } : {}), stop && h('button.bare', { onclick: stop }, 'Stop')); }
async function setting(k, v) { S.settings[k] = v; clearTimeout(setting.t); setting.t = setTimeout(() => store.kv('settings', S.settings), 300); }
function go(v) {
  S.view = v; for (const k of ['map', 'links', 'study', 'research', 'library']) { el['v_' + k].hidden = k !== v; el['tab_' + k].setAttribute('aria-selected', String(k === v)); }
  if (v === 'map') map3d.size();
  else if (v === 'library') { el.lib ||= library(el.v_library, { docs: () => S.docs, add: importDocs, open: openBook, busy, toast }); el.lib.refresh(); }
  else render(v);
}

// ---- Files ----------------------------------------------------------------------------
let worker, job = 0, running = false, again = null;
let opening = Promise.resolve(); // adding documents waits for the map to be there
const load = (...a) => { const p = openPath(...a); opening = p.catch(() => {}); return p; };
async function openPath(path, create) {
  if (importing) throw new Error('Still reading documents. Try again when that finishes.');
  // Results still being worked out belong to the map being closed: drop them.
  worker?.terminate(); worker = null; running = false; again = null; job++; busy();
  const r = await store.open(path, create), kv = Object.fromEntries(Object.entries(r.kv).map(([k, v]) => { try { return [k, JSON.parse(v)]; } catch { return [k, null]; } }));
  forget(); Object.assign(S, { path: r.path, docs: r.docs.map((d) => JSON.parse(d)), map: kv.map || EMPTY, vecs: kv.vecs || {}, marks: kv.marks || {}, overrides: kv.overrides || {}, cards: kv.cards || {}, pages: kv.pages || {}, settings: kv.settings || S.settings, hidden: new Set(), sel: null, deck: null });
  el.name.button.replaceChildren(r.path.split(/[\\/]/).pop().replace(/\.strata$/, ''), icon('down'));
  el.colorBy.value = set('colorBy'); map3d.colorBy = set('colorBy'); map3d.detail = set('detail'); el.ctrl.querySelector('input').value = set('detail');
  theme(); applyMap(); select(null); map3d.home();
  const inMap = new Set(S.map.notes.map((n) => n.doc)); // closed before the last rebuild finished?
  if (S.docs.some((d) => d.sentences.length && !inMap.has(d.id)) || [...inMap].some((d) => !docOf(d))) rebuild();
}
let importing = false;
const guard = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(String(e?.message || e)); } };
const newMap = guard(async () => { const p = await pickMap('new'); if (p) await load(p, true); });
const openMap = guard(async () => { const p = await pickMap('open'); if (p) await load(p, false); });
const saveCopy = guard(async () => { const p = await pickMap('save'); if (p) { await store.saveAs(p); await load(p, false); toast('Saved. You are now working in the copy.'); } });
const save = guard(async (name, label, fn) => { if (!S.map.notes.length) return toast('Add a document first, then export.'); const text = fn === jsonl || fn === graphml ? fn(S.map, S.docs, S.marks) : fn(visibleMap(), S.docs); const p = await exportText(name, label, text); if (p) toast(`Exported ${p.split(/[\\/]/).pop()}`); });
/** The map without links the user rejected. */
const visibleMap = () => ({ ...S.map, similar: S.map.similar.filter(kept), bridges: S.map.bridges.filter(kept), gaps: S.map.gaps });

const samples = guard(async () => {
  const names = ['Sleep and memory', 'Exercise and the brain', 'Stress and sleep', 'Food and attention'];
  await importDocs(names.map((n) => ({ name: n + '.pdf', read: async () => new Uint8Array(await (await fetch(`/samples/${encodeURIComponent(n)}.pdf`)).arrayBuffer()) })));
});

async function importDocs(files) {
  if (!files.length) return;
  await opening;
  if (importing) return toast('Still reading the last batch. Add these when it finishes.');
  importing = true; let added = 0; const problems = [];
  for (const [i, f] of files.entries()) {
    const ext = f.name.split('.').pop().toLowerCase(), pre = files.length > 1 ? `${i + 1} of ${files.length}: ` : '';
    if (!['pdf', 'txt', 'md'].includes(ext)) { problems.push(`${f.name} is not a PDF, TXT or MD file.`); continue; }
    try {
      busy(pre + short(f.name, 34));
      const bytes = await f.read(); if (!bytes.length) { problems.push(`${f.name} is empty.`); continue; }
      const id = 'd' + digest(bytes);
      if (docOf(id)) { if (f.book) { docOf(id).book = f.book; await store.doc(docOf(id)); } else problems.push(`${f.name} is already on the map.`); continue; }
      const d = ext === 'pdf' ? await readPdf(bytes, f.name, (a, b, p) => busy(`${p} ${pre}${short(f.name, 26)}`, a, b)) : extractText(new TextDecoder().decode(bytes), f.name);
      if (!d.sentences.length) { problems.push(`${f.name} has no readable text.`); continue; }
      const doc = { id, kind: ext === 'pdf' ? 'pdf' : 'text', name: f.name, ...d, ...(f.title && { title: f.title }), ...(f.book && { book: f.book }) };
      if (ext === 'pdf') await store.pdf(id, bytes);
      await store.doc(doc); S.docs.push(doc); added++;
      if (d.unread) problems.push(`${f.name}: ${plural(d.unread, 'page')} had no readable text.`);
    } catch (e) { problems.push(e?.name === 'PasswordException' ? `${f.name} is password protected. Remove the password and add it again.` : e?.name === 'InvalidPDFException' ? `${f.name} is damaged or not really a PDF.` : `${f.name} could not be read. ${e?.message || e}`); }
  }
  importing = false; busy(); sources();
  if (problems.length) toast(problems.slice(0, 3).join(' ') + (problems.length > 3 ? ` And ${problems.length - 3} more.` : ''));
  if (added) rebuild({ announce: !problems.length });
}
const digest = (b) => { let a = 0x811c9dc5, c = b.length; const step = Math.max(1, Math.floor(b.length / 200000)); for (let i = 0; i < b.length; i += step) { a = Math.imul(a ^ b[i], 0x01000193); c = Math.imul(c ^ b[i], 0x5bd1e995) + 1; } return (a >>> 0).toString(36) + (c >>> 0).toString(36); };

// ---- Engine --------------------------------------------------------------------------------
function rebuild(opt = {}) {
  if (running) { again = opt; return; }
  running = true; const id = ++job, before = new Set([...S.map.similar.filter((s) => s.cross), ...S.map.bridges].map((x) => x.key));
  worker ||= new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
  const done = () => { running = false; busy(); if (again) { const a = again; again = null; rebuild(a); } };
  worker.onerror = (e) => { toast('The connection finder stopped: ' + (e.message || 'unknown error')); worker = null; done(); };
  worker.onmessage = async ({ data }) => {
    if (data.id !== id) return;
    if (data.progress) return busy(data.progress, data.a, data.b);
    if (data.error) { console.error(data.error); toast('Could not finish the map: ' + data.error.split('\n')[0]); return done(); }
    S.map = data.map; S.vecs = data.vecs; applyMap();
    if (data.warn) toast('The meaning model could not start, so links use shared words only. ' + data.warn);
    try { await store.kv('map', S.map); await store.kv('vecs', S.vecs); } catch (e) { toast('The map could not be saved: ' + e); }
    done();
    const fresh = [...S.map.bridges, ...S.map.similar.filter((s) => s.cross)].filter((x) => !before.has(x.key));
    if (opt.note) { const n = S.map.notes.find((x) => x.doc === 'mine' && x.text === opt.note); if (n) { go('map'); select(n.id); const k = fresh.filter((l) => l.a === n.id || l.b === n.id).length; toast(k ? `Your note connects to ${plural(k, 'other idea')}.` : 'Note added. No close matches yet.'); } }
    else if (opt.announce && fresh.length) toast(`Found ${plural(fresh.length, 'new connection')}.`, 'Review', () => go('links'));
  };
  busy('Taking documents apart');
  worker.postMessage({ id, docs: S.docs.filter((d) => d.sentences.length), vecs: S.vecs, overrides: S.overrides, positions: S.map.positions, meaning: set('meaning'), base: new URL('/', location.href).href });
}

function applyMap() {
  const m = S.map; N = new Map(m.notes.map((n) => [n.id, n])); C = new Map(m.concepts.map((c) => [c.id, c])); T = new Map(m.themes.map((t) => [t.id, t]));
  S.deck = null; map3d.setMap(m, Object.fromEntries(S.docs.map((d) => [d.id, colorOf(d.id)]))); edges();
  el.empty.hidden = S.docs.length > 0; el.ctrl.hidden = !S.docs.length; sources(); legend();
  if (S.sel && !(S.sel.startsWith('d:') ? docOf(S.sel.slice(2)) : nameOf(S.sel))) select(null); else info();
  el.lib?.refresh(); if (S.view !== 'map' && S.view !== 'library') render(S.view);
}
function edges() {
  const m = S.map, E = [];
  for (const c of m.concepts) if (c.theme) E.push({ a: c.id, b: c.theme, kind: 'tree' });
  for (const n of m.notes) n.concepts.forEach((c, i) => E.push({ a: n.id, b: c, kind: 'tree', quiet: i > 0 }));
  for (const r of m.related) E.push({ a: r.a, b: r.b, kind: 'tree', quiet: true });
  for (const [a, b] of m.within) E.push({ a, b, kind: 'within', quiet: true });
  let k = 0; for (const s of m.similar) if (kept(s)) E.push({ a: s.a, b: s.b, kind: s.kind, quiet: S.marks[s.key] !== 'yes' && (!s.cross || k++ > 34) });
  m.bridges.filter(kept).forEach((b, i) => E.push({ a: b.a, b: b.b, via: b.via, kind: 'bridge', quiet: i > 11 && S.marks[b.key] !== 'yes' }));
  map3d.setEdges(E);
  el.tab_links.querySelector('.count').textContent = connections().length || '';
}

// ---- Sources ----------------------------------------------------------------------------------
function sources() {
  const count = new Map(); for (const n of S.map.notes) count.set(n.doc, (count.get(n.doc) || 0) + 1);
  fill(el.list, S.docs.filter((d) => d.sentences.length).map((d) => {
    const hid = S.hidden.has(d.id);
    return h('div.doc' + (hid ? '.hid' : ''), {}, h('b.chip', { style: { background: colorOf(d.id) } }),
      h('div', {}, h('button.t', { title: d.title, onclick: () => select('d:' + d.id) }, d.title), h('span.small.mute', { style: { display: 'block' } }, d.kind === 'pdf' ? `${plural(d.pageCount, 'page')}, ` : '', count.has(d.id) ? plural(count.get(d.id), 'idea') : 'waiting', d.scanned ? ', scanned' : '')),
      h('div.acts', {}, h('button.bare', { title: hid ? 'Show on map' : 'Hide from map', 'aria-label': (hid ? 'Show ' : 'Hide ') + d.title, onclick: () => { hid ? S.hidden.delete(d.id) : S.hidden.add(d.id); map3d.setHidden(S.hidden); sources(); } }, icon(hid ? 'off' : 'eye')),
        h('button.bare', { title: 'Remove', 'aria-label': 'Remove ' + d.title, onclick: () => removeDoc(d) }, icon('trash'))));
  }));
}
async function removeDoc(d) {
  const ok = await ask(`Remove “${short(d.title, 70)}”?`, d.kind === 'notes' ? 'All of your own notes will be deleted from this map. This cannot be undone.' : 'Its ideas and links leave the map. The original file on your computer is not touched.', 'Remove');
  if (!ok) return;
  S.docs = S.docs.filter((x) => x !== d); S.hidden.delete(d.id); await store.delDoc(d.id); select(null);
  if (S.docs.length) rebuild(); else { S.map = EMPTY; S.vecs = {}; applyMap(); store.kv('map', EMPTY); store.kv('vecs', {}); }
}
function ask(title, text, yes) { return new Promise((ok) => { const d = h('dialog', { onclose: () => { d.remove(); ok(d.returnValue === 'yes'); } }, h('h2', {}, title), h('p', { style: { margin: '10px 0 20px' } }, text), h('form.row', { method: 'dialog' }, h('button.pri', { value: 'yes' }, yes), h('button', { value: 'no' }, 'Cancel'))); document.body.append(d); d.showModal(); }); }

function noteDialog(i = null) {
  const mine = docOf('mine'), old = i == null ? '' : mine.sentences[i].text;
  const ta = h('textarea', { placeholder: 'One idea per note connects best.', 'aria-label': 'Note text' }); ta.value = old;
  const done = async () => {
    const text = ta.value.replace(/\s+/g, ' ').trim(); if (!text) return ta.focus();
    let m = docOf('mine'); if (!m) { m = { id: 'mine', kind: 'notes', title: 'My notes', name: '', sentences: [], outline: [], refs: [], pageCount: 1 }; S.docs.push(m); }
    if (m.sentences.some((s, k) => s.text === text && k !== i)) { toast('You already have that note.'); return; }
    const uid = 'n' + Date.now().toString(36);
    if (i == null) m.sentences.push({ text, page: 1, rects: [], section: '', para: uid, src: uid }); else m.sentences[i] = { ...m.sentences[i], text };
    d.close(); await store.doc(m); sources(); el.empty.hidden = true; rebuild({ note: text });
  };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) done(); });
  const d = h('dialog', { onclose: () => d.remove() }, h('h2', { style: { marginBottom: '12px' } }, i == null ? 'Write a note' : 'Edit note'), ta, h('div.row', { style: { marginTop: '14px' } }, h('button.pri', { onclick: done }, i == null ? 'Add to map' : 'Save note'), h('button', { onclick: () => d.close() }, 'Cancel'), h('span.small.mute', {}, 'Ctrl+Enter'))); document.body.append(d); d.showModal(); ta.focus();
}
function settings() {
  const chk = (k, t, s, after) => h('label', {}, t, h('input', { type: 'checkbox', checked: set(k), onchange: (e) => { setting(k, e.target.checked); after?.(); } }), h('span.small.mute', {}, s));
  const d = h('dialog', { onclose: () => d.remove() }, h('h2', {}, 'Settings'), h('div.set', {},
    chk('meaning', 'Match by meaning', 'A small model inside the app finds ideas that agree in different words. Turn it off to match on shared words only.', () => S.docs.length && rebuild()),
    h('label', {}, 'Appearance', (() => { const s = h('select', { onchange: (e) => { setting('theme', e.target.value); theme(); } }, h('option', { value: 'system' }, 'Match Windows'), h('option', { value: 'light' }, 'Light'), h('option', { value: 'dark' }, 'Dark')); s.value = set('theme'); return s; })())),
    h('p.small.mute', { style: { marginBottom: '16px', overflowWrap: 'anywhere' } }, `Your map is stored in ${S.path}. Strata has no account and never sends your documents or notes anywhere. Only the Library tab uses the internet, when you search or download. Version 0.2.0.`), h('button.pri', { onclick: () => d.close() }, 'Done')); document.body.append(d); d.showModal();
}

// ---- Details -----------------------------------------------------------------------------------
function select(id, { fly = true } = {}) { S.sel = id; S.reading = null; map3d.select(id && !id.startsWith('d:') ? id : null, { fly }); info(); }
function openInfo(id) { select(id); }
const srcLine = (n) => { const d = docOf(n.doc); return d ? `${short(d.title, 64)}${d.kind === 'pdf' ? `, page ${n.page}` : ''}` : ''; };
const noteLink = (n, why, col) => h('button.lk', { onclick: () => openInfo(n.id) }, h('span.quote', {}, short(n.text, 170)), h('span.why', { style: col ? { color: col } : {} }, why));
const pills = (ids) => h('div.pills', {}, ids.map((c) => h('button', { onclick: () => openInfo(c) }, nameOf(c))));
const sec = (t, ...k) => h('div.sec', {}, h('h3', {}, t), ...k);

function info() {
  const a = el.info; if (S.reading) return; a.classList.remove('wide');
  if (!S.sel) { a.hidden = true; setTimeout(() => map3d.size()); return; }
  a.hidden = false; setTimeout(() => map3d.size());
  const bar = (t) => h('div.bar', {}, t, h('button.bare', { 'aria-label': 'Close details', onclick: () => select(null) }, icon('x')));
  const body = h('div.body'), id = S.sel;
  if (id.startsWith('d:')) return docInfo(docOf(id.slice(2)), bar, body);
  const n = N.get(id), c = C.get(id), t = T.get(id);
  if (n) {
    const d = docOf(n.doc), type = h('select', { 'aria-label': 'Kind of idea', onchange: (e) => { S.overrides[n.id] = { type: e.target.value }; store.kv('overrides', S.overrides); rebuild(); } }, TYPES.map((x) => h('option', { value: x }, LABEL[x]))); type.value = n.type;
    fill(a, bar(h('span.tag', {}, h('b.chip', { style: { background: S.colors.types[n.type] } }), type)), body);
    const links = S.map.similar.filter((s) => (s.a === id || s.b === id) && kept(s)), inner = S.map.within.filter((w) => w[0] === id || w[1] === id);
    const inv = { supports: 'Supported by', 'example of': 'Has example', 'contrasts with': 'Contrasted by', 'leads to': 'Follows from' }, fwd = { supports: 'Supports', 'example of': 'Example of', 'contrasts with': 'Contrasts with', 'leads to': 'Leads to' };
    fill(body, h('p.big', {}, n.text), h('p.small.mute', { style: { margin: '10px 0' } }, srcLine(n), n.section ? `, in “${short(n.section, 50)}”` : ''),
      h('div.row', {}, d.kind === 'notes' ? [h('button', { onclick: () => noteDialog(n.s) }, icon('pen'), 'Edit'), h('button', { onclick: async () => { if (!(await ask('Delete this note?', 'This cannot be undone.', 'Delete note'))) return; d.sentences.splice(n.s, 1); if (d.sentences.length) await store.doc(d); else { S.docs = S.docs.filter((x) => x !== d); await store.delDoc(d.id); } select(null); if (S.docs.length) rebuild(); else { S.map = EMPTY; applyMap(); store.kv('map', EMPTY); } } }, icon('trash'), 'Delete')] : h('button', { onclick: () => read(n.doc, n.s) }, 'See it in the source')),
      n.concepts.length ? sec('About', h('div', { style: { height: '8px' } }), pills(n.concepts)) : null,
      links.length ? sec('Connected ideas', h('div.links', {}, links.map((s) => { const o = N.get(s.a === id ? s.b : s.a); return noteLink(o, `${s.kind === 'tension' ? 'Possible tension: ' : ''}${s.why}. ${srcLine(o)}`, s.kind === 'tension' ? 'var(--red)' : ''); }))) : null,
      inner.length ? sec('In the same argument', h('div.links', {}, inner.map((w) => noteLink(N.get(w[0] === id ? w[1] : w[0]), w[0] === id ? fwd[w[2]] : inv[w[2]])))) : null);
  } else if (c) {
    fill(a, bar(h('span.tag', {}, h('b.chip', { style: { background: S.colors.concept } }), 'Concept')), body);
    const about = S.map.notes.filter((x) => x.concepts.includes(id)).sort((x, y) => y.score - x.score), rel = S.map.related.filter((r) => r.a === id || r.b === id).slice(0, 12), br = S.map.bridges.filter((b) => (b.a === id || b.b === id || b.via === id) && kept(b));
    fill(body, h('p.big.c', {}, cap(c.label)), h('p.small.mute', { style: { marginTop: '6px' } }, `Mentioned ${plural(c.count, 'time')} in ${plural(c.docs.length, 'source')}`),
      br.length ? sec('Hidden bridges', h('div.links', {}, br.map((b) => h('button.lk', { onclick: () => { S.filter = 'bridge'; go('links'); setTimeout(() => document.getElementById(b.key)?.scrollIntoView({ block: 'center' })); } }, `${nameOf(b.a)} and ${nameOf(b.b)}`, h('span.why', {}, `through ${nameOf(b.via)}`))))) : null,
      rel.length ? sec('Appears with', h('div', { style: { height: '8px' } }), pills(rel.map((r) => (r.a === id ? r.b : r.a)))) : null,
      about.length ? sec('Ideas about it', h('div.links', {}, about.slice(0, 25).map((x) => noteLink(x, `${LABEL[x.type]}. ${srcLine(x)}`)))) : null);
  } else if (t) {
    fill(a, bar(h('span.tag', {}, h('b.chip', { style: { background: S.colors.theme } }), 'Theme')), body);
    fill(body, h('p.big.c', {}, cap(t.label)), h('p.small.mute', { style: { marginTop: '6px' } }, `Drawn from ${plural(t.docs.length, 'source')}`), sec('Concepts', h('div', { style: { height: '8px' } }), pills(t.concepts)),
      sec('Main ideas', h('div.links', {}, S.map.notes.filter((x) => x.theme === id).sort((x, y) => y.score - x.score).slice(0, 15).map((x) => noteLink(x, `${LABEL[x.type]}. ${srcLine(x)}`)))));
  }
}
/** The reverse-engineered document: from one line down to every idea. */
function docInfo(d, bar, body) {
  const a = el.info; fill(a, bar(h('span.tag', {}, h('b.chip', { style: { background: colorOf(d.id) } }), d.kind === 'notes' ? 'Your notes' : 'Taken apart')), body);
  const all = S.map.notes.filter((n) => n.doc === d.id).sort((x, y) => x.rank - y.rank), steps = [1, 5, 15, 40, all.length].filter((x, i, l) => x < all.length || i === l.findIndex((v) => v >= all.length)).map((x) => Math.min(x, all.length));
  const out = h('div'), lab = h('span.small.mute');
  const show = (i) => {
    const k = steps[i] || 0, pick = all.slice(0, k).sort((x, y) => x.s - y.s); lab.textContent = k === 1 ? 'The single main idea' : `${plural(k, 'idea')} of ${all.length}`;
    let last = null; fill(out, h('div.links', {}, pick.map((n) => { const head = n.section !== last && n.section; last = n.section; return [head ? h('h3', { style: { padding: '14px 8px 2px' } }, short(head, 70)) : null, noteLink(n, LABEL[n.type] + (d.kind === 'pdf' ? `, page ${n.page}` : ''))]; })));
  };
  fill(body, h('p.big.c', { style: { fontSize: '19px' } }, d.title), h('p.small.mute', { style: { margin: '6px 0 12px' } }, d.kind === 'pdf' ? `${plural(d.pageCount, 'page')}, ${plural(d.sentences.length, 'sentence')} read` : ''),
    d.kind === 'pdf' ? h('div.row', {}, h('button', { onclick: () => openBook(d.id) }, 'Open the PDF'), h('button', { onclick: guard(async () => { const p = await exportPdf(d.id, d.name); if (p) toast(`Saved ${p.split(/[\\/]/).pop()}`); }) }, 'Save a copy')) : null,
    d.kind !== 'notes' && all.length > 1 ? h('div', { style: { margin: '18px 0 4px' } }, h('label.row', {}, 'Main idea', h('input', { type: 'range', min: 0, max: steps.length - 1, step: 1, value: '1', style: { flex: 1 }, 'aria-label': 'How far to take it apart', oninput: (e) => show(+e.target.value) }), 'All ideas'), lab) : null, out);
  show(d.kind === 'notes' ? steps.length - 1 : Math.min(1, steps.length - 1));
}

/** Opens a PDF where the reader left off. */
function openBook(id) { const d = docOf(id); if (!d) return; S.sel = 'd:' + id; map3d.select(null); read(id, null, S.pages[id] || 1); }
/** Reader: the original page, with the passage marked if there is one. */
function read(docId, si, start) {
  const d = docOf(docId), s = si == null ? { page: Math.min(start, d.pageCount), rects: [] } : d?.sentences[si]; if (!s) return;
  S.reading = [docId, si]; const a = el.info; a.hidden = false; a.classList.add('wide');
  let p = s.page; const body = h('div.body'), sheet = h('div.sheet'), at = h('input', { type: 'text', inputMode: 'numeric', 'aria-label': 'Page number', onchange: () => { const q = parseInt(at.value, 10); if (q >= 1 && q <= d.pageCount) p = q; draw(); } });
  const back = () => { S.reading = null; info(); };
  const draw = async () => { at.value = String(p); body.scrollTop = 0; S.pages[d.id] = p; clearTimeout(S.pageT); S.pageT = setTimeout(() => store.kv('pages', S.pages), 400); try { await drawPage(sheet, d.id, p, body.clientWidth - 36, s.rects); } catch (e) { fill(sheet, h('p', { style: { padding: '20px', color: '#222' } }, 'This page could not be shown. ' + (e?.message || e))); } };
  const turn = (k) => { const q = p + k; if (q < 1 || q > d.pageCount) return; p = q; draw(); }; S.turn = d.kind === 'pdf' ? turn : null;
  fill(a, h('div.bar', {}, h('button.bare', { onclick: back }, icon('left'), 'Back'), d.kind === 'pdf' ? h('div.row', {}, h('button.bare', { 'aria-label': 'Previous page', onclick: () => turn(-1) }, icon('left')), h('label.small.row.pageno', {}, at, `of ${d.pageCount.toLocaleString()}`), h('button.bare', { 'aria-label': 'Next page', onclick: () => turn(1) }, icon('right'))) : null, h('button.bare', { 'aria-label': 'Close details', onclick: () => select(null) }, icon('x'))), body);
  if (d.kind === 'pdf') { fill(body, h('p.small.mute', { style: { marginBottom: '10px' } }, d.title), sheet); setTimeout(() => { map3d.size(); draw(); }); }
  else { const ps = new Map(); d.sentences.forEach((x, i) => (ps.get(x.para) || ps.set(x.para, []).get(x.para)).push(h(i === si ? 'mark' : 'span', {}, x.text + ' '))); fill(body, h('h2', { style: { marginBottom: '14px' } }, d.title), h('div.full.quote', {}, [...ps.values()].map((k) => h('p', {}, k)))); setTimeout(() => { map3d.size(); body.querySelector('mark')?.scrollIntoView({ block: 'center' }); }); }
}

// ---- Search -----------------------------------------------------------------------------------------
function search() {
  const q = el.search.value.toLowerCase().trim().split(/\s+/).filter(Boolean); if (!q.length) { el.hits.hidden = true; return; }
  const ok = (s) => { const t = s.toLowerCase(); return q.every((w) => t.includes(w)); }, pick = (id) => () => { el.hits.hidden = true; go('map'); select(id); };
  const cs = S.map.concepts.filter((c) => ok(c.label)).slice(0, 6), ns = S.map.notes.filter((n) => ok(n.text)).sort((a, b) => b.score - a.score).slice(0, 14);
  el.hits.style.width = '420px'; el.hits.hidden = false;
  fill(el.hits, cs.length + ns.length ? [cs.map((c) => h('button', { onclick: pick(c.id) }, h('span', {}, h('b', {}, c.label), h('span.small.mute', {}, `Concept in ${plural(c.docs.length, 'source')}`)))), ns.map((n) => h('button', { onclick: pick(n.id) }, h('span', {}, h('span.quote', {}, short(n.text, 120)), h('span.small.mute', {}, srcLine(n)))))] : h('p.small.mute', { style: { padding: '8px 10px', margin: 0 } }, 'Nothing on the map matches that.'));
}

// ---- Lists --------------------------------------------------------------------------------------------
function connections() {
  const b = S.map.bridges, t = S.map.similar.filter((s) => s.kind === 'tension' && s.cross).slice(0, 30), s = S.map.similar.filter((x) => x.kind === 'similar' && x.cross).slice(0, 80), out = [];
  for (let i = 0; i < Math.max(b.length, t.length, s.length); i++) { if (b[i]) out.push(b[i]); if (s[i]) out.push(s[i]); if (t[i]) out.push(t[i]); }
  return out.filter(kept);
}
function render(v) {
  const page = el['v_' + v];
  if (!S.map.notes.length) return fill(page, h('h2', {}, { links: 'Connections', study: 'Study', research: 'Research' }[v]), h('p.mute', { style: { margin: '8px 0 16px' } }, 'Add documents or notes and this fills itself in.'), h('button.pri', { onclick: async () => importDocs(await pickDocs()) }, icon('plus'), 'Add documents'));
  ({ links: linksView, study: studyView, research: researchView })[v](page);
}
const evidence = ([d, i]) => { const doc = docOf(d), s = doc?.sentences[i]; return s ? h('button.ev', { style: { '--c': colorOf(d) }, title: 'See it in the source', onclick: () => (doc.kind === 'notes' ? openInfo(S.map.notes.find((n) => n.doc === d && n.s === i)?.id) : read(d, i)) }, h('span.quote', {}, s.text), h('span.from', {}, short(doc.title, 60) + (doc.kind === 'pdf' ? `, page ${s.page}` : ''))) : null; };
const dash = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.innerHTML = '<path d="M0 5h30" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="6 4"/>'; s.setAttribute('viewBox', '0 0 30 10'); s.setAttribute('aria-hidden', 'true'); return s; };
function mark(l, v) { S.marks[l.key] = S.marks[l.key] === v ? undefined : v; store.kv('marks', S.marks); edges(); }
function connCard(l) {
  const box = h('article.conn', { id: l.key }), yes = S.marks[l.key] === 'yes', ev = l.kind === 'bridge' ? l.ev : [[N.get(l.a)?.doc, N.get(l.a)?.s], [N.get(l.b)?.doc, N.get(l.b)?.s]];
  const show = () => { go('map'); if (l.kind === 'bridge') { S.sel = null; info(); map3d.showPath([l.a, l.via, l.b]); } else { S.sel = null; info(); map3d.showPath([l.a, l.b]); } };
  return fill(box, h('div.head', {}, h('span.kind.k-' + l.kind, {}, KIND[l.kind]), l.kind === 'bridge' ? null : h('span', {}, l.why + '.')),
    l.kind === 'bridge' ? [h('div.chain', {}, h('button', { onclick: () => { go('map'); openInfo(l.a); } }, cap(nameOf(l.a))), dash(), h('button.via', { onclick: () => { go('map'); openInfo(l.via); } }, nameOf(l.via)), dash(), h('button', { onclick: () => { go('map'); openInfo(l.b); } }, nameOf(l.b))), h('p', {}, l.why, l.also.length ? ` They also share ${l.also.map(nameOf).join(', ')}.` : '')] : null,
    h('div.pair', {}, ev.map(evidence)),
    h('div.acts', {}, h('button' + (yes ? '.on' : ''), { 'aria-pressed': String(yes), onclick: () => { mark(l, 'yes'); box.replaceWith(connCard(l)); } }, icon('check'), yes ? 'Confirmed' : 'Confirm'), h('button', { onclick: () => { mark(l, 'no'); box.remove(); toast('Connection removed.', 'Undo', () => { mark(l, 'no'); render('links'); }); } }, icon('x'), 'Not useful'), h('button', { onclick: show }, 'Show on map')));
}
function linksView(page) {
  const all = connections(), f = S.filter, list = f === 'all' ? all : f === 'yes' ? all.filter((l) => S.marks[l.key] === 'yes') : all.filter((l) => l.kind === f), rejected = Object.values(S.marks).filter((x) => x === 'no').length;
  const chip = (k, t) => h('button' + (f === k ? '.on' : ''), { 'aria-pressed': String(f === k), onclick: () => { S.filter = k; S.more = 40; linksView(page); page.scrollTop = 0; } }, t, h('span.count', {}, k === 'all' ? all.length : k === 'yes' ? all.filter((l) => S.marks[l.key] === 'yes').length : all.filter((l) => l.kind === k).length));
  const max = S.more || 40;
  fill(page, h('h2', {}, 'Connections'), h('p.mute', { style: { margin: '6px 0 16px', maxWidth: '65ch' } }, 'Links between different sources, found by pattern matching. Treat each one as a lead and check the evidence. Your verdicts are kept and go into the AI export.'),
    h('div.pills', { style: { marginBottom: '18px' } }, chip('all', 'All'), chip('bridge', 'Hidden bridges'), chip('tension', 'Possible tensions'), chip('similar', 'Similar ideas'), chip('yes', 'Confirmed'), rejected ? h('button.bare', { onclick: () => { for (const k in S.marks) if (S.marks[k] === 'no') delete S.marks[k]; store.kv('marks', S.marks); edges(); linksView(page); } }, `Bring back ${rejected} removed`) : null),
    list.length ? list.slice(0, max).map(connCard) : h('p.mute', {}, f === 'yes' ? 'Connections you confirm are collected here.' : S.docs.length < 2 ? 'Add a second source to find links between them.' : 'None found yet. More sources on nearby topics will help.'), list.length > max ? h('button', { onclick: () => { S.more = max + 40; const y = page.scrollTop; linksView(page); page.scrollTop = y; } }, 'Show more') : null);
}
const noteItem = (n) => h('button.ev', { style: { '--c': colorOf(n.doc) }, onclick: () => openInfo(n.id) }, h('span.quote', {}, n.text), h('span.from', {}, `${LABEL[n.type]}. ${srcLine(n)}`));

function studyView(page) {
  if (S.deck) return practice(page);
  const m = visibleMap(), topics = studyPoints(m), cards = flashcards(m), now = Date.now(), due = cards.filter((c) => !(S.cards[c.id]?.due > now)), start = (l) => () => { S.deck = { list: l.slice(0, 20), i: 0, open: false, good: 0 }; practice(page); page.scrollTop = 0; };
  fill(page, h('h2', {}, 'Study'), h('div.row.wrap', { style: { margin: '14px 0 4px' } }, cards.length ? h('button.pri', { onclick: start(due.length ? due : cards) }, `Practise ${Math.min(20, due.length || cards.length)} cards`) : null, h('span.mute', {}, cards.length ? `${due.length} of ${cards.length} due. Cards you know come back later.` : 'Not enough material for flashcards yet.')),
    h('div.sec', {}, h('h3', {}, 'Suggested order'), h('p.small.mute', {}, 'Concepts that others lean on come first.'), h('div.steps', {}, m.order.slice(0, 14).map((c, i) => [i ? icon('right') : null, h('button', { onclick: () => openInfo(c) }, nameOf(c))]))),
    topics.map((t) => h('div.sec', {}, h('h2', { style: { fontSize: '18px' } }, cap(t.theme.label)), h('ul.plain', {}, t.notes.map((n) => h('li', {}, noteItem(n)))))));
}
function practice(page) {
  const D = S.deck, c = D.list[D.i], end = () => { S.deck = null; studyView(page); };
  if (!c) return fill(page, h('h2', {}, 'Done'), h('p', { style: { margin: '8px 0 16px' } }, `You knew ${D.good} of ${D.list.length}.`), h('button.pri', { onclick: end }, 'Back to study points'));
  const grade = (ok) => { const b = ok ? Math.min(6, (S.cards[c.id]?.box || 0) + 1) : 0; S.cards[c.id] = { box: b, due: Date.now() + (ok ? [0, 1, 3, 7, 16, 35, 80][b] * 864e5 : 0) }; store.kv('cards', S.cards); if (ok) D.good++; D.i++; D.open = false; practice(page); };
  const src = c.note ? N.get(c.note) : null;
  fill(page, h('div.row', { style: { marginBottom: '14px', maxWidth: '660px' } }, h('button.bare', { onclick: end }, icon('left'), 'Stop'), h('span.mute.grow', { style: { textAlign: 'right' } }, `${D.i + 1} of ${D.list.length}`)),
    h('div.card', {}, h('p.q', {}, c.q), D.open ? h('p.a', {}, c.a) : null, D.open && src ? h('p.small.mute', {}, srcLine(src)) : null),
    h('div.row', { style: { marginTop: '14px' } }, D.open ? [h('button.pri', { onclick: () => grade(true) }, 'I knew it'), h('button', { onclick: () => grade(false) }, 'Not yet'), src && docOf(src.doc)?.kind !== 'notes' ? h('button.bare', { onclick: () => read(src.doc, src.s) }, 'See it in the source') : null] : h('button.pri', { onclick: () => { D.open = true; practice(page); } }, 'Show answer')));
  page.querySelector('button.pri')?.focus({ preventScroll: true });
}
function researchView(page) {
  const r = researchLeads(visibleMap()), part = (t, sub, items) => (items.length ? h('div.sec', {}, h('h2', { style: { fontSize: '18px' } }, t), h('p.small.mute', {}, sub), h('ul.plain', {}, items.map((x) => h('li', {}, x)))) : null);
  fill(page, h('h2', {}, 'Research'), h('p.mute', { style: { margin: '6px 0', maxWidth: '65ch' } }, 'Leads your sources suggest but do not settle. Check each one before relying on it.'),
    part('Questions worth testing', 'Two ideas linked only through a third. Your sources never discuss them together.', r.hypotheses.slice(0, 10).map((b) => h('button.lk', { onclick: () => { S.filter = 'bridge'; go('links'); setTimeout(() => document.getElementById(b.key)?.scrollIntoView({ block: 'center' })); } }, b.text))),
    part('Where sources may disagree', 'Similar statements that point different ways.', r.tensions.slice(0, 8).map((t) => h('div', {}, h('p.k-tension.small', { style: { margin: '8px 0 4px' } }, t.why), h('div.pair', {}, noteItem(N.get(t.a)), noteItem(N.get(t.b)))))),
    part('Open questions the authors raise', 'Sentences that say something is unknown or needs more work.', r.open.map(noteItem)), part('Thin spots on your map', 'Themes close in meaning with few links between them.', r.gaps.map((g) => h('p', { style: { margin: '4px 0' } }, g.text))),
    part('Limits the authors admit', '', r.limits.map(noteItem)), part('References your sources share', 'Often the key papers in a field.', r.cites.flatMap((c) => c.refs.map((q) => h('div.ev', {}, h('span.quote', {}, q), h('span.from', {}, `${short(docOf(c.a)?.title || '', 45)} and ${short(docOf(c.b)?.title || '', 45)}`))))));
}

shell(); go('map');
load(null, false).catch((e) => { theme(); applyMap(); toast('Your last map could not be opened. ' + e); });
if (!native) Object.assign(window, { S, importDocs, map3d });
