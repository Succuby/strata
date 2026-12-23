// Turns No Man's Library's catalog into the two files Strata ships. Run after that catalog is rebuilt:
//   node scripts/library.mjs [path to no-mans-library]
// Only books that can end up as a PDF are kept.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import vm from 'node:vm';
const from = process.argv[2] || '../no-mans-library';
const box = { window: {}, Event: class {}, dispatchEvent() {} };
for (const f of ['catalog.js', 'gutenberg.js']) vm.runInNewContext(await readFile(`${from}/${f}`, 'utf8'), box);
const keys = JSON.parse(await readFile(`${from}/files.json`, 'utf8')), files = {}, books = [];
// [kind, id, title, author, language, topic, year, pages]
for (const b of box.window.CATALOG.items) {
  if (b.x || b.k !== 'book') continue;
  const pdf = (b.d || []).find((d) => d[0] === 'PDF' && d[2]);
  if (pdf) files[pdf[2]] = keys[pdf[2]][1]; else if (!b.b) continue;
  books.push([pdf ? 'f' : 'db', pdf ? pdf[2] : String(b.b), b.t, b.a || '', b.l, b.c?.[0] || '', +b.y || 0, +b.n || 0]);
}
// Gutenberg has no PDFs: Strata typesets its plain text. Leave out scripts the bundled font cannot print.
const noFont = /^(zh|ja|ko|he|yi|ar|fa|ur|hi|sa|bn|ta|te|th|bo|km|my|ka|am|arc|syr|gu|kn|ml|mr|ne|pa|si|iu|oj|ojw)\b/;
for (const [g, t, a, l, c] of box.window.GUTENBERG) if (!noFont.test(l)) books.push(['pg', String(g), t, a, l.split(';')[0], c[0] || '', 0, 0]);
await writeFile('public/library/books.json.gz', gzipSync(JSON.stringify({ built: box.window.CATALOG.built, books }), { level: 9 }));
await writeFile('src-tauri/library/files.json', JSON.stringify(files));
console.log(books.length, 'books,', Object.keys(files).length, 'direct PDFs');
