// The Library tab: search No Man's Library, download a book as a PDF, read it, put it on the map.
import { h, fill, icon } from './dom.js';
import { books as net } from './platform.js';

const OL = { en: 'eng', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', pt: 'por', ru: 'rus', nl: 'dut', pl: 'pol', ro: 'rum', hu: 'hun', cs: 'cze', el: 'gre', sv: 'swe', fi: 'fin', da: 'dan', no: 'nor', la: 'lat', eo: 'epo', ca: 'cat', zh: 'chi', ja: 'jpn', ar: 'ara', ko: 'kor' };
const FROM = { f: 'Free textbook lists', db: 'dbooks.org', pg: 'Project Gutenberg', ia: 'Internet Archive' };
const TOPICS = ['Biology', 'Psychology', 'Philosophy', 'History', 'Mathematics', 'Economics', 'Physics', 'Machine Learning', 'Novels'];
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const lang = (c) => { try { return names.of(c); } catch { return c; } };
const fold = (s) => (/^[\x00-\x7f]*$/.test(s) ? s : s.normalize('NFD').replace(/\p{M}/gu, '')).toLowerCase();

let all = null, loading = null;
async function catalog() {
  const z = await (await fetch('/library/books.json.gz')).blob();
  // Some servers unpack .gz themselves, so look before unpacking.
  const head = new Uint8Array(await z.slice(0, 2).arrayBuffer());
  const text = head[0] === 0x1f && head[1] === 0x8b ? new Response(z.stream().pipeThrough(new DecompressionStream('gzip'))).text() : z.text();
  all = JSON.parse(await text).books.map(book);
}
const book = ([kind, id, title, author, l, topic, year, pages]) => ({ kind, id, title, author, l, topic, year, pages, key: kind + ':' + id, ft: fold(title), hay: fold(`${title} ${author} ${topic}`) });

function typeset(text, info) {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./book.worker.js', import.meta.url), { type: 'module' }), end = (f, x) => { w.terminate(); f(x); };
    w.onerror = (e) => end(no, new Error(e.message || 'The book could not be made into a PDF.'));
    w.onmessage = ({ data }) => (data.error ? end(no, new Error(data.error)) : end(ok, data.pdf));
    w.postMessage({ text, info, base: new URL('/', location.href).href });
  });
}
const fileName = (t) => t.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110) + '.pdf';

/** app: { docs(), add(files), open(id), busy(text, a, b, stop), toast(msg) } */
export function library(page, app) {
  let found = [], shown = 0, run = 0, working = false;
  const q = h('input', { type: 'search', placeholder: 'Title, author or topic', 'aria-label': 'Search books', oninput: () => { clearTimeout(q.t); q.t = setTimeout(search, 120); } });
  const lg = h('select', { 'aria-label': 'Language', onchange: () => search() }, h('option', { value: '' }, 'All languages'));
  const list = h('div.books'), count = h('p.small.mute', { role: 'status' }), more = h('button', { hidden: true, onclick: () => next() }, 'Show more'), online = h('div.online');
  fill(page, h('h2', {}, "No Man's Library"), h('p.mute', { style: { margin: '6px 0 16px', maxWidth: '65ch' } }, 'Free books from community lists, dbooks.org, Project Gutenberg and the Internet Archive. A download joins your map as a PDF and opens in the reader.'),
    h('form.row.wrap', { onsubmit: (e) => { e.preventDefault(); clearTimeout(q.t); search(); if (q.value.trim().length > 2) ask(); } }, h('div.search.find', {}, icon('search'), q), lg, h('button.pri', {}, 'Search')),
    h('div.pills', { style: { margin: '12px 0' } }, TOPICS.map((t) => h('button', { onclick: () => { q.value = t; search(); } }, t))),
    count, list, h('div', { style: { margin: '14px 0' } }, more), online,
    h('p.small.mute', { style: { marginTop: '22px', maxWidth: '65ch' } }, 'Typing searches a list inside the app. Pressing Search also asks Open Library, and a download contacts the site that holds the book. Your documents and notes are never sent. Each book keeps its own licence.'));

  const have = (b) => app.docs().find((d) => d.book === b.key);
  function row(b) {
    const d = have(b);
    const btn = h('button', { 'aria-label': `${d ? 'Open' : 'Download'} ${b.title}`, disabled: !d && working, onclick: () => (d ? app.open(d.id) : get(b)) }, d ? 'Open' : [icon('out'), 'PDF']);
    const r = h('div.book', {}, h('div', {}, h('b', { dir: 'auto' }, b.title), h('span.small.mute', { dir: 'auto' }, [b.author, b.topic, b.year || '', b.pages ? `${b.pages} pages` : '', b.l && b.l !== 'en' ? lang(b.l) : ''].filter(Boolean).join(' · ')), h('span.small.mute', {}, FROM[b.kind] + (b.kind === 'pg' ? ', typeset by Strata' : b.kind === 'ia' ? ', scanned book' : ''))), btn);
    r.book = b; return r;
  }
  const refresh = () => { for (const r of page.querySelectorAll('.book')) r.replaceWith(row(r.book)); };

  function search() {
    run++; online.replaceChildren(); if (!all) return;
    const s = fold(q.value.trim()), words = s.split(/\s+/).filter(Boolean), novels = s === 'novels';
    const base = all.filter((b) => (novels ? b.kind === 'pg' && b.topic === 'Novels' : words.every((w) => b.hay.includes(w))));
    const n = new Map(); for (const b of base) n.set(b.l, (n.get(b.l) || 0) + 1);
    const v = lg.value; if (v && !n.has(v)) n.set(v, 0);
    fill(lg, h('option', { value: '' }, 'All languages'), [...n].sort((a, b) => b[1] - a[1]).map(([c, k]) => h('option', { value: c }, `${lang(c)} (${k.toLocaleString()})`))); lg.value = v;
    const home = navigator.language.split('-')[0];
    const rank = (b) => (b.ft === s ? 0 : b.ft.startsWith(s) ? 1 : b.ft.includes(s) ? 2 : words.every((w) => b.ft.includes(w)) ? 3 : 4) * 4 + (b.l === 'en' ? 0 : b.l.startsWith(home) ? 1 : 2);
    found = base.filter((b) => !v || b.l === v).map((b) => [rank(b), b]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    count.textContent = found.length ? `${found.length.toLocaleString()} ${found.length === 1 ? 'book' : 'books'}` : 'Nothing in the built-in list matches. Press Search to ask Open Library too.';
    shown = 0; list.replaceChildren(); next();
  }
  function next() { list.append(...found.slice(shown, shown + 30).map(row)); shown = Math.min(found.length, shown + 30); more.hidden = shown >= found.length; }

  async function ask(at = 1) {
    const mine = run, head = () => h('h3', { style: { marginTop: '20px' } }, 'From Open Library');
    if (at === 1) fill(online, head(), h('p.small.mute', { role: 'status' }, 'Asking Open Library…'));
    try {
      const r = await net.search(q.value.trim(), OL[lg.value] || '', at); if (mine !== run) return;
      if (at === 1) fill(online, head());
      online.querySelector('button.next')?.remove();
      online.append(...r.books.map((b) => row(book(b))));
      if (at === 1 && !r.books.length) online.append(h('p.small.mute', {}, 'No book there that is free to download.'));
      if (r.more) online.append(h('button.next', { style: { marginTop: '12px' }, onclick: () => ask(at + 1) }, 'Show more from Open Library'));
    } catch (e) { if (mine === run) fill(online, h('p.small.mute', { role: 'status', style: { marginTop: '16px' } }, 'Open Library: ' + (e?.message || e))); }
  }

  async function get(b) {
    if (working) return; working = true; refresh();
    const label = b.title.length > 34 ? b.title.slice(0, 33) + '…' : b.title;
    try {
      let bytes = await net.get(b.kind, b.id, (stop, a, t) => app.busy(`Downloading ${label}` + (a ? ` (${(a / 1048576).toFixed(1)} MB)` : ''), a, t, stop));
      if (b.kind === 'pg') { app.busy(`Typesetting ${label}`); bytes = await typeset(new TextDecoder().decode(bytes), { title: b.title, author: b.author, source: `Typeset by Strata from Project Gutenberg ebook ${b.id}, www.gutenberg.org/ebooks/${b.id}` }); }
      app.busy();
      await app.add([{ name: fileName(b.title), title: b.title, book: b.key, read: async () => bytes }]);
      const d = have(b); if (d) app.open(d.id);
    } catch (e) { app.busy(); const m = String(e?.message || e); if (m !== 'Stopped.') app.toast(`${label}: ${m}`); }
    working = false; refresh();
  }

  if (all) search();
  else { count.textContent = 'Opening the list…'; loading ||= catalog(); loading.then(search, (e) => { loading = null; count.textContent = 'The book list could not be opened. ' + e; }); }
  setTimeout(() => q.focus());
  return { refresh };
}
