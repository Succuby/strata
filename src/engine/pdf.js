// Turns a PDF back into its structure: title, headings, paragraphs, captions,
// references, and sentences that remember where on the page they came from.
import { sentenceRanges, hash } from './text.js';

const KNOWN = /^(?:\d+(?:\.\d+)*\.?\s+|[IVX]+\.\s+)?(abstract|summary|introduction|background|related works?|methods?|materials and methods|methodology|experiments?|results?|results and discussion|findings|discussion|general discussion|conclusions?|conclusions? and future works?|limitations|future works?|references|bibliography|works cited|literature cited|acknowledge?ments?|appendix.*|supporting information|supplementary materials?|author contributions|funding|competing interests|data availability.*|ethics statement|key ?words)\s*:?$/i;
const REFS = /^(?:\d+\.?\s+|[IVX]+\.\s+)?(references|bibliography|works cited|literature cited)\b/i;
const SKIP = /^(?:\d+\.?\s+|[IVX]+\.\s+)?(acknowledge?ments?|supporting information|supplementary materials?|author contributions|funding|competing interests|data availability|ethics statement|key ?words|contents|table of contents|index|copyright)\b/i;
const CAPTION = /^(fig(ure)?s?|tables?|box|scheme|chart|plate|listing|algorithm)\.?\s*[A-Z]?\d+/i;

/**
 * @param pdf   an open pdf.js document
 * @param opts  { name, onProgress(done,total,phase), ocr(page) -> lines | null }
 */
export async function extractPdf(pdf, { name = 'document.pdf', onProgress = () => {}, ocr = null } = {}) {
  const pages = [];
  let scanned = 0, unread = 0;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    let lines = toLines(tc.items.filter((i) => 'str' in i), vp);
    if (lines.reduce((a, l) => a + l.text.length, 0) < 40) {
      if (ocr) onProgress(n - 1, pdf.numPages, 'Reading scanned pages');
      const got = ocr ? await ocr(page, n).catch(() => null) : null;
      if (got && got.length) { lines = got; scanned++; } else unread++;
    }
    pages.push({ n, w: vp.width, h: vp.height, lines });
    page.cleanup();
    onProgress(n, pdf.numPages, scanned ? 'Reading scanned pages' : 'Reading');
  }
  const meta = await pdf.getMetadata().catch(() => null);
  const doc = assemble(pages, name, meta?.info?.Title);
  return { ...doc, pageCount: pdf.numPages, scanned, unread };
}

/** Group text runs into lines, following the file's own reading order. */
function toLines(items, vp) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    const [a, b, c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    if (!it.str || Math.abs(b) > Math.abs(a)) { if (cur && it.hasEOL) cur.eol = true; continue; } // rotated text
    if (!it.str.trim()) { if (cur) { cur.space = true; if (it.hasEOL) cur.eol = true; } continue; }
    const [x, yb] = vp.convertToViewportPoint(e, f);
    const right = x + it.width;
    const near = cur && Math.abs(yb - cur.base) < Math.max(size, cur.size) * 0.55 && x > cur.x1 - size && x - cur.x1 < size * 2.2;
    const sup = near && size < cur.size * 0.8 && Math.abs(yb - cur.base) > size * 0.2;
    if (!near) {
      if (cur) lines.push(cur);
      cur = { x0: x, x1: right, base: yb, size, font: it.fontName, text: '', chars: 0, fonts: {} };
    }
    if (sup && /^[\d,\s–\-*†‡§]+$/.test(it.str)) { cur.x1 = Math.max(cur.x1, right); cur.space = false; continue; } // citation marks
    const gap = x - cur.x1;
    if (cur.text && (cur.space || gap > size * 0.16) && !/\s$/.test(cur.text)) cur.text += ' ';
    cur.text += it.str;
    cur.space = false;
    cur.x1 = Math.max(cur.x1, right);
    if (size > cur.size && !cur.big) { cur.size = size; cur.base = yb; }
    cur.fonts[it.fontName] = (cur.fonts[it.fontName] || 0) + it.str.length;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => ({
    text: clean(l.text), x: l.x0, y: l.base - l.size * 0.85, w: l.x1 - l.x0, h: l.size * 1.12, size: round(l.size), base: l.base,
    font: Object.entries(l.fonts).sort((p, q) => q[1] - p[1])[0]?.[0] || '',
  })).filter((l) => l.text);
}

const round = (x) => Math.round(x * 2) / 2;
const clean = (s) => s.normalize('NFKC').replace(/[\u0000-\u001f\u00ad\ufffd]/g, '').replace(/\s+/g, ' ').trim();

function mode(pairs) {
  const m = new Map();
  for (const [k, w] of pairs) m.set(k, (m.get(k) || 0) + w);
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function dropRunningHeads(pages) {
  const seen = new Map();
  const key = (l) => l.text.replace(/\d+/g, '#').toLowerCase();
  const edge = (p, l) => l.y < p.h * 0.09 || l.y + l.h > p.h * 0.91;
  for (const p of pages) for (const k of new Set(p.lines.filter((l) => edge(p, l)).map(key))) seen.set(k, (seen.get(k) || 0) + 1);
  const limit = Math.max(2, Math.min(4, pages.length * 0.3));
  for (const p of pages) p.lines = p.lines.filter((l) => !(edge(p, l) && ((pages.length > 1 && seen.get(key(l)) >= limit) || /^(page\s*)?\d{1,4}(\s*(\/|of)\s*\d+)?$/i.test(l.text))));
}

export function assemble(pages, name, metaTitle) {
  dropRunningHeads(pages);
  const all = pages.flatMap((p) => p.lines);
  const body = mode(all.map((l) => [l.size, l.text.length])) || 10;
  const bodyFont = mode(all.filter((l) => l.size === body).map((l) => [l.font, l.text.length]));

  // Lines become blocks (paragraphs, headings, captions).
  const blocks = [];
  let cur = null;
  for (const p of pages) {
    const widths = p.lines.filter((l) => l.size === body).map((l) => l.w).sort((a, b) => a - b);
    const col = widths[Math.floor(widths.length * 0.75)] || p.w * 0.7;
    let prev = null;
    for (const l of p.lines) {
      const head = isHeading(l, body, bodyFont, col);
      const gap = prev ? l.base - prev.base : 0;
      const sameSize = cur && Math.abs(l.size - cur.size) < 0.75;
      const caption = CAPTION.test(l.text) && /^(fig|table|box|scheme|chart|plate|listing|algorithm)/i.test(l.text) && (!prev || gap > l.size * 1.5 || gap < 0 || l.size < body);
      const follows = prev && gap > 0 && gap < Math.max(l.size, prev.size) * 1.75;
      const indent = follows && cur && cur.lines.length > 1 && l.x - Math.min(cur.x, prev.x) > l.size * 0.8 && l.x - Math.min(cur.x, prev.x) < l.size * 4 && /[.!?:]["'”)\]]*$/.test(prev.text);
      const short = follows && prev.w < col * 0.8 && /[.!?:]["'”)\]]*$/.test(prev.text) && /^[A-Z“"•\-–\d(]/.test(l.text) && Math.abs(prev.x - l.x) > -1 && !cur?.head;
      const bullet = /^[•●▪◦‣■–]\s*/.test(l.text) || /^\(?\d{1,2}[.)]\s+[A-Z]/.test(l.text);
      let join = cur && follows && sameSize && head === cur.head && !indent && !short && !caption && !(bullet && !head);
      if (cur?.head && head && KNOWN.test(cur.text)) join = false;
      // A paragraph that runs on into the next column or page.
      if (!join && cur && !head && !cur.head && !caption && sameSize && !(prev && follows) && !/[.!?:]["'”)\]]*$/.test(cur.text) && /^[a-z(]/.test(l.text)) join = true;
      if (join) add(cur, l, p.n);
      else {
        cur = { head, caption, size: l.size, page: p.n, x: l.x, text: '', lines: [] };
        blocks.push(cur);
        add(cur, l, p.n);
      }
      prev = l;
    }
  }

  // Paragraphs split by a figure or footnote: rejoin when the sentence clearly runs on.
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i];
    if (a.head || a.caption || a.dead || a.size !== body || /[.!?:;]["'”)\]]*$/.test(a.text) || a.text.length < 80) continue;
    for (let j = i + 1; j < Math.min(blocks.length, i + 6); j++) {
      const b = blocks[j];
      if (b.head && !b.caption) break;
      if (b.dead || b.caption || b.size !== body) continue;
      if (/^[a-z]/.test(b.text)) { for (const ln of b.lines) addRaw(a, b.text.slice(ln.from, ln.to), ln); b.dead = true; i--; }
      break;
    }
  }

  const live = blocks.filter((b) => !b.dead);
  const title = findTitle(live, metaTitle, name, body);
  return { title, ...sections(live, title) };
}

function add(b, l, page) { addRaw(b, l.text, { page, x: l.x, y: l.y, w: l.w, h: l.h }); }
function addRaw(b, text, at) {
  if (b.text) {
    if (/[a-zà-ÿ]-$/.test(b.text) && /^[a-zà-ÿ]/.test(text)) {
      b.text = b.text.slice(0, -1);
      const last = b.lines[b.lines.length - 1];
      if (last) last.to = Math.min(last.to, b.text.length);
    } else if (!/[-–/]$/.test(b.text) || /\s[-–]$/.test(b.text)) b.text += ' ';
  }
  const from = b.text.length;
  b.text += text;
  b.lines.push({ page: at.page, x: at.x, y: at.y, w: at.w, h: at.h, from, to: b.text.length });
}

function isHeading(l, body, bodyFont, col) {
  const t = l.text;
  if (t.length > 160 || t.length < 3 || !/[A-Za-z]{3}/.test(t)) return false;
  if (KNOWN.test(t)) return /^[A-Z\d]/.test(t);
  if (t.length < 5 || !/^[A-Z\d]/.test(t) || /[()].*[()]\)?$/.test(t)) return false;
  if (CAPTION.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '').length / t.length;
  if (letters < 0.6) return false;
  if (l.size >= body * 1.12) return true;
  if (l.size < body - 0.6) return false;
  const ends = /[.,;:]$/.test(t);
  if (/^\d+(\.\d+)*\.?\s+[A-Z][A-Za-z]/.test(t) && !ends && t.length < 80 && l.font !== bodyFont) return true;
  return l.font !== bodyFont && !ends && l.w < col * 0.8 && t.length < 80 && /^[A-Z\d]/.test(t) && t.split(' ').length < 11 && !/[=<>±]/.test(t) && !/,.*,/.test(t);
}

function findTitle(blocks, metaTitle, name, body) {
  const m = (metaTitle || '').trim();
  if (m.length > 12 && (m.match(/[A-Za-z]{3,}/g) || []).length > 2 && !/\d\.\.\d/.test(m) && !/^(microsoft word|untitled|doi:|pii|journal\.|layout|slide)/i.test(m) && !/\.(docx?|indd|dvi|tex|pdf|qxd)$/i.test(m)) return clean(m);
  const first = blocks.filter((b) => b.page === 1 && b.text.length > 8 && !KNOWN.test(b.text) && /[a-z]/i.test(b.text) && !/^(arxiv|open access|research article|doi|https?:)/i.test(b.text));
  const big = first.filter((b) => b.size > body * 1.15).sort((a, b) => b.size - a.size)[0];
  return clean((big || {}).text || name.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' ')).slice(0, 220);
}

/** Walk the blocks, assign sections, split sentences and set references aside. */
function sections(blocks, title) {
  const sentences = [], outline = [], refs = [];
  let section = '', mode = 'body', para = 0;
  const hasAbstract = blocks.some((b) => b.page <= 2 && /^abstract\b/i.test(b.text));
  let started = !hasAbstract;
  for (const b of blocks) {
    if (b.head) {
      const t = b.text.replace(/\s*:$/, '');
      if (REFS.test(t)) { mode = 'refs'; continue; }
      if (SKIP.test(t)) { mode = 'skip'; continue; }
      if (t === title || (!started && !/^abstract/i.test(t))) continue;
      started = true;
      if (mode === 'refs' && !/^(appendix|[A-Z]\s|[A-Z]\.\s|chapter|\d)/i.test(t)) continue;
      mode = 'body';
      section = t;
      if (!/^abstract/i.test(t) || !outline.length) outline.push({ title: t, page: b.page });
      continue;
    }
    if (!started && /^abstract\b/i.test(b.text)) { started = true; section = 'Abstract'; b.skipTo = b.text.match(/^abstract[\s.:—–-]*/i)[0].length; }
    if (mode === 'refs') { refs.push(...splitRefs(b.text)); continue; }
    if (mode === 'skip' || !started) continue;
    para++;
    for (const [a0, z] of sentenceRanges(b.text)) {
      const a = Math.max(a0, b.skipTo || 0);
      if (z - a < 12) continue;
      const text = b.text.slice(a, z).replace(/^[•●▪◦‣■–]\s*/, '').replace(/\s?\[\d[\d,;\s–-]*\]/g, '').replace(/[‘`]{2}/g, '“').replace(/[’']{2}/g, '”');
      if (!worthKeeping(text)) continue;
      sentences.push({ text, page: pageOf(b, a), rects: rectsOf(b, a, z), section, para, ...(b.caption ? { caption: 1 } : {}) });
    }
  }
  return { sentences, outline, refs: refs.slice(0, 600) };
}

const pageOf = (b, a) => (b.lines.find((l) => a < l.to) || b.lines[0]).page;
function rectsOf(b, a, z) {
  const out = [];
  for (const l of b.lines) {
    const s = Math.max(a, l.from), e = Math.min(z, l.to), n = l.to - l.from;
    if (e <= s || !n) continue;
    out.push([l.page, ...[l.x + (l.w * (s - l.from)) / n, l.y, (l.w * (e - s)) / n, l.h].map((v) => Math.round(v * 10) / 10)]);
  }
  return out;
}

function splitRefs(t) {
  return t.split(/(?=(?:^|\s)\[\d{1,3}\]\s)|(?=(?:^|\s)\d{1,3}\.\s+[A-Z])/).map((s) => s.trim()).filter((s) => s.length > 30 && /\b(1[89]|20)\d\d\b/.test(s));
}

/** Rejects table debris, page furniture and legal boilerplate. */
export function worthKeeping(t) {
  const w = t.split(/\s+/);
  if (w.length < 5 || w.length > 90) return false;
  const alpha = (t.match(/[A-Za-zÀ-ÿ]/g) || []).length / t.length;
  if (alpha < 0.62) return false;
  if (w.filter((x) => x.length === 1 && !/^[aAI&]$/.test(x)).length / w.length > 0.22) return false;
  if (/(creative commons|all rights reserved|permission to make digital|open.access article|©|copyright:? |e-?mail:|corresponding author|received:? .*accepted|academic editor|downloaded from|competing interests|this work was supported|funders had no role|unrestricted use, distribution|supplementary (file|table|fig)|^citation:|ethics committee|informed consent|provided proper attribution|equal contribution)/i.test(t)) return false;
  return /[a-z]{2}/.test(t);
}

/** Plain text and Markdown take the same shape as a PDF, just without page positions. */
export function extractText(raw, name) {
  const lines = raw.replace(/\r/g, '').split('\n');
  const sentences = [], outline = [];
  let section = '', para = 0, buf = [], title = '';
  const flush = () => {
    const t = buf.join(' ').replace(/\s+/g, ' ').trim(); buf = [];
    if (!t) return;
    para++;
    for (const [a, z] of sentenceRanges(t)) { const s = t.slice(a, z); if (s.split(' ').length > 2) sentences.push({ text: s, page: 1, rects: [], section, para }); }
  };
  for (const l of lines) {
    const h = l.match(/^#{1,6}\s+(.*)/);
    if (h) { flush(); if (!title) title = h[1]; else { section = h[1]; outline.push({ title: section, page: 1 }); } }
    else if (!l.trim()) flush();
    else if (/^\s*[-*+]\s+/.test(l)) { flush(); buf.push(l.replace(/^\s*[-*+]\s+/, '')); flush(); }
    else buf.push(l.trim());
  }
  flush();
  return { title: title || name.replace(/\.[a-z]+$/i, ''), sentences, outline, refs: [], pageCount: 1, scanned: 0, unread: 0 };
}

export const docId = (title, n) => hash(title + '|' + n).slice(0, 8);
