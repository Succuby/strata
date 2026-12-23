// Small DOM builder. Text always goes in as text, never as HTML, because it comes from PDFs.
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v), Object.entries(v).forEach(([p, x]) => p.startsWith('--') && el.style.setProperty(p, x));
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
export function add(el, kids) { for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k); return el; }
export const fill = (el, ...kids) => { el.replaceChildren(); return add(el, kids); };

const P = {
  plus: 'M12 5v14M5 12h14', pen: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3', eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  off: 'M3 3l18 18M10 6.2A11 11 0 0112 6c6 0 10 6 10 6a18 18 0 01-3.2 3.6M6 7.7A18 18 0 002 12s4 6 10 6a10 10 0 004-.8', x: 'M6 6l12 12M18 6L6 18', trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 104 0 2 2 0 10-4 0M6 17a2 2 0 104 0 2 2 0 10-4 0', out: 'M12 4v11M8 11l4 4 4-4M5 19h14', check: 'M5 12l5 5 9-10',
  left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6', home: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', down: 'M7 10l5 5 5-5',
};
export function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[n]); s.append(p);
  return s;
}
