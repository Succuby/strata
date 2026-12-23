// Drives the real program through WebView2's debugging port: import, connect, restart, reload.
// Usage: node test/app.mjs path\to\strata.exe
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
const exe = process.argv[2], PORT = 9333, wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function start() {
  const p = spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` } });
  let t; for (let i = 0; i < 80 && !t; i++) { await wait(250); t = (await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page'); }
  assert.ok(t, 'window opened');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const calls = new Map(), errors = [], urls = [];
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) calls.get(m.id)(m); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || '')); if (m.method === 'Network.requestWillBeSent') urls.push(m.params.request.url); };
  const send = (method, params = {}) => new Promise((r) => { calls.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (e) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description); return r.result.result.value; };
  const until = async (e, what, ms = 45000) => { const t0 = Date.now(); while (!(await js('return !!(' + e + ')'))) { if (Date.now() - t0 > ms) throw new Error('Timed out: ' + what + ' ' + errors.join('\n') + '\nSCREEN: ' + (await js('return document.body.innerText.slice(0,500)'))); await wait(200); } };
  await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
  await until("document.querySelector('nav')", 'interface');
  const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o });
  return { mouse, js, until, errors, urls, shot: async (f) => writeFile(f, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')), stop: async () => { p.kill(); await wait(1200); } };
}
const click = (t) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(t)})&&b.offsetParent).click();`;
let a = await start();
console.log('isolated threads:', await a.js('return crossOriginIsolated'));
await a.js(click('Try four')); // right away, while the map is still opening
await a.until("+document.querySelector('[role=tab]:nth-child(2) .count').textContent > 5 && document.querySelector('.busy').hidden", 'samples connected');
await a.shot('test/papers/app-map.png');
if (process.argv[3]) { // native file path, as a drop would deliver it
  await a.js(`await window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'noop',payload:null}).catch(()=>{});`);
  const n = await a.js(`const b=await window.__TAURI_INTERNALS__.invoke('file_read',{path:${JSON.stringify(process.argv[3])}}); return b.byteLength`); assert.ok(n > 1000); console.log('native file read:', n);
}
if (process.argv[4]) { // a scanned PDF, dropped onto the window
  const n = await a.js("return document.querySelectorAll('.doc').length");
  await a.js(`await window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'tauri://drag-drop',payload:{paths:[${JSON.stringify(process.argv[4])}],position:{x:300,y:300}}})`);
  await a.until(`document.querySelectorAll('.doc').length > ${n} && document.body.innerText.includes('scanned') && document.querySelector('.busy').hidden`, 'scan read after drop'); console.log('dropped scan read');
}
await a.js(click('Write a note') + "document.querySelector('dialog textarea').value='I forget things when I stay up too late.';" + click('Add to map'));
await a.until("document.querySelector('aside.info .big')?.textContent.startsWith('I forget') && document.querySelectorAll('aside.info .lk').length", 'note linked');
await a.js(click('Connections')); const count = await a.js("return document.querySelector('[role=tab]:nth-child(2) .count').textContent");
await a.js("document.querySelector('.conn .ev').click()"); await a.until("document.querySelector('.sheet canvas') && document.querySelector('.sheet .mark')", 'source page with highlight');
await a.js("document.querySelector('.conn .acts button').click()"); await wait(400); await a.shot('test/papers/app-links.png');
await a.js(click('Study')); await a.until("document.querySelectorAll('.view:not([hidden]) .ev').length > 5", 'study points');
await a.js(click('Research')); await a.until("document.querySelectorAll('.view:not([hidden]) .ev').length > 3", 'research leads');
await wait(1500);
const refused = await a.js("return window.__TAURI_INTERNALS__.invoke('file_read',{path:'C:/Windows/win.ini'}).then(()=>false,()=>true)"); assert.ok(refused, 'only documents can be read');
const outside = a.urls.filter((u) => !/^(https?:\/\/(tauri|ipc|asset)\.localhost|data:|blob:|devtools:|about:)/.test(u));
console.log('page errors:', a.errors, '\nrequests leaving the app:', outside); assert.equal(outside.length, 0);
await a.stop();
a = await start(); // everything must still be there
await a.until(`document.querySelector('[role=tab]:nth-child(2) .count').textContent === ${JSON.stringify(count)}`, 'map restored', 15000);
await a.js(click('Connections')); assert.ok(await a.js("return !!document.querySelector('.conn .on')"), 'verdict restored');
await a.js("document.querySelector('.conn .ev').click()"); await a.until("document.querySelector('.sheet canvas')", 'stored PDF opens after restart');
console.log('after restart:', await a.js("return document.querySelectorAll('.doc').length + ' sources, ' + document.querySelector('[role=tab]:nth-child(2) .count').textContent + ' connections'"), a.errors);
// Real mouse input on the map: drag turns it, full detail and 2D still draw.
await a.js(click('Map')); await wait(1500);
const labels = () => a.js("return [...document.querySelectorAll('.lb.theme')].filter(x=>x.style.display!=='none').map(x=>x.textContent+x.style.transform).join('|')");
const l0 = await labels(); await a.mouse('mousePressed', 700, 640); for (let i = 1; i <= 10; i++) { await a.mouse('mouseMoved', 700 + i * 18, 640); await wait(16); } await a.mouse('mouseReleased', 880, 640); await wait(600);
const l1 = await labels(); assert.ok(l0 && l0 !== l1, 'dragging turns the map');
await a.js("const r=document.querySelector('.ctrl input[type=range]'); r.value='1'; r.dispatchEvent(new Event('input'))"); await wait(400); await a.shot('test/papers/app-full.png');
await a.js(click('Flatten to 2D')); await wait(1500); await a.shot('test/papers/app-flat.png'); console.log('mouse, full detail and 2D ok');
// The library, against the real sites.
await a.js(click('Library')); await a.until("document.querySelectorAll('.book').length > 20", 'book list');
const find = (t) => a.js("const i=document.querySelector('[aria-label=\"Search books\"]'); i.value=" + JSON.stringify(t) + "; i.dispatchEvent(new Event('input'))");
await find('pride and prejudice'); await a.until("document.querySelector('.book b')?.textContent === 'Pride and Prejudice'", 'search result');
await a.shot('test/papers/app-library.png');
await a.js("document.querySelector('.book button').click()"); await a.until("document.querySelector('.sheet canvas') && parseInt(document.querySelector('.pageno')?.innerText.replace(/^of /,'')) > 100", 'book opens in the reader', 120000);
await a.js("const i=document.querySelector('.pageno input'); i.value='12'; i.dispatchEvent(new Event('change')); i.blur()"); await wait(1200);
await a.js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'PageDown',bubbles:true}))"); await wait(1500);
assert.equal(await a.js("return document.querySelector('.pageno input').value"), '13'); await a.shot('test/papers/app-reader.png');
await a.until("document.querySelector('.busy').hidden", 'book on the map', 120000); assert.ok(await a.js("return document.querySelector('.book button').textContent === 'Open' && !document.querySelector('aside.info').hidden && document.querySelector('.pageno input').value === '13'"), 'the reader stays open while the map updates');
console.log('downloaded, typeset, read:', await a.js("return document.querySelector('.pageno').innerText + ' ' + [...document.querySelectorAll('.doc')].pop().innerText.replace(/\\n/g,' ')"));
const get = (kind, id) => a.js(`const T=window.__TAURI_INTERNALS__,t=Date.now();return T.invoke('book_get',{kind:'${kind}',id:'${id}',on:'__CHANNEL__:'+T.transformCallback(()=>{})}).then((b)=>'ok '+(b.byteLength/1048576).toFixed(1)+' MB '+(Date.now()-t)+' ms',(e)=>'failed: '+e)`);
assert.match(await get('f', 'http://evil.example/x.pdf'), /^failed: This book is not/); assert.match(await get('db', '../../x'), /^failed: This book is not/);
const { books } = JSON.parse(gunzipSync(await readFile('public/library/books.json.gz'))), tally = {};
for (const kind of ['f', 'db']) { const l = books.filter((b) => b[0] === kind); for (let i = 0; i < 6; i++) { const b = l[Math.floor((i + 0.5) * l.length / 6)], r = await get(kind, b[1]); (tally[kind] ||= []).push(r.startsWith('ok')); console.log(' ', kind, b[2].slice(0, 50), '|', r); } }
await find('walden thoreau'); await wait(300); await a.js("document.querySelector('.view:not([hidden]) form').requestSubmit()"); await a.until("document.querySelectorAll('.online .book').length", 'Open Library results', 60000);
const ia = await a.js("return document.querySelector('.online .book').book.id"); const r = await get('ia', ia); console.log('  ia', ia.slice(0, 60), '|', r); assert.match(r, /^ok/);
for (const k in tally) assert.ok(tally[k].filter(Boolean).length >= 3, 'most ' + k + ' downloads work'); await a.shot('test/papers/app-online.png');
// Saving must never destroy a file that is not a map.
const dir = await mkdtemp(join(tmpdir(), 'strata-app-')), essay = join(dir, 'essay.strata'), copy = join(dir, 'copy.strata'), empty = join(dir, 'empty.strata');
await writeFile(essay, 'my essay, not a map');
const call = (cmd, args) => a.js(`return window.__TAURI_INTERNALS__.invoke('${cmd}',${JSON.stringify(args)}).then((r)=>'ok '+(r?r.docs.length:''),(e)=>'refused: '+e)`);
for (const [c, x] of [['map_save_as', { path: essay }], ['map_open', { path: essay, create: true }], ['map_open', { path: essay, create: false }]]) assert.match(await call(c, x), /^refused: That file is not a Strata map/);
assert.equal(await readFile(essay, 'utf8'), 'my essay, not a map');
assert.match(await call('map_save_as', { path: copy }), /^ok/); assert.match(await call('map_open', { path: copy, create: true }), /^refused: That map is open/);
assert.match(await call('map_open', { path: empty, create: true }), /^ok 0/); const n = await call('map_open', { path: copy, create: false }); assert.match(n, /^ok [1-9]/); console.log('safe saving ok, copy holds', n.slice(3), 'sources');
assert.equal(a.errors.length, 0, a.errors.join());
await a.stop(); await rm(dir, { recursive: true, force: true }); console.log('APP TEST PASSED');
