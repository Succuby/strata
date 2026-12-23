// Gives height a meaning: themes on top, then concepts, ideas, and evidence below.
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force-3d';

export const LAYERS = { theme: 170, concept: 85, idea: 0, evidence: -80 };
export const layerOf = (n) => (['evidence', 'example', 'method', 'assumption'].includes(n.type) ? 'evidence' : 'idea');

/** Returns { id: [x, y, z] }. Known positions seed the next run so the map keeps its shape. */
export function layout(map, prev = {}) {
  const pos = {};
  const R = 60 + 26 * Math.sqrt(map.concepts.length);
  const old = (id) => prev[id] && { x: prev[id][0], y: prev[id][2] };
  const T = map.themes.map((t, i) => {
    const seen = t.concepts.map(old).filter(Boolean), a = (i / map.themes.length) * Math.PI * 2;
    const from = seen.length ? { x: avg(seen, 'x'), y: avg(seen, 'y') } : { x: Math.cos(a) * R * 0.5, y: Math.sin(a) * R * 0.5 };
    return { id: t.id, theme: 1, r: 26, ...from };
  });
  const tById = new Map(T.map((t) => [t.id, t]));
  const C = map.concepts.map((c, i) => {
    const t = tById.get(c.theme) || { x: 0, y: 0 }, a = i * 2.39996;
    return { id: c.id, r: 7 + 9 * c.weight, ...(old(c.id) || { x: t.x + Math.cos(a) * 40, y: t.y + Math.sin(a) * 40 }) };
  });
  const L = [];
  for (const c of map.concepts) if (c.theme) L.push({ source: c.id, target: c.theme, s: 0.5, d: 30 });
  for (const e of map.related) L.push({ source: e.a, target: e.b, s: Math.min(0.3, 0.08 * e.w), d: 40 });
  run([...T, ...C], L, (s) => s.force('charge', forceManyBody().strength((n) => (n.theme ? -520 : -90)).distanceMax(320)).force('hit', forceCollide((n) => n.r).strength(0.8)), 260);
  for (const n of T) pos[n.id] = [n.x, LAYERS.theme, n.y];
  for (const n of C) pos[n.id] = [n.x, LAYERS.concept, n.y];

  const where = new Map([...T, ...C].map((n) => [n.id, n]));
  for (const layer of ['idea', 'evidence']) {
    const list = map.notes.filter((n) => layerOf(n) === layer).map((n, i) => {
      const cs = n.concepts.map((c) => where.get(c)).filter(Boolean).slice(0, 3);
      const home = cs.length ? { x: (cs[0].x * 2 + avg(cs, 'x')) / 3, y: (cs[0].y * 2 + avg(cs, 'y')) / 3 } : n.theme && where.get(n.theme) ? where.get(n.theme) : { x: Math.cos(i) * R * 1.1, y: Math.sin(i) * R * 1.1 };
      const a = i * 2.39996, o = old(n.id);
      return { id: n.id, r: 4.2 + 4 * n.score, hx: home.x, hy: home.y, x: o ? o.x : home.x + Math.cos(a) * 12, y: o ? o.y : home.y + Math.sin(a) * 12 };
    });
    run(list, [], (s) => s.force('x', forceX((n) => n.hx).strength(0.12)).force('y', forceY((n) => n.hy).strength(0.12)).force('hit', forceCollide((n) => n.r).strength(0.9)), 140);
    for (const n of list) pos[n.id] = [n.x, LAYERS[layer], n.y];
  }
  for (const k in pos) pos[k] = pos[k].map((v) => Math.round(v * 10) / 10);
  return pos;
}

const avg = (a, k) => a.reduce((s, p) => s + p[k], 0) / a.length;
function run(nodes, links, setup, ticks) {
  if (!nodes.length) return;
  const s = forceSimulation(nodes, 2).stop().force('mx', forceX(0).strength(0.015)).force('my', forceY(0).strength(0.015));
  if (links.length) s.force('link', forceLink(links).id((n) => n.id).strength((l) => l.s).distance((l) => l.d));
  setup(s);
  s.tick(ticks);
}
