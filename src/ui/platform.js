// Talks to the native side. In a plain browser (development only) it keeps things in memory.
import { invoke, Channel } from '@tauri-apps/api/core';
export const native = '__TAURI_INTERNALS__' in window;

const mem = { docs: new Map(), kv: {}, pdf: new Map() };
// Writes run one after another, so an older save can never land on top of a newer one.
let tail = Promise.resolve();
const inTurn = (cmd, a, o) => { const p = tail.then(() => invoke(cmd, a, o)); tail = p.catch(() => {}); return p; };
export const store = native ? {
  open: (path = null, create = false) => inTurn('map_open', { path, create }),
  saveAs: (path) => inTurn('map_save_as', { path }),
  kv: (k, v) => inTurn('kv_set', { k, v: JSON.stringify(v) }),
  doc: (d) => inTurn('doc_set', { id: d.id, v: JSON.stringify(d) }),
  delDoc: (id) => inTurn('doc_del', { id }),
  pdf: (id, bytes) => inTurn('pdf_set', bytes, { headers: { 'doc-id': id } }),
  getPdf: async (id) => new Uint8Array(await invoke('pdf_get', { id })),
} : {
  open: async () => ({ path: 'Preview.strata', docs: [...mem.docs.values()], kv: mem.kv }),
  saveAs: async () => {}, kv: async (k, v) => { mem.kv[k] = JSON.stringify(v); }, doc: async (d) => { mem.docs.set(d.id, JSON.stringify(d)); },
  delDoc: async (id) => { mem.docs.delete(id); mem.pdf.delete(id); }, pdf: async (id, b) => { mem.pdf.set(id, b.slice()); }, getPdf: async (id) => mem.pdf.get(id).slice(),
};

const nameOf = (p) => p.split(/[\\/]/).pop();
const readPath = async (p) => ({ name: nameOf(p), bytes: new Uint8Array(await invoke('file_read', { path: p })) });

/** Ask for documents. Returns [{ name, read() }]. */
export async function pickDocs() {
  if (native) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const r = await open({ multiple: true, title: 'Add documents', filters: [{ name: 'Documents', extensions: ['pdf', 'txt', 'md'] }] });
    return (r || []).map((p) => ({ name: nameOf(p), read: async () => (await readPath(p)).bytes }));
  }
  return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.pdf,.txt,.md'; i.onchange = () => ok(fromFiles(i.files)); i.oncancel = () => ok([]); i.click(); });
}
const fromFiles = (fs) => [...fs].map((f) => ({ name: f.name, read: async () => new Uint8Array(await f.arrayBuffer()) }));

export async function onDrop(hover, drop) {
  if (native) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      hover(p.type === 'enter' || p.type === 'over');
      if (p.type === 'drop') drop(p.paths.map((x) => ({ name: nameOf(x), read: async () => (await readPath(x)).bytes })));
    });
  } else {
    addEventListener('dragover', (e) => { e.preventDefault(); hover(true); });
    addEventListener('dragleave', (e) => { if (!e.relatedTarget) hover(false); });
    addEventListener('drop', (e) => { e.preventDefault(); hover(false); drop(fromFiles(e.dataTransfer.files)); });
  }
}

export async function pickMap(kind) {
  if (!native) return null;
  const d = await import('@tauri-apps/plugin-dialog');
  const filters = [{ name: 'Strata map', extensions: ['strata'] }];
  return kind === 'open' ? d.open({ title: 'Open map', filters }) : d.save({ title: kind === 'new' ? 'New map' : 'Save a copy', defaultPath: kind === 'new' ? 'New map.strata' : undefined, filters });
}

/** The online library. Only its own native commands touch the network. */
export const books = {
  search: (q, lang, page) => (native ? invoke('book_search', { q, lang, page }) : Promise.reject('only works in the installed app.')),
  /** Fetch one book. on(stop, done, total) reports progress; calling stop() gives up at once. */
  get: (kind, id, on) => new Promise((ok, no) => {
    if (!native) return no('Downloads only work in the installed app.');
    const c = new Channel(), stop = () => { c.over = true; invoke('book_stop'); no('Stopped.'); };
    c.onmessage = ([a, b]) => { if (!c.over) on(stop, a, b); };
    on(stop); invoke('book_get', { kind, id, on: c }).then((b) => { c.over = true; ok(new Uint8Array(b)); }, (e) => { c.over = true; no(e); });
  }),
};

/** Save a stored PDF where the user chooses. */
export async function exportPdf(id, name) {
  if (!native) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ title: 'Save PDF', defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (path) await invoke('pdf_export', { id, path });
  return path;
}

/** Save text where the user chooses. Returns the path, or null if they cancelled. */
export async function exportText(name, label, text) {
  if (!native) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); return name; }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ title: 'Export', defaultPath: name, filters: [{ name: label, extensions: [name.split('.').pop()] }] });
  if (path) await invoke('file_write', { path, text });
  return path;
}
