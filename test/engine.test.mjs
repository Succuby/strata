import test from 'node:test';
import assert from 'node:assert/strict';
import { sentenceRanges, singular, stem } from '../src/engine/text.js';
import { assemble, extractText } from '../src/engine/pdf.js';
import { classify, findAcronyms } from '../src/engine/notes.js';
import { buildMap } from '../src/engine/index.js';
import { layout, LAYERS } from '../src/engine/layout.js';
import { flashcards, jsonl, graphml, studyMarkdown, researchMarkdown } from '../src/engine/outputs.js';

const split = (t) => sentenceRanges(t).map(([a, z]) => t.slice(a, z));
const doc = (id, name, text) => ({ id, kind: 'text', ...extractText(text, name) });

test('sentences survive abbreviations, initials and decimals', () => {
  assert.deepEqual(split('Smith et al. found 3.5 units (Fig. 2). J. Doe agreed. Why?'), ['Smith et al. found 3.5 units (Fig. 2).', 'J. Doe agreed.', 'Why?']);
});
test('word forms join up', () => {
  assert.equal(singular('memories'), 'memory'); assert.equal(singular('hypotheses'), 'hypothesis'); assert.equal(singular('diseases'), 'disease');
  assert.equal(stem('sleeping'), stem('sleep'));
});
test('statements are typed', () => {
  assert.equal(classify('Osmosis is defined as the movement of water across a membrane.'), 'definition');
  assert.equal(classify('It remains unclear whether this holds in adults.'), 'question');
  assert.equal(classify('Our results show that the model works.'), 'claim');
  assert.equal(classify('Smoking causes lung cancer.'), 'cause');
});
test('acronyms are learned', () => { assert.equal(findAcronyms([{ text: 'During rapid eye movement (REM) sleep' }]).get('REM'), 'rapid eye movement'); });
test('hyphenated line breaks are repaired and rectangles follow the words', () => {
  const l = (text, y) => ({ text, x: 50, y, base: y + 8, w: 400, h: 11, size: 10, font: 'a' });
  const d = assemble([{ n: 1, w: 600, h: 800, lines: [l('Plants store the energy of light during photo-', 200), l('synthesis in their leaves every single day. Roots take', 212), l('up water from the soil around them all year.', 224)] }], 'x.pdf');
  assert.equal(d.sentences[0].text, 'Plants store the energy of light during photosynthesis in their leaves every single day.');
  assert.equal(d.sentences[0].rects.length, 2); assert.equal(d.sentences[1].rects[0][0], 1);
  assert.ok(d.sentences[1].rects[0][1] > 300);
});

const A = 'Magnesium deficiency triggers vascular spasm in many patients. Vascular spasm is common when magnesium deficiency lasts for months. Doctors treat magnesium deficiency with supplements and regular meals.';
const B = 'Vascular spasm is a known trigger of migraine attacks. Migraine attacks often follow vascular spasm within hours. Bright light also brings on migraine attacks in some people.';
const D = 'Volcanic basalt cools quickly near the sea floor. Volcanic basalt forms new ocean crust. Ocean crust slowly sinks under continents.';

test('finds the hidden bridge between two sources, with evidence from each', async () => {
  const m = await buildMap([doc('a', 'a', A), doc('b', 'b', B), doc('d', 'd', D)]);
  const b = m.bridges.find((x) => /magnesium.*migraine|migraine.*magnesium/.test(x.key));
  assert.ok(b, JSON.stringify(m.bridges)); assert.equal(b.via, 'c:vascular spasm');
  assert.deepEqual(b.ev.map((e) => e[0]).sort(), ['a', 'b']);
  assert.ok(!m.bridges.some((x) => (x.a + x.b).includes('basalt')), 'unrelated topics stay apart');
});
test('separate hand-written notes can form a bridge', async () => {
  const s = [A, B].flatMap((t, k) => split(t).map((text, i) => ({ text, page: 1, rects: [], section: '', para: k * 10 + i, src: `n${k}${i}` })));
  const m = await buildMap([{ id: 'mine', kind: 'notes', title: 'My notes', sentences: s, refs: [], outline: [] }]);
  assert.equal(m.notes.length, 6);
  assert.ok(m.bridges.length, 'a bridge');
  const w = await buildMap([doc('s', 's', 'Relaxation training lowers cortisol and improves sleep quality in many adults. Cats sleep most of the day in warm places.'), { id: 'mine', kind: 'notes', title: 'n', refs: [], outline: [], sentences: [{ text: 'Walking after lunch lowers cortisol and helps me concentrate.', page: 1, rects: [], section: '', para: 1, src: 'n1' }] }]);
  assert.ok(w.similar.some((s) => s.cross), 'a personal note links to a source');
});
test('no bridge is claimed when one source does discuss both', async () => {
  const m = await buildMap([doc('a', 'a', A + ' Magnesium deficiency was also linked to migraine directly.'), doc('b', 'b', B)]);
  assert.ok(!m.bridges.some((x) => /magnesium.*migraine|migraine.*magnesium/.test(x.key)));
});
test('flags possible tension', async () => {
  const m = await buildMap([doc('a', 'a', 'Daily coffee drinking improves working memory in healthy adults.'), doc('b', 'b', 'Daily coffee drinking impairs working memory in healthy adults.')]);
  assert.equal(m.similar[0]?.kind, 'tension');
  const k = await buildMap([doc('a', 'a', 'Daily coffee drinking improves deep sleep in healthy adults.'), doc('b', 'b', 'Loud traffic noise impairs deep sleep in healthy adults.')]);
  assert.ok(!k.similar.some((s) => s.kind === 'tension'), 'different causes are no disagreement');
});
test('layers, cards and exports', async () => {
  const docs = [doc('a', 'a', A), doc('b', 'b', B)], m = await buildMap(docs), p = layout(m);
  for (const c of m.concepts) assert.equal(p[c.id][1], LAYERS.concept);
  for (const v of Object.values(p)) assert.ok(v.every(Number.isFinite));
  const cards = flashcards(m); assert.ok(cards.length > 2);
  for (const c of cards) assert.ok(!c.q.toLowerCase().includes(c.a.toLowerCase()), c.q);
  const rows = jsonl(m, docs).trim().split('\n').map((l) => JSON.parse(l));
  for (const r of rows.filter((x) => x.kind === 'link')) { assert.ok(r.reason, r.relation); if (r.evidence) assert.ok(r.evidence.every((x) => x.text)); }
  assert.match(graphml(m, docs), /<\/graphml>/);
  assert.match(studyMarkdown(m, docs), /Study guide/); assert.match(researchMarkdown(m, docs), /Hidden bridges/);
});
test('empty and tiny maps do not break', async () => {
  for (const docs of [[], [doc('a', 'a', 'One short note here.')]]) { const m = await buildMap(docs); layout(m); studyMarkdown(m, docs); researchMarkdown(m, docs); jsonl(m, docs); }
});

test('a plain-text book becomes a PDF that reads back in order', async () => {
  const { makeBook } = await import('../src/engine/bookpdf.js'), { readFile } = await import('node:fs/promises');
  const font = async (f) => new Uint8Array(await readFile(`node_modules/dejavu-fonts-ttf/ttf/${f}`));
  const raw = 'Header to drop\n*** START OF THE PROJECT GUTENBERG EBOOK X ***\n\nCHAPTER I.\n\nThe naïve reader opened the book,\nand it was a _good_ one that went on for quite a while longer than expected.\n\nRoses are red\n  violets are blue\n\n*** END OF THE PROJECT GUTENBERG EBOOK X ***\nLicence to drop';
  const pdf = await makeBook(raw, { title: 'Tëst', author: 'A. Writer' }, { regular: await font('DejaVuSerifCondensed.ttf'), bold: await font('DejaVuSerifCondensed-Bold.ttf') });
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await lib.getDocument({ data: pdf, verbosity: 0 }).promise;
  assert.equal((await doc.getMetadata()).info.Title, 'Tëst');
  const text = (await (await doc.getPage(2)).getTextContent()).items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');
  assert.match(text, /^CHAPTER I\. The naïve reader opened the book, and it was a good one .* Roses are red violets are blue/);
  assert.doesNotMatch(text, /drop/);
});
