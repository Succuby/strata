import { readFile, readdir } from 'node:fs/promises';
import * as ort from 'onnxruntime-web/wasm';
import { load } from './dump.mjs';
import { buildMap } from '../src/engine/index.js';
import { Embedder } from '../src/engine/embed.js';
const filter = process.argv[2] || 'plos';
const docs = [];
for (const f of await readdir('test/papers')) if (f.includes(filter) || filter === 'all') { const d = await load('test/papers/' + f); docs.push({ id: f.slice(5, 12), ...d }); }
const emb = process.argv.includes('--words') ? null : await Embedder.create(ort, new Uint8Array(await readFile('public/models/minilm.onnx')), await readFile('public/models/vocab.txt', 'utf8'));
const t = Date.now(), m = await buildMap(docs, { embedder: emb });
const T = Object.fromEntries(docs.map((d) => [d.id, d])), N = Object.fromEntries(m.notes.map((n) => [n.id, n]));
console.log(`${docs.length} docs, ${m.notes.length} notes, ${m.concepts.length} concepts, ${Date.now() - t}ms`);
console.log('\nTHEMES'); for (const t of m.themes) console.log(' ', t.label, '|', t.docs.length, 'docs |', t.concepts.slice(0, 9).map((c) => c.slice(2)).join(', '));
console.log('\nCONCEPTS', m.concepts.slice(0, 50).map((c) => `${c.label}(${c.docs.length})`).join(', '));
console.log('\nBRIDGES'); for (const b of m.bridges.slice(0, 10)) { console.log(` ${b.score} ${b.a.slice(2)} --[${b.via.slice(2)}]-- ${b.b.slice(2)}`); for (const [d, i] of b.ev) console.log(`      ${d}: ${T[d].sentences[i].text.slice(0, 170)}`); }
for (const k of ['similar', 'tension']) { console.log('\n' + k.toUpperCase()); for (const s of m.similar.filter((x) => x.kind === k && x.cross).slice(0, 8)) console.log(` ${s.score} ${s.why}\n      ${N[s.a].doc}: ${N[s.a].text.slice(0, 170)}\n      ${N[s.b].doc}: ${N[s.b].text.slice(0, 170)}`); }
const T2 = Object.fromEntries(m.themes.map((t) => [t.id, t.label]));
console.log('\nGAPS'); for (const g of m.gaps) console.log(' ', T2[g.a], '<>', T2[g.b], g.near, g.links);
console.log('\nCITES', m.cites.map((c) => `${c.a}-${c.b}:${c.n}`).join(' '));
console.log('\nORDER', m.order.slice(0, 15).map((c) => c.slice(2)).join(' > '));
const cnt = {}; for (const n of m.notes) cnt[n.type] = (cnt[n.type] || 0) + 1; console.log('\nTYPES', cnt);
console.log('\nCORE'); for (const n of m.notes.filter((n) => n.core)) console.log(` ${n.doc} [${n.type}] ${n.text.slice(0, 190)}`);
for (const ty of ['definition', 'question', 'cause']) { console.log('\n' + ty); for (const n of m.notes.filter((n) => n.type === ty).slice(0, 7)) console.log('  ', n.text.slice(0, 170)); }
