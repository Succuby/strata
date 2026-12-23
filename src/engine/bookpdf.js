// Typesets a plain-text book (Project Gutenberg's format) as a real PDF with selectable text.
import fontkit from '@pdf-lib/fontkit';

const HEAD = /^(chapter|book|part|act|scene|canto|section|letter|volume|stave|preface|foreword|introduction|prologue|epilogue|contents|appendix|conclusion)\b/i;
/** Plain text -> [{ kind: 'head' | 'para' | 'lines', text | lines }] */
export function parseBook(raw) {
  let t = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const a = t.match(/^\*\*\* ?START OF.*?\*\*\*\s*$/ms), b = t.search(/^\*\*\* ?END OF/m);
  t = t.slice(a ? a.index + a[0].length : 0, b > 0 ? b : undefined);
  const out = [];
  for (const block of t.replace(/\[Illustration[^\]]*\]/g, '').replace(/_([^_\n][^_]*)_/g, '$1').replace(/(\S)--(?=\S)/g, '$1\u2014').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim()); if (!lines.length) continue;
    const text = lines.map((l) => l.trim()).join(' ').replace(/\s+/g, ' ');
    if (/^[\s*.\-–—=_]+$/.test(text)) continue;
    const caps = /\p{Lu}{3}/u.test(text) && !/\p{Ll}/u.test(text);
    if (lines.length <= 3 && text.length <= 90 && (caps || (HEAD.test(text) && (text.length < 40 || !/[a-z,;]$/.test(text))))) out.push({ kind: 'head', text });
    else if (lines.length > 1 && (lines.slice(0, -1).every((l) => l.trim().length < 56) || lines.every((l) => /^ {2,}/.test(l)))) { const cut = Math.min(...lines.map((l) => l.match(/^ */)[0].length)); out.push({ kind: 'lines', lines: lines.map((l) => l.slice(cut)) }); }
    else out.push({ kind: 'para', text });
  }
  return out;
}

const deflate = async (d) => new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const hex4 = (n) => n.toString(16).padStart(4, '0');
const utf16 = (s) => [...Array(s.length).keys()].map((i) => hex4(s.charCodeAt(i))).join('');

function face(bytes) {
  const f = fontkit.create(bytes), k = 1000 / f.unitsPerEm, seen = new Map(), used = new Map();
  const glyph = (ch) => { let g = seen.get(ch); if (!g) { const cp = ch.codePointAt(0), x = f.glyphForCodePoint(cp); g = { id: x.id, w: x.advanceWidth * k }; seen.set(ch, g); if (g.id) used.set(g.id, { w: g.w, ch }); } return g; };
  return { f, k, bytes, used, glyph, width: (s) => { let w = 0; for (const c of s) w += glyph(c).w; return w / 1000; }, hex: (s) => { let o = ''; for (const c of s) o += hex4(glyph(c).id); return o; } };
}

/** fonts: { regular, bold } as Uint8Array (TrueType). Returns the PDF's bytes. */
export async function makeBook(raw, { title, author = '', source = '' }, fonts) {
  const W = 432, H = 648, M = 54, wide = W - 2 * M, R = face(fonts.regular), B = face(fonts.bold), blocks = parseBook(raw);
  let all = 0, miss = 0; for (const b of blocks.slice(0, 4000)) for (const c of b.text || b.lines.join('')) if (c.trim()) { all++; if (!R.glyph(c).id) miss++; }
  if (!all) throw new Error('This book has no text.');
  if (miss / all > 0.1) throw new Error('This book uses letters that Strata cannot print.');
  const wrap = (F, s, size, w) => { const out = []; let line = '', lw = 0; const sp = F.width(' ') * size; for (const word of s.split(' ')) { const ww = F.width(word) * size; if (line && lw + sp + ww > w) { out.push(line); line = word; lw = ww; } else { lw += (line ? sp : 0) + ww; line = line ? line + ' ' + word : word; } } if (line) out.push(line); return out; };
  const pages = []; let ops, y;
  const page = () => { ops = []; pages.push(ops); y = H - M; };
  const put = (F, s, size, x, yy) => ops.push(`BT /${F === B ? 'B' : 'R'} ${size} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td <${F.hex(s)}> Tj ET`);
  const lines = (F, ls, size, lead) => { for (const [l, dx] of ls) { if (y - lead < M) page(); y -= lead; put(F, l, size, M + dx, y); } };
  page(); y = H * 0.66;
  lines(B, wrap(B, title, 20, wide).map((l) => [l, 0]), 20, 26); y -= 10;
  if (author) lines(R, wrap(R, author, 12, wide).map((l) => [l, 0]), 12, 17);
  if (source) { y = Math.min(y, M + 40); lines(R, wrap(R, source, 8.5, wide).map((l) => [l, 0]), 8.5, 12); }
  page();
  for (const b of blocks) {
    if (b.kind === 'head') { const ls = wrap(B, b.text, 14, wide); if (y < H - M) y -= 14; if (y - ls.length * 19 - 50 < M) page(); lines(B, ls.map((l) => [l, 0]), 14, 19); y -= 7; }
    else if (b.kind === 'para') { lines(R, wrap(R, b.text, 10.5, wide).map((l) => [l, 0]), 10.5, 14.5); y -= 7; }
    else { lines(R, b.lines.flatMap((l) => { const ind = 14 + Math.min(60, l.match(/^ */)[0].length * 3); return wrap(R, l.trim(), 10.5, wide - ind).map((x, i) => [x, ind + (i ? 12 : 0)]); }), 10.5, 14); y -= 7; }
  }
  pages.forEach((p, i) => { if (!i) return; ops = p; const s = String(i + 1); put(R, s, 8.5, (W - R.width(s) * 8.5) / 2, M / 2); });

  const te = new TextEncoder(), parts = [], at = []; let len = 0;
  const w = (x) => { const u = typeof x === 'string' ? te.encode(x) : x; parts.push(u); len += u.length; };
  const obj = (n, body, stream) => { at[n] = len; w(`${n} 0 obj\n`); if (stream) { w(`<<${body}/Length ${stream.length}>>\nstream\n`); w(stream); w('\nendstream'); } else w(body); w('\nendobj\n'); };
  w('%PDF-1.7\n%\u00e9\u00e9\n');
  const P0 = 14; // 1 catalog, 2 tree, 3 info, 4-8 regular, 9-13 bold, then pages
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</R 4 0 R/B 9 0 R>>>>/Kids[${pages.map((_, i) => `${P0 + i * 2} 0 R`).join(' ')}]>>`);
  obj(3, `<</Title<feff${utf16(title)}>/Author<feff${utf16(author)}>/Producer(Strata)>>`);
  for (const [n, F, name] of [[4, R, 'StrataBook'], [9, B, 'StrataBook-Bold']]) {
    const g = [...F.used].sort((a, b) => a[0] - b[0]), x = (v) => Math.round(v * F.k);
    obj(n, `<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${n + 1} 0 R]/ToUnicode ${n + 4} 0 R>>`);
    obj(n + 1, `<</Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${n + 2} 0 R/CIDToGIDMap/Identity/DW 600/W[${g.map(([id, u]) => `${id}[${Math.round(u.w)}]`).join('')}]>>`);
    obj(n + 2, `<</Type/FontDescriptor/FontName/${name}/Flags 4/FontBBox[${[F.f.bbox.minX, F.f.bbox.minY, F.f.bbox.maxX, F.f.bbox.maxY].map(x).join(' ')}]/ItalicAngle 0/Ascent ${x(F.f.ascent)}/Descent ${x(F.f.descent)}/CapHeight ${x(F.f.capHeight || F.f.ascent)}/StemV ${F === B ? 140 : 80}/FontFile2 ${n + 3} 0 R>>`);
    obj(n + 3, `/Filter/FlateDecode/Length1 ${F.bytes.length}`, await deflate(F.bytes));
    let cm = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n';
    for (let i = 0; i < g.length; i += 100) { const c = g.slice(i, i + 100); cm += `${c.length} beginbfchar\n${c.map(([id, u]) => `<${hex4(id)}> <${utf16(u.ch)}>`).join('\n')}\nendbfchar\n`; }
    obj(n + 4, '/Filter/FlateDecode', await deflate(te.encode(cm + 'endcmap end end')));
  }
  for (const [i, p] of pages.entries()) { obj(P0 + i * 2, `<</Type/Page/Parent 2 0 R/Contents ${P0 + i * 2 + 1} 0 R>>`); obj(P0 + i * 2 + 1, '/Filter/FlateDecode', await deflate(te.encode(p.join('\n')))); }
  const n = P0 + pages.length * 2, xref = len;
  w(`xref\n0 ${n}\n0000000000 65535 f \n` + Array.from({ length: n - 1 }, (_, i) => `${String(at[i + 1]).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<</Size ${n}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const u of parts) { out.set(u, o); o += u.length; } return out;
}
