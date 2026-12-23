// Collects the licences of everything shipped inside the app.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
let out = 'Strata includes the following third-party software.\n\nall-MiniLM-L6-v2 (sentence-transformers; ONNX conversion by Xenova), Apache-2.0\nTesseract English language data, Apache-2.0\n';
for (const [p, v] of Object.entries(lock.packages)) {
  if (!p || v.dev || v.optional) continue;
  const files = await readdir(p).catch(() => []), f = files.find((x) => /^(licen[cs]e|copying)/i.test(x));
  out += `\n${'='.repeat(70)}\n${p.replace(/^.*node_modules\//, '')} ${v.version} (${v.license || 'see text'})\n\n${f ? (await readFile(`${p}/${f}`, 'utf8').catch(() => '')).trim() : ''}\n`;
}
const m = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', 'src-tauri/Cargo.toml'], { maxBuffer: 1e9 }));
out += `\n${'='.repeat(70)}\nRust packages\n\n` + m.packages.filter((p) => p.source).map((p) => `${p.name} ${p.version} (${p.license || 'see package'}) ${p.repository || ''}`).join('\n') + '\n';
await writeFile('THIRD-PARTY-NOTICES.txt', out);
