// The island: terrain, regions, roads, buildings and everything that grows on it.
import {clamp, lerp, smooth, dist, fbm, ridged, noise, hash, rng, polyDist} from './util.js';
export const HALF = 512, CELL = 2, N = 513;
export const HOME = {x: 0, z: 0, r: 27}, VILLAGE = {x: 235, z: 45, r: 50}, FARM = {x: 60, z: 195, r: 46}, LAKE = {x: -200, z: 110, r: 88}, FOREST = {x: -230, z: -210, r: 170}, SUMMIT = {x: 262, z: -300}, ONSEN = {x: 152, z: -150}, SHRINE = {x: -235, z: -225}, BEACH = {x: 40, z: 372};
const PADS = [[HOME.x, HOME.z, 30, 5, 26], [VILLAGE.x, VILLAGE.z, 54, 6, 30], [FARM.x, FARM.z, 48, 4.6, 26], [SUMMIT.x, SUMMIT.z, 11, 128, 20], [ONSEN.x, ONSEN.z, 12, 24, 16], [SHRINE.x, SHRINE.z, 14, 13, 18]];
export const RIVER = [[-200, 175], [-178, 235], [-128, 285], [-118, 345], [-95, 420]];
// Roads carry their own height so that they stay walkable.
export const ROADS = [
  {w: 2.2, p: [[22, 4, 5], [90, 28, 6.5], [150, 22, 6.5], [185, 42, 6]]}, {w: 2, p: [[8, 24, 5], [28, 85, 6], [40, 150, 4.6]]}, {w: 1.8, p: [[-20, 12, 5], [-70, 45, 6], [-108, 78, 2.2]]}, {w: 1.6, p: [[-14, -20, 5], [-70, -80, 8], [-140, -150, 11], [-222, -218, 13]]},
  {w: 1.6, p: [[225, -4, 6], [205, -60, 10], [165, -140, 24], [225, -195, 47], [325, -222, 72], [352, -300, 96], [300, -352, 114], [264, -308, 128]]}, {w: 1.8, p: [[60, 238, 4.6], [48, 300, 4.5], [40, 352, 1.8]]},
];
function rawHeight(x, z) {
  let h = 3.4 + fbm(x / 95 + 7, z / 95 + 3, 4, 11) * 7 + (fbm(x / 22, z / 22, 2, 31) - .5) * .9;
  h += smooth(60, 230, dist(x, z, 0, 0)) * (fbm(x / 160, z / 160, 3, 51) - .45) * 9;
  const f = dist(x, z, FOREST.x, FOREST.z); h += smooth(230, 60, f) * (4 + fbm(x / 46, z / 46, 3, 71) * 7);
  const m = dist(x, z, SUMMIT.x, SUMMIT.z), mm = smooth(245, 0, m); h += mm * mm * 92 + mm * ridged(x / 88, z / 88, 5, 91) * 52 * smooth(0, 60, m);
  // Hills close the north, west and east; the sea closes the south
  const e = Math.max(Math.abs(x), -z), edge = smooth(405, 500, e) * smooth(400, 300, z); h += edge * (42 + ridged(x / 60, z / 60, 4, 111) * 46);
  const coast = 372 + (noise(x / 70, 3, 5) - .5) * 44, s = z - coast; if (s > -60) h = lerp(h, 2.4 - s * .055 + (s > 0 ? -s * .03 : 0), smooth(-60, 6, s)); 
  const l = dist(x, z, LAKE.x, LAKE.z) + (noise(x / 34, z / 34, 9) - .5) * 26; if (l < LAKE.r + 34) h = lerp(h, -5.2 + smooth(20, LAKE.r + 10, l) * 6.6, smooth(LAKE.r + 34, LAKE.r - 4, l));
  const [rd] = nearRoad(x, z, RIVER, 28); if (rd < 26) h = lerp(h, -2 + smooth(2, 9, rd) * 3.4, smooth(24, 7, rd));
  return h;
}
const BOX = new Map();
/// polyDist with an early way out for points nowhere near the line.
function nearRoad(x, z, pts, m) {
  let b = BOX.get(pts); if (!b) BOX.set(pts, b = [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]);
  return x < b[0] - m || x > b[2] + m || z < b[1] - m || z > b[3] + m ? FAR : polyDist(x, z, pts);
}
const FAR = [1e9, 0];
export class World {
  constructor() {
    const H = this.h = new Float32Array(N * N), B = this.biome = new Uint8Array(N * N * 8);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * CELL - HALF, z = j * CELL - HALF; let h = rawHeight(x, z);
      for (const r of ROADS) { const [d, y] = nearRoad(x, z, r.p, 16); if (d < r.w + 13) h = lerp(h, y, smooth(r.w + 13, r.w + .5, d)); }
      for (const [px, pz, r, y, f] of PADS) { const d = dist(x, z, px, pz); if (d < r + f) h = lerp(h, y, smooth(r + f, r, d)); }
      H[j * N + i] = h;
    }
    // Splat weights: grass, forest, rock, sand, path, soil, snow, stone
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * CELL - HALF, z = j * CELL - HALF, k = j * N + i, h = H[k], w = [1, 0, 0, 0, 0, 0, 0, 0];
      const sl = Math.hypot(H[j * N + Math.min(i + 1, N - 1)] - H[j * N + Math.max(i - 1, 0)], H[Math.min(j + 1, N - 1) * N + i] - H[Math.max(j - 1, 0) * N + i]) / (2 * CELL);
      const put = (l, a) => { a = clamp(a); for (let q = 0; q < 8; q++) w[q] *= 1 - a; w[l] += a; };
      put(1, smooth(200, 120, dist(x, z, FOREST.x, FOREST.z)) * .9 + smooth(.62, .74, fbm(x / 40, z / 40, 3, 131)) * .6);
      put(2, smooth(.55, .85, sl + (noise(x / 9, z / 9, 17) - .5) * .25)); put(2, smooth(62, 88, h) * .75);
      put(3, z > 300 ? smooth(2.7, 1.7, h) : smooth(1.5, .6, h)); put(6, smooth(84, 104, h + (noise(x / 14, z / 14, 19) - .5) * 14) * smooth(1.2, .8, sl));
      for (const r of ROADS) put(4, smooth(r.w + 1.4, r.w - .8, nearRoad(x, z, r.p, 5)[0] + (noise(x / 5, z / 5, 23) - .5) * 1.6) * .92);
      put(7, smooth(24, 19, dist(x, z, VILLAGE.x, VILLAGE.z)) * .95); put(7, smooth(6.5, 4.5, dist(x, z, SHRINE.x, SHRINE.z)) * .9);
      for (const f of FIELDS) put(5, inField(f, x, z, .6) ? 1 : 0);
      for (let q = 0; q < 8; q++) B[k * 8 + q] = Math.round(w[q] * 255);
    }
    this.boxes = []; this.circles = []; this.grid = new Map(); this.dyn = new Set();
    this.trees = []; this.props = []; this.plant();
  }
  /// Terrain height, matching the rendered triangles exactly.
  height(x, z) {
    const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, H = this.h, k = j * N + i;
    const h00 = H[k], h10 = H[k + 1], h01 = H[k + N], h11 = H[k + N + 1];
    return a + b <= 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
  }
  normal(x, z) { const e = .8, a = this.height(x - e, z) - this.height(x + e, z), b = this.height(x, z - e) - this.height(x, z + e), l = Math.hypot(a, 2 * e, b); return [a / l, 2 * e / l, b / l]; }
  splat(x, z, l) { const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1), j = clamp(Math.round((z + HALF) / CELL), 0, N - 1); return this.biome[(j * N + i) * 8 + l] / 255; }
  waterDepth(x, z) { return Math.max(0, -this.height(x, z)); }
  waterKind(x, z) { return z > 352 ? 'sea' : dist(x, z, LAKE.x, LAKE.z) < LAKE.r + 14 ? 'lake' : 'river'; }
  region(x, z) {
    if (dist(x, z, HOME.x, HOME.z) < 34) return '自宅'; if (dist(x, z, VILLAGE.x, VILLAGE.z) < 62) return 'ひだまり村'; if (dist(x, z, FARM.x, FARM.z) < 58) return 'こもれび農場'; if (dist(x, z, LAKE.x, LAKE.z) < LAKE.r + 26) return 'しずく湖';
    if (z > 335) return 'しおかぜ海岸'; if (dist(x, z, FOREST.x, FOREST.z) < 175) return 'ふかみどりの森'; if (dist(x, z, SUMMIT.x, SUMMIT.z) < 205) return 'しろがね山'; return 'そよかぜ草原';
  }
  // Colliders -----------------------------------------------------------------
  addBox(b) { b.c = Math.cos(b.rot || 0); b.s = Math.sin(b.rot || 0); const r = Math.hypot(b.hx, b.hz); this.index(b, b.x - r, b.z - r, b.x + r, b.z + r); return b; }
  addCircle(c) { c.circle = true; this.index(c, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r); return c; }
  index(o, x0, z0, x1, z1) { o.keys = []; for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++) for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j++) { const k = i * 4096 + j; o.keys.push(k); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(o); } }
  remove(o) { for (const k of o.keys) { const a = this.grid.get(k), i = a.indexOf(o); if (i >= 0) a.splice(i, 1); } }
  near(x, z) { return this.grid.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || []; }
  /// Highest surface at a point that feet at height y can stand on.
  floor(x, z, y = 1e9, step = .42) {
    let h = this.height(x, z);
    for (const o of this.near(x, z)) { if (o.circle || o.y1 > y + step || o.y1 < h) continue; const dx = x - o.x, dz = z - o.z, u = dx * o.c - dz * o.s, v = dx * o.s + dz * o.c; if (Math.abs(u) <= o.hx && Math.abs(v) <= o.hz) { const t = o.ramp ? o.y0 + (o.y1 - o.y0) * clamp((v / o.hz + 1) / 2) : o.y1; if (t > h && t <= y + step) h = t; } }
    return h;
  }
  /// Push a circle of radius r at feet height y out of every obstacle.
  collide(p, r, y, tall = .55, step = .42) {
    let hit = false;
    for (let pass = 0; pass < 2; pass++) for (let gx = -1; gx <= 1; gx += 2) for (let gz = -1; gz <= 1; gz += 2) for (const o of this.near(p.x + gx * r, p.z + gz * r)) {
      if (o.y0 > y + tall || o.y1 <= y + step || o.ramp) continue;
      if (o.circle) { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1e-6, m = o.r + r; if (d < m) { p.x = o.x + dx / d * m; p.z = o.z + dz / d * m; hit = true; } continue; }
      const dx = p.x - o.x, dz = p.z - o.z, u = dx * o.c - dz * o.s, v = dx * o.s + dz * o.c, cu = clamp(u, -o.hx, o.hx), cv = clamp(v, -o.hz, o.hz); let eu = u - cu, ev = v - cv, d = Math.hypot(eu, ev), nu, nv;
      if (d >= r) continue;
      if (d > 1e-5) { nu = cu + eu / d * r; nv = cv + ev / d * r; } else { const pu = o.hx - Math.abs(u), pv = o.hz - Math.abs(v); nu = u; nv = v; if (pu < pv) nu = Math.sign(u || 1) * (o.hx + r); else nv = Math.sign(v || 1) * (o.hz + r); }
      p.x = o.x + nu * o.c + nv * o.s; p.z = o.z - nu * o.s + nv * o.c; hit = true;
    }
    return hit;
  }
  /// Fraction of a segment that is free of terrain and boxes (camera).
  sight(ax, ay, az, bx, by, bz, pad = .18) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.ceil(L / .22);
    for (let i = 1; i <= n; i++) { const t = i / n, x = lerp(ax, bx, t), y = lerp(ay, by, t), z = lerp(az, bz, t); let bad = y < this.height(x, z) + pad;
      if (!bad) for (const o of this.near(x, z)) { if (o.circle || o.noCam || y < o.y0 - pad || y > o.y1 + pad) continue; const dx = x - o.x, dz = z - o.z; if (Math.abs(dx * o.c - dz * o.s) < o.hx + pad && Math.abs(dx * o.s + dz * o.c) < o.hz + pad) { bad = true; break; } }
      if (bad) return Math.max(0, (i - 1) / n); }
    return 1;
  }
  // Vegetation ------------------------------------------------------------------
  clear(x, z, m = 0) {
    for (const [px, pz, r] of PADS) if (dist(x, z, px, pz) < r + m) return false;
    for (const r of ROADS) if (nearRoad(x, z, r.p, 8)[0] < r.w + 1.6 + m) return false;
    return polyDist(x, z, RIVER)[0] > 9;
  }
  plant() {
    const R = rng(20250), T = this.trees, H = this;
    const tree = (sp, x, z, s) => { const y = H.height(x, z); T.push({sp, x, y: y - .08, z, s, rot: R() * 6.283, v: R() < .5 ? 0 : 1}); this.addCircle({x, z, r: .32 * s, y0: y - 1, y1: y + 5, tree: sp}); };
    const taken = new Set(), free = (x, z, g) => { const k = Math.round(x / g) * 9999 + Math.round(z / g); if (taken.has(k)) return false; taken.add(k); return true; };
    for (let i = 0; i < 15000; i++) {
      const x = (R() * 2 - 1) * 492, z = (R() * 2 - 1) * 492, y = this.height(x, z); if (y < 2.2 || y > 88 || !this.clear(x, z, 2)) continue;
      const n = this.normal(x, z)[1]; if (n < .74) continue;
      const f = smooth(185, 130, dist(x, z, FOREST.x, FOREST.z)), m = smooth(235, 150, dist(x, z, SUMMIT.x, SUMMIT.z)), g = smooth(.56, .72, fbm(x / 52, z / 52, 3, 131));
      const e = smooth(380, 440, Math.max(Math.abs(x), -z)) * .8, d = Math.max(f, m * .62, g * .5, e, .035); if (z > 325 && R() > .1) continue; if (R() > d || !free(x, z, 3.4)) continue;
      const r = R(); tree(m > .35 || y > 34 ? (r < .92 ? 'fir' : 'oak') : f > .4 ? (r < .42 ? 'fir' : r < .86 ? 'oak' : 'maple') : r < .55 ? 'oak' : r < .78 ? 'maple' : r < .90 ? 'sakura' : 'fir', x, z, .75 + R() * .6);
      if (T.length > 3300) break;
    }
    // Hand-placed landmarks
    for (const [x, z] of [[-17, -15], [18, -17], [24, 14]]) tree('sakura', x, z, 1.05); for (const [x, z] of [[-22, 10], [10, 24]]) tree('oak', x, z, 1.2);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + .35; tree(i % 3 ? 'sakura' : 'maple', VILLAGE.x + Math.cos(a) * 46, VILLAGE.z + Math.sin(a) * 46, 1); } for (let i = 0; i < 6; i++) tree('apple', FARM.x + 30 + (i % 2) * 6, FARM.z - 14 + (i >> 1) * 7, .9);
    tree('oak', SHRINE.x - 6, SHRINE.z - 7, 1.9); tree('sakura', LAKE.x + 104, LAKE.z - 22, 1.2);
    const prop = (m, x, z, s, r = 0, o = {}) => { if (m === 'mossrock') s *= .38; const y = this.height(x, z); this.props.push({m, x, y: y - (o.sink ?? .05) * s, z, s, rot: R() * 6.283, v: Math.floor(R() * 8)}); if (r) this.addCircle({x, z, r: r * s, y0: y - 1, y1: y + (o.h ?? 1) * s}); };
    for (let i = 0; i < 9000 && this.props.length < 2600; i++) {
      const x = (R() * 2 - 1) * 480, z = (R() * 2 - 1) * 480, y = this.height(x, z); if (y < .5 || !this.clear(x, z, 1)) continue; const n = this.normal(x, z)[1], f = smooth(185, 140, dist(x, z, FOREST.x, FOREST.z)), r = R();
      if (y > 58 || n < .8) { if (r < .34 && n > .6) prop(r < .1 ? 'boulder' : 'mossrock', x, z, .7 + R() * 1.6, r < .1 ? .8 : 1.25, {sink: .18, h: r < .1 ? 1 : .4}); }
      else if (y < 2.2) { if (r < .10) prop(r < .04 ? 'boulder2' : 'mossrock', x, z, .8 + R(), r < .04 ? .55 : 1.25, {sink: .15, h: .5}); }
      else if (f > .4) { if (r < .5) prop('fern', x, z, .9 + R() * .7); else if (r < .62) prop('mossrock', x, z, .8 + R(), 1.25, {sink: .12, h: .4}); else if (r < .70) prop('shrub', x, z, .8 + R() * .5); else if (r < .73) prop('stump', x, z, .8 + R() * .4, .62, {h: .5}); else if (r < .75) prop('log', x, z, .8 + R() * .4, 0); }
      else { if (r < .16) prop('shrub', x, z, 1.1 + R() * .9); else if (r < .34) prop('gazania', x, z, 2 + R() * 1.4); else if (r < .47) prop('periwinkle', x, z, 1.8 + R() * 1); else if (r < .51) prop('mossrock', x, z, .7 + R(), 1.25, {sink: .12, h: .4}); else if (r < .52) prop('boulder2', x, z, .8 + R() * .9, .55, {sink: .15, h: .9}); }
    }
  }
}
export const FIELDS = [{id: 'farm', x: 48, z: 196, nx: 10, nz: 7, s: 1.5}, {id: 'home', x: -15, z: 8, nx: 4, nz: 4, s: 1.5}];
export function inField(f, x, z, m = 0) { return Math.abs(x - f.x) < f.nx * f.s / 2 + m && Math.abs(z - f.z) < f.nz * f.s / 2 + m; }
/// Snap a point to its plot, or null when it is not on farmland.
export function plotAt(x, z) { for (const f of FIELDS) if (inField(f, x, z)) { const i = Math.floor((x - f.x) / f.s + f.nx / 2), j = Math.floor((z - f.z) / f.s + f.nz / 2); return {id: `${f.id}_${i}_${j}`, x: f.x + (i + .5 - f.nx / 2) * f.s, z: f.z + (j + .5 - f.nz / 2) * f.s}; } return null; }
/// Things to gather on a given day. Same day, same finds.
export function dailyFinds(world, day, season) {
  const R = rng(day * 7919 + 17), out = [], add = (item, x, z, hidden) => out.push({id: `${day}_${out.length}`, item, x, z, y: world.height(x, z), hidden});
  const at = (cx, cz, r, n, table, ok = () => 1, hidden) => { for (let i = 0, t = 0; i < n && t < n * 20; t++) { const a = R() * 6.283, d = Math.sqrt(R()) * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = world.height(x, z); if (y < .25 || y > 125 || world.normal(x, z)[1] < .8 || !ok(x, z, y)) continue; let tot = 0; for (const k in table) tot += table[k]; let q = R() * tot; for (const k in table) if ((q -= table[k]) <= 0) { add(k, x, z, hidden); break; } i++; } };
  const S = season; at(FOREST.x, FOREST.z, 165, 74, [{bamboo: 5, herb: 4, mushroom: 3, wood: 7, wildflower: 3}, {berry: 6, mushroom: 3, herb: 4, wood: 7}, {mushroom: 7, chestnut: 6, nut: 6, wood: 6}, {wood: 8, nut: 3, snowberry: 5}][S]);
  at(0, 40, 260, 78, [{wildflower: 7, herb: 5, stone: 4, wood: 5, berry: 2}, {berry: 6, wildflower: 5, herb: 4, stone: 4, wood: 5}, {nut: 5, wildflower: 3, stone: 4, wood: 5, apple: 2}, {stone: 6, wood: 6, snowberry: 4}][S], (x, z) => dist(x, z, 0, 0) > 14);
  at(BEACH.x, 368, 250, 46, {shell: 9, wood: 5, stone: 4, clay: 2}, (x, z, y) => y < 3 && z > 330); at(LAKE.x, LAKE.z, 122, 26, {clay: 6, stone: 5, wood: 4, herb: 2}, (x, z, y) => y < 4); at(SUMMIT.x, SUMMIT.z, 215, 46, {stone: 10, herb: 3, wood: 3, gem: .5}); at(FARM.x + 33, FARM.z - 7, 8, S === 2 ? 9 : S === 1 ? 4 : 0, {apple: 1});
  at(0, 0, 470, 90, {bone: 9, coin: 6, ball: 4, gem: 2, fossil: 1.4, ring: 1, clay: 5}, (x, z, y) => world.splat(x, z, 7) < .3, true); at(0, 0, 34, 5, {bone: 6, ball: 3, coin: 2}, (x, z) => dist(x, z, 0, 0) > 9 && !plotAt(x, z), true);
  return out;
}
