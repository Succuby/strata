import { readFile, readdir } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPdf } from '../src/engine/pdf.js';
export async function load(f) {
  const data = new Uint8Array(await readFile(f));
  const pdf = await pdfjs.getDocument({ data, verbosity: 0, cMapUrl: 'node_modules/pdfjs-dist/cmaps/', standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
  return extractPdf(pdf, { name: f.split('/').pop() });
}
if (process.argv[1].endsWith('dump.mjs')) for (const f of await readdir('test/papers')) {
  const t = Date.now(), d = await load('test/papers/' + f);
  console.log(`\n=== ${f} | ${d.title} | ${d.pageCount}p ${d.sentences.length} sentences ${d.refs.length} refs ${Date.now() - t}ms`);
  console.log(d.outline.map((o) => o.title.slice(0, 50)).join(' / '));
  for (const i of [0, 1, 2, 40, 41, 42, 90, 91]) if (d.sentences[i]) console.log(`  [p${d.sentences[i].page} ${d.sentences[i].section.slice(0, 14)}]`, d.sentences[i].text.slice(0, 230));
}
