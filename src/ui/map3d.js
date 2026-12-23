// The 3D map. Height is meaning: themes, concepts, ideas, evidence.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LAYERS, layerOf } from '../engine/layout.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NAMES = { theme: 'Themes', concept: 'Concepts', idea: 'Ideas', evidence: 'Evidence' };

export class MapView {
  constructor(host, { onSelect, onHover }) {
    this.host = host; this.onSelect = onSelect; this.onHover = onHover;
    this.nodes = []; this.byId = new Map(); this.edges = []; this.visible = []; this.sel = null; this.detail = 0.45; this.flat = 0; this.flatGoal = 0; this.colorBy = 'type'; this.hidden = new Set();
    this.frame = this.frame.bind(this);
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); host.append(this.r.domElement);
    this.r.domElement.setAttribute('aria-label', '3D map of ideas. The Connections, Study and Research tabs show the same content as lists.');
    this.labels = document.createElement('div'); this.labels.className = 'labels'; host.append(this.labels); this.pool = [];
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(42, 1, 1, 8000); this.cam.position.set(380, 420, 760);
    this.ctl = new OrbitControls(this.cam, this.r.domElement); Object.assign(this.ctl, { enableDamping: !calm, dampingFactor: 0.12, maxDistance: 3500, minDistance: 40, zoomToCursor: true, maxPolarAngle: Math.PI * 0.62 }); this.ctl.target.set(0, 40, 0);
    this.ctl.addEventListener('change', () => this.kick()); this.ctl.addEventListener('start', () => { this.fly = null; });
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899a0, 2.4)); const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(200, 500, 300); this.scene.add(sun);
    this.mat = new THREE.MeshLambertMaterial(); this.geo = new THREE.SphereGeometry(1, 20, 14);
    this.lines = [1.1, 2.6].map((w) => { const m = new LineMaterial({ linewidth: w, vertexColors: true, transparent: true, depthWrite: false }); const l = new LineSegments2(new LineSegmentsGeometry(), m); l.frustumCulled = false; l.visible = false; this.scene.add(l); return l; });
    this.planes = new THREE.Group(); this.scene.add(this.planes);
    new ResizeObserver(() => this.size()).observe(host); this.size();
    this.pointer();
  }
  kick() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
  size() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.lines.forEach((l) => l.material.resolution.set(w, h)); this.kick(); }

  setColors(c) { this.colors = c; if (this.nodes.length) this.refresh(); }

  setMap(map, docColors) {
    const was = this.nodes.length ? this.radius : 0;
    this.map = map; this.docColors = docColors;
    const old = this.byId, P = map.positions || {};
    const mk = (id, kind, label, o) => { const p = P[id] || [0, 0, 0], was = old.get(id); return { id, kind, label, to: new THREE.Vector3(...p), at: was ? was.at.clone() : new THREE.Vector3(p[0] * 0.6, p[1], p[2] * 0.6), adj: [], ...o }; };
    this.nodes = [
      ...map.themes.map((t) => mk(t.id, 'theme', t.label, { size: 11, rank: 1, docs: t.docs })),
      ...map.concepts.map((c) => mk(c.id, 'concept', c.label, { size: 3.2 + 6.5 * c.weight, rank: c.weight, docs: c.docs })),
      ...map.notes.map((n) => mk(n.id, layerOf(n), n.text, { size: n.core ? 5.2 : 2.3 + 2.2 * n.score, rank: n.core ? 1 : n.score, type: n.type, doc: n.doc, docs: [n.doc] })),
    ];
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.moving = calm ? 1 : 0; if (calm) this.nodes.forEach((n) => n.at.copy(n.to));
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.dispose(); }
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, this.nodes.length)); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    this.radius = Math.max(140, ...this.nodes.map((n) => Math.hypot(n.to.x, n.to.z))) * 1.08;
    this.refresh();
    if (Math.abs(this.radius - was) > was * 0.3) this.home();
  }
  setEdges(edges) { this.edges = edges; for (const n of this.nodes) n.adj = []; for (const e of edges) { this.byId.get(e.a)?.adj.push(e); this.byId.get(e.b)?.adj.push(e); } this.refresh(); }

  shown(n) {
    if (n.docs?.length && n.docs.every((d) => this.hidden.has(d))) return false;
    const d = this.detail;
    if (n.kind === 'theme') return true;
    if (n.kind === 'concept') return n.rank >= (d < 0.05 ? 2 : 0.62 - d * 1.1);
    return d > 0.18 && n.rank >= 1.02 - (d - 0.18) * 1.32;
  }

  refresh() {
    if (!this.colors || !this.mesh) return;
    const K = this.colors, bg = new THREE.Color(K.bg), near = new Set();
    this.focus = null;
    if (this.sel && this.byId.has(this.sel)) {
      const s = this.byId.get(this.sel); near.add(s.id);
      for (const e of s.adj) { near.add(e.a); near.add(e.b); if (e.via) near.add(e.via); }
      this.focus = near;
    }
    if (this.path) { this.focus = new Set(this.path); }
    this.visible = this.nodes.filter((n) => this.shown(n) || this.focus?.has(n.id));
    this.on = new Set(this.visible.map((n) => n.id));
    const col = new THREE.Color();
    this.visible.forEach((n, i) => {
      n.i = i; col.set(this.colorOf(n));
      if (this.focus && !this.focus.has(n.id)) col.lerp(bg, 0.84);
      this.mesh.setColorAt(i, col);
    });
    this.mesh.count = this.visible.length; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.drawPlanes(); this.place();
  }
  colorOf(n) {
    const K = this.colors;
    if (n.id === this.sel) return K.accent;
    if (this.colorBy === 'source') return n.doc ? this.docColors[n.doc] : n.docs?.length === 1 ? this.docColors[n.docs[0]] : K.shared;
    if (n.kind === 'theme') return K.theme; if (n.kind === 'concept') return K.concept;
    return K.types[n.type] || K.types.idea;
  }
  drawPlanes() {
    this.planes.clear();
    if (!this.nodes.length) return;
    for (const [k, y] of Object.entries(LAYERS)) {
      if ((k === 'idea' || k === 'evidence') && !this.visible.some((n) => n.kind === k)) continue;
      const m = new THREE.Mesh(new THREE.CircleGeometry(this.radius, 72), new THREE.MeshBasicMaterial({ color: this.colors.plane, transparent: true, opacity: this.colors.planeAlpha, side: THREE.DoubleSide, depthWrite: false }));
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos((i / 48) * Math.PI) * this.radius, Math.sin((i / 48) * Math.PI) * this.radius, 0))), new THREE.LineBasicMaterial({ color: this.colors.ring, transparent: true, opacity: 0.7 }));
      const g = new THREE.Group(); g.add(m, ring); g.rotation.x = -Math.PI / 2; g.userData = { y, name: NAMES[k] }; this.planes.add(g);
    }
  }
  /** Writes current positions to the GPU. */
  place() {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), f = 1 - this.flat;
    const pos = (n) => (n.now ||= new THREE.Vector3()).set(n.at.x, n.at.y * f, n.at.z);
    for (const n of this.nodes) pos(n);
    this.visible.forEach((n, i) => { const z = n.size * (n.id === this.sel ? 1.35 : 1); this.mesh.setMatrixAt(i, M.compose(n.now, q, s.set(z, z, z))); });
    this.mesh.instanceMatrix.needsUpdate = true; this.mesh.boundingSphere = null;
    for (const g of this.planes.children) { g.position.y = g.userData.y * f; g.visible = this.flat < 0.5 || g === this.planes.children[0]; }
    const K = this.colors, bg = new THREE.Color(K.bg), P = [[], []], C = [[], []], c = new THREE.Color();
    for (const e of this.edges) {
      const a = this.byId.get(e.a), b = this.byId.get(e.b); if (!a || !b || !this.on.has(a.id) || !this.on.has(b.id)) continue;
      const hot = this.path ? this.path.includes(e.a) && this.path.includes(e.b) : this.sel && (e.a === this.sel || e.b === this.sel);
      if (!hot && (e.quiet || (this.focus && !hot && e.kind !== 'tree'))) continue;
      const strong = e.kind === 'bridge' || e.kind === 'tension' || hot, w = strong ? 1 : 0;
      c.set(K.edges[e.kind] || K.edges.tree).lerp(bg, this.focus && !hot ? 0.88 : hot ? 0 : e.kind === 'bridge' || e.kind === 'tension' ? 0.1 : e.kind === 'similar' ? 0.35 : 0.5);
      if (e.kind === 'bridge' || (e.kind === 'similar' && a.kind === b.kind) || e.kind === 'tension') { // arcs, so they read apart from the tree
        const L = a.now.distanceTo(b.now), up = (e.kind === 'bridge' ? 0.32 : 0.16) * L * f, N = e.kind === 'bridge' ? 44 : 14, side = this.flat * L * 0.12;
        const nx = -(b.now.z - a.now.z) / (L || 1), nz = (b.now.x - a.now.x) / (L || 1);
        const at = (t) => { const k = 4 * t * (1 - t); return [a.now.x + (b.now.x - a.now.x) * t + nx * side * k, a.now.y + (b.now.y - a.now.y) * t + up * k, a.now.z + (b.now.z - a.now.z) * t + nz * side * k]; };
        for (let i = 0; i < N; i++) { if (e.kind === 'bridge' && i % 2) continue; P[w].push(...at(i / N), ...at((i + 1) / N)); C[w].push(c.r, c.g, c.b, c.r, c.g, c.b); }
      } else { P[w].push(a.now.x, a.now.y, a.now.z, b.now.x, b.now.y, b.now.z); C[w].push(c.r, c.g, c.b, c.r, c.g, c.b); }
    }
    this.lines.forEach((l, i) => { l.visible = P[i].length > 0; if (!l.visible) return; l.geometry.dispose(); l.geometry = new LineSegmentsGeometry(); l.geometry.setPositions(P[i]); l.geometry.setColors(C[i]); });
    this.kick();
  }

  setDetail(v) { this.detail = v; this.refresh(); }
  setHidden(s) { this.hidden = s; this.refresh(); }
  setColorBy(v) { this.colorBy = v; this.refresh(); }
  select(id, { fly = true } = {}) { this.sel = id; this.path = null; this.refresh(); if (id && fly) this.frameNodes([...(this.focus || [])], id); }
  showPath(ids) { this.sel = null; this.path = ids; this.refresh(); this.frameNodes(ids); }
  setFlat(on) {
    this.flatGoal = on ? 1 : 0; this.ctl.enableRotate = !on; this.ctl.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    if (calm) { this.flat = this.flatGoal; this.place(); }
    this.home();
  }
  home() { const r = (this.radius || 300) * (this.host.clientWidth < this.host.clientHeight * 1.2 ? 1.35 : 1); this.goTo(new THREE.Vector3(0, this.flatGoal ? 0 : 58, 0), this.flatGoal ? new THREE.Vector3(0, r * 2.9, 0.01) : new THREE.Vector3(r * 0.66, r * 0.85 + 90, r * 1.8)); }
  frameNodes(ids, centre) {
    const ns = ids.map((i) => this.byId.get(i)).filter((n) => n && this.on.has(n.id)); if (!ns.length) return;
    const y = (n) => (this.flatGoal ? 0 : n.to.y), box = new THREE.Box3(); for (const n of ns) box.expandByPoint(new THREE.Vector3(n.to.x, y(n), n.to.z));
    const mid = box.getCenter(new THREE.Vector3()); if (centre) { const c = this.byId.get(centre); mid.lerp(new THREE.Vector3(c.to.x, y(c), c.to.z), 0.6); }
    const dist = Math.min(1500, Math.max(290, box.getSize(new THREE.Vector3()).length() * 1.15));
    const dir = this.flatGoal ? new THREE.Vector3(0, 1, 0.0001) : this.cam.position.clone().sub(this.ctl.target).setY(0).normalize().setY(0.42).normalize();
    this.goTo(mid, mid.clone().addScaledVector(dir, dist));
  }
  goTo(target, pos) { if (calm) { this.ctl.target.copy(target); this.cam.position.copy(pos); this.ctl.update(); this.kick(); return; } this.fly = { t: 0, a: this.ctl.target.clone(), b: target, c: this.cam.position.clone(), d: pos }; this.kick(); }

  frame() {
    this.raf = 0; const now = performance.now(), dt = Math.min(0.05, (now - (this.last || now)) / 1000 || 0.016); this.last = now; let more = false;
    if (this.moving < 1) { this.moving = Math.min(1, this.moving + dt * 1.4); for (const n of this.nodes) n.at.lerp(n.to, this.moving === 1 ? 1 : 1 - Math.pow(0.002, dt)); this.place(); more = true; }
    if (Math.abs(this.flat - this.flatGoal) > 0.001) { this.flat += (this.flatGoal - this.flat) * Math.min(1, dt * 7); if (Math.abs(this.flat - this.flatGoal) < 0.004) this.flat = this.flatGoal; this.place(); more = true; }
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt * 1.6); const k = 1 - Math.pow(1 - f.t, 3); this.ctl.target.lerpVectors(f.a, f.b, k); this.cam.position.lerpVectors(f.c, f.d, k); if (f.t >= 1) this.fly = null; more = true; }
    this.ctl.update(); this.r.render(this.scene, this.cam); this.drawLabels(); if (more) this.kick();
  }

  drawLabels() {
    const W = this.host.clientWidth, H = this.host.clientHeight, v = new THREE.Vector3(), boxes = [], out = [], D = this.cam.position.distanceTo(this.ctl.target);
    const pri = (n) => (n.id === this.sel ? 100 : n.id === this.hover ? 90 : 0) + (this.path?.includes(n.id) ? 80 : 0) + (this.focus ? (this.focus.has(n.id) ? 20 : -100) : 0) + (n.kind === 'theme' ? 12 : n.kind === 'concept' ? 4 + n.rank * 4 : n.rank);
    const cand = this.visible.filter((n) => n.kind === 'theme' || n.kind === 'concept' || n.id === this.sel || n.id === this.hover || this.focus?.has(n.id) || (D < 330 && n.rank > 0.4)).sort((a, b) => pri(b) - pri(a));
    for (const n of cand) {
      if (out.length >= 46 || pri(n) < 0) break;
      v.copy(n.now).project(this.cam); if (v.z > 1) continue;
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H; if (x < -40 || x > W + 40 || y < 0 || y > H) continue;
      const note = n.kind === 'idea' || n.kind === 'evidence', text = note ? short(n.label, 54) : n.label, fs = n.kind === 'theme' ? 15 : n.kind === 'concept' ? 12.5 : 12;
      const px = (n.size * H) / (2 * Math.tan((this.cam.fov * Math.PI) / 360) * this.cam.position.distanceTo(n.now)), w = text.length * fs * 0.53 + 12, h = fs + 8, bx = [x - w / 2, y - px - h - 2, x + w / 2, y - px];
      if (n.id !== this.sel && n.id !== this.hover && boxes.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
      boxes.push(bx); out.push({ x, y: y - px - 3, text, cls: 'lb ' + (note ? 'nt' : n.kind) + (n.id === this.sel ? ' sel' : '') });
    }
    if (this.flat < 0.5) for (const g of this.planes.children) {
      const a = Math.atan2(this.cam.position.z - this.ctl.target.z, this.cam.position.x - this.ctl.target.x) + 1.35;
      v.set(Math.cos(a) * this.radius, g.position.y, Math.sin(a) * this.radius).project(this.cam); if (v.z < 1) { const x = Math.max(8, (v.x * 0.5 + 0.5) * W); out.push({ x, y: (-v.y * 0.5 + 0.5) * H, text: g.userData.name, cls: 'lb plane' }); }
    }
    while (this.pool.length < out.length) { const d = document.createElement('div'); this.labels.append(d); this.pool.push(d); }
    this.pool.forEach((d, i) => { const o = out[i]; if (!o) { d.style.display = 'none'; return; } d.style.display = ''; if (d.textContent !== o.text) d.textContent = o.text; d.className = o.cls; d.style.transform = `translate(${o.x.toFixed(1)}px,${o.y.toFixed(1)}px) translate(${o.cls.includes('plane') ? '0,-50%' : '-50%,-100%'})`; });
  }

  pointer() {
    const el = this.r.domElement, ray = new THREE.Raycaster(), m = new THREE.Vector2(); let down = null, wait = false;
    const hit = (ev) => {
      if (!this.mesh || !this.visible.length) return null;
      const b = el.getBoundingClientRect(); m.set(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(m, this.cam);
      const h = ray.intersectObject(this.mesh)[0]; if (h) return this.visible[h.instanceId].id;
      // Small dots are hard to hit: accept the closest one within a few pixels.
      let best = null, bd = 11; const v = new THREE.Vector3();
      for (const n of this.visible) { v.copy(n.now).project(this.cam); if (v.z > 1) continue; const d = Math.hypot(((v.x - m.x) * b.width) / 2, ((v.y - m.y) * b.height) / 2); if (d < bd) { bd = d; best = n.id; } }
      return best;
    };
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointermove', (e) => { if (wait || e.buttons) return; wait = true; requestAnimationFrame(() => { wait = false; const id = hit(e); if (id !== this.hover) { this.hover = id; el.style.cursor = id ? 'pointer' : ''; this.onHover?.(id); this.kick(); } }); });
    el.addEventListener('pointerleave', () => { this.hover = null; this.kick(); });
    el.addEventListener('pointerup', (e) => { if (down && e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.onSelect(hit(e)); down = null; });
  }
}
export const short = (s, n) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n) > n * 0.6 ? s.lastIndexOf(' ', n) : n) + '…');
