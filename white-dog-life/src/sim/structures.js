// Buildings and facilities, described once for drawing, collision and use.
import {VILLAGE, FARM, ONSEN, SHRINE, SUMMIT, LAKE, BEACH} from './world.js';
const T = .16;
class Kit {
  constructor(world) { this.w = world; this.parts = []; this.models = []; this.spots = []; this.lights = []; this.at(0, 0, 0, 0); }
  at(x, y, z, rot) { Object.assign(this, {ox: x, oy: y, oz: z, rot, c: Math.cos(rot), s: Math.sin(rot)}); return this; }
  p(x, z) { return [this.ox + x * this.c + z * this.s, this.oz - x * this.s + z * this.c]; }
  /// Box centred on x,z whose base is at y (local frame).
  box(m, x, y, z, sx, sy, sz, o = {}) { const [wx, wz] = this.p(x, z); this.parts.push({k: 'box', m, x: wx, y: this.oy + y + sy / 2, z: wz, sx, sy, sz, rot: this.rot + (o.ry || 0), rx: o.rx || 0, rz: o.rz || 0}); if (o.solid !== false) this.w.addBox({x: wx, z: wz, hx: sx / 2, hz: sz / 2, rot: this.rot + (o.ry || 0), y0: this.oy + y, y1: this.oy + y + sy, noCam: o.noCam}); return this; }
  part(k, m, x, y, z, o = {}) { const [wx, wz] = this.p(x, z); this.parts.push({k, m, x: wx, y: this.oy + y, z: wz, rot: this.rot + (o.ry || 0), ...o}); return this; }
  post(m, x, y, z, r, h, solid = true) { const [wx, wz] = this.p(x, z); this.parts.push({k: 'cyl', m, x: wx, y: this.oy + y + h / 2, z: wz, r, h, rot: 0}); if (solid) this.w.addCircle({x: wx, z: wz, r, y0: this.oy + y, y1: this.oy + y + h}); return this; }
  model(name, x, y, z, ry = 0, o = {}) { const [wx, wz] = this.p(x, z); this.models.push({m: name, x: wx, y: this.oy + y, z: wz, rot: this.rot + ry, s: o.s || 1, node: o.node}); if (o.box) this.w.addBox({x: wx, z: wz, hx: o.box[0], hz: o.box[2], rot: this.rot + ry, y0: this.oy + y, y1: this.oy + y + o.box[1]}); if (o.r) this.w.addCircle({x: wx, z: wz, r: o.r, y0: this.oy + y, y1: this.oy + y + (o.h || 1)}); return this; }
  spot(id, use, label, x, y, z, r, o = {}) { const [wx, wz] = this.p(x, z); this.spots.push({id, use, label, x: wx, y: this.oy + y, z: wz, r, ...o}); return this; }
  light(x, y, z, color, power, range, o = {}) { const [wx, wz] = this.p(x, z); this.lights.push({x: wx, y: this.oy + y, z: wz, color, power, range, ...o}); return this; }
  /// Wall along local x from x0 to x1 at depth z, with openings [centre, width, sill, top].
  wall(m, x0, x1, z, h, holes = [], y = 0, trim = 'beam') {
    const seg = (a, b, lo, hi) => { if (b - a > .01 && hi - lo > .01) this.box(m, (a + b) / 2, y + lo, z, b - a, hi - lo, T); }; let a = x0;
    for (const [c, w, lo, hi] of holes) { const l = c - w / 2, r = c + w / 2; seg(a, l, 0, h); seg(l, r, 0, lo); seg(l, r, hi, h); a = r;
      const t = .09, d = T + .07; this.box(trim, c, y + hi, z, w + t * 2, t, d, {solid: false}); this.box(trim, l - t / 2, y + lo, z, t, hi - lo, d, {solid: false}); this.box(trim, r + t / 2, y + lo, z, t, hi - lo, d, {solid: false});
      if (lo > 0) { this.box(trim, c, y + lo - t, z, w + t * 2 + .1, t, d + .08, {solid: false}); this.box(trim, c, y + lo, z, .045, hi - lo, .05, {solid: false}); this.box(trim, c, y + (lo + hi) / 2, z, w, .045, .05, {solid: false}); this.box('glass', c, y + lo, z, w, hi - lo, .02); } }
    seg(a, x1, 0, h); return this;
  }
  side(fn, ry, x, z) { const k = {ox: this.ox, oz: this.oz, rot: this.rot, c: this.c, s: this.s}, [wx, wz] = this.p(x, z); this.ox = wx; this.oz = wz; this.rot += ry; this.c = Math.cos(this.rot); this.s = Math.sin(this.rot); fn(); Object.assign(this, k); return this; }
  house({w = 8, d = 6, h = 2.6, wall = 'plaster', roof = 'tileGrey', floor = 'floorwood', chimney = 1, name = '', open = 1.25}) {
    const F = .22, W = w / 2, D = d / 2, P = 1.35, rise = D * .82;
    this.box('stone', 0, -.9, 0, w + .3, .9 + F - .04, d + .3); this.box(floor, 0, F - .04, 0, w - .02, .04, d - .02, {solid: false}); this.box('stone', 0, -.4, D + P / 2 + .1, 2.4, .4 + F * .5, P, {}); 
    this.wall(wall, -W, W, D, h, [[-W * .58, 1.1, .85, 1.95], [0, open, 0, 2.15], [W * .58, 1.1, .85, 1.95]], F).wall(wall, -W, W, -D, h, [[-W * .5, 1.1, .85, 1.95], [W * .5, 1.1, .85, 1.95]], F);
    for (const s of [-1, 1]) this.side(() => { this.wall(wall, -D + T / 2, D - T / 2, 0, h, [[0, 1.2, .85, 1.95]], F); this.part('gable', wall, 0, F + h, 0, {w: d, h: rise, t: T}); }, Math.PI / 2, s * (W - T / 2), 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.box('beam', x * (W - .02), F - .1, z * (D - .02), .2, h + .1, .2, {solid: false});
    for (const z of [-1, 1]) this.box('beam', 0, F + h - .14, z * (D + .01), w + .2, .18, .2, {solid: false});
    const len = Math.hypot(D + .55, rise * (D + .55) / D), ang = Math.atan2(rise, D); for (const s of [-1, 1]) this.part('roof', roof, 0, F + h + rise / 2 - rise * .55 / D / 2 + .10, s * (D + .55) / 2, {w: w + 1.1, l: len, t: .14, rx: s * ang});
    this.box('beam', 0, F + h + rise + .10, 0, w + 1.2, .14, .22, {solid: false});
    for (let x = -W + 1.6; x < W - .5; x += 1.6) this.box('beam', x, F + h - .1, 0, .16, .18, d - .1, {solid: false});
    if (chimney) this.box('stone', W - 1.1, F + h, -D * .45, .6, rise + .5, .6, {solid: false});
    // Porch roof
    for (const x of [-1, 1]) this.post('beam', x * 1.1, 0, D + P, .06, 2.25); this.part('roof', roof, 0, 2.42, D + P / 2 + .05, {w: 2.9, l: P + .5, t: .1, rx: .2});
    if (name) this.box('beam', 0, 2.08, D + P + .06, 1.3, .3, .05, {solid: false}).part('sign', 'sign', 0, 2.23, D + P + .1, {text: name, w: 1.2, h: .26});
    this.light(0, F + 2.15, 0, 0xffc98a, 1.5, 8, {indoor: 1}); this.box('lampshade', 0, F + 2.18, 0, .3, .2, .3, {solid: false}); this.F = F; this.W = W; this.D = D; return this;
  }
}
export function buildStructures(world) {
  const k = new Kit(world), H = (x, z) => world.height(x, z);
  // --- Home ---------------------------------------------------------------
  k.at(0, H(0, -4), -4, 0).house({w: 9, d: 6.6, wall: 'plaster', roof: 'tileRed'}); let F = k.F;
  k.model('vintage_day_bed', -3.1, F, -2.5, 0, {box: [.95, .42, .42]}).spot('bed', 'sleep', 'ベッドで眠る', -3.1, F, -1.9, 1.5, {lie: [-3.1, .42, -2.45]});
  k.box('stone', 3.4, F, -2.75, 1.7, .85, .75).box('metal', 3.05, F + .85, -2.75, .55, .05, .5, {solid: false}).box('beam', 3.4, F + 1.9, -3.05, 1.6, .06, .35, {solid: false}).model('wooden_bowl_01', 3.9, F + .85, -2.7).model('food_apple_01', 3.88, F + .89, -2.7).spot('kitchen', 'cook', '料理する', 3.4, F, -1.9, 1.5).light(3.1, F + 1.2, -2.6, 0xff8a3a, .8, 4, {indoor: 1, flicker: 1});
  k.model('wooden_bowl_01', 2.0, F, 1.9, 0, {s: 1.1}).spot('bowl', 'drink', '水を飲む', 2.0, F, 1.9, 1.0).model('wooden_bookshelf_worn', -4.15, F, .6, Math.PI / 2, {box: [.68, 2, .29]}).spot('shelf', 'album', 'アルバムを見る', -3.7, F, .6, 1.2).model('round_wooden_table_01', .9, F, -1.5, 0, {r: .66, h: 1}).model('Rockingchair_01', -.6, F, -2.3, .4, {r: .35}).model('wicker_basket_01', 4.0, F, .5, .3).box('rug', -.4, F, .3, 2.6, .015, 1.8, {solid: false}).model('potted_plant_01', -4, F, 2.7, 0, {r: .25});
  k.at(0, H(0, 9), 9, 0); k.model('painted_wooden_bench', 5.5, 0, -4.2, 0, {box: [.6, .48, .25]}).spot('homebench', 'rest', 'ベンチで休む', 5.5, 0, -3.8, 1.2).model('street_lamp_01', 3.4, 0, -2.5, 0, {r: .15, h: 3}).light(3.4, 3.1, -2.5, 0xffd29a, 2.2, 13).model('football', -4, .11, 2, 0, {node: 'inflated'});
  k.models.pop(); k.spots.push({id: 'ball', use: 'ball', label: 'ボールで遊ぶ', x: -4, y: H(-4, 11), z: 11, r: 1, move: 1});
  // --- Village ------------------------------------------------------------
  const vy = H(VILLAGE.x, VILLAGE.z), ring = [['マルシェ', 'shop', 'お買いもの・売る', 'thatch', 'planks', 0], ['家具工房', 'furniture', '家具と材料を見る', 'tileGrey', 'planks', 1], ['洋服屋', 'clothes', '服をえらぶ', 'tileRed', 'plaster', 2], ['おふろ屋', 'bath', 'お風呂に入る', 'tileGrey', 'plaster', 3], ['やすみ処', 'inn', 'お昼寝する', 'thatch', 'plaster', 4], ['ごはん処', 'cook', '料理する', 'tileRed', 'planks', 5]];
  for (const [name, use, label, roof, wall, i] of ring) {
    const a = -Math.PI / 2 + (i + .5) / 6 * Math.PI * 2 + .0, r = 32, x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + Math.sin(a) * r; k.at(x, vy, z, Math.atan2(VILLAGE.x - x, VILLAGE.z - z)).house({w: 8, d: 6, wall, roof, name, chimney: i % 2, open: 1.4}); F = k.F;
    if (use !== 'bath' && use !== 'inn') k.box('floorwood', 0, F, -1.5, 3, .8, .6); else if (use === 'inn') k.model('vintage_day_bed', -2.5, F, -2.2, 0, {box: [.95, .42, .42]}).model('sofa_02', 2.2, F, -2.2, 0, {box: [.95, .45, .4]});
    if (use === 'shop') k.model('wicker_basket_01', -.9, F + .8, -1.5).model('sweet_potato', -.9, F + .9, -1.5).model('wicker_basket_01', .8, F + .8, -1.5).model('food_apple_01', .8, F + .88, -1.45).model('food_apple_01', .92, F + .88, -1.55).model('wooden_barrels_01', 3, F, -2, 0, {node: 'barrel01', r: .4}).model('wooden_crate_02', -3, F, -2.2, 0, {box: [.26, .45, .58]});
    if (use === 'furniture') k.model('Rockingchair_01', 2.6, F, -1.8, -.4, {r: .35}).model('wooden_table_02', -2.6, F, -1.9, 0, {box: [.6, .76, .4]}).model('wooden_lantern_01', -2.6, F + .76, -1.9);
    if (use === 'clothes') for (let q = 0; q < 4; q++) k.box('cloth' + q, -3 + q * .28, F + .7, -2.6, .05, .9, .5, {solid: false}); if (use === 'clothes') k.box('beam', -2.6, F + 1.62, -2.6, 1.6, .05, .05, {solid: false});
    if (use === 'bath') { k.box('stone', 0, F, -1.55, 3.4, .42, .2).box('stone', 0, F, -2.8, 3.4, .42, .2).box('stone', -1.6, F, -2.2, .2, .42, 1.3).box('stone', 1.6, F, -2.2, .2, .42, 1.3).part('pool', 'hotwater', 0, F + .34, -2.2, {w: 3, l: 1.1}); }
    if (use === 'cook') k.box('stone', 2.9, F, -2.3, 1.2, .85, .8).light(2.9, F + 1.1, -2, 0xff8a3a, .8, 4, {indoor: 1, flicker: 1}).model('wooden_table_02', -2.4, F, -.5, 0, {box: [.6, .76, .4]});
    k.spot('v_' + use, use === 'inn' ? 'sleep' : use, label, use === 'inn' ? -2.5 : 0, F, use === 'inn' ? -1.6 : -.7, 2.1, use === 'inn' ? {lie: [-2.5, .42, -2.15]} : {});
    k.model('street_lamp_01', 3.4, 0, 5.4, 0, {r: .15, h: 3}).light(3.4, 3.1, 5.4, 0xffd29a, 2.2, 13).model('potted_plant_01', -2.3, 0, 3.6, i, {r: .25});
  }
  k.at(VILLAGE.x, vy, VILLAGE.z, .3); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; k.box('stone', Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05, .3, .78, .58, {ry: -a}); } k.part('pool', 'water', 0, .5, 0, {w: 1.8, l: 1.8}).post('beam', -1.1, 0, 0, .08, 2.3).post('beam', 1.1, 0, 0, .08, 2.3).box('beam', 0, 1.9, 0, 2.2, .1, .1, {solid: false});
  for (const s of [-1, 1]) k.part('roof', 'thatch', 0, 2.42, s * .48, {w: 2.9, l: 1.15, t: .08, rx: s * .6}); k.spot('well', 'drink', '井戸水を飲む', 0, 0, 0, 2.2).model('wooden_bucket_01', 1.7, 0, .9, 0, {r: .2, h: .4});
  for (const [x, z, r] of [[-6, 4, .9], [6, 4, -.9], [0, -7, 0]]) k.model('painted_wooden_bench', x, 0, z, r, {box: [.6, .48, .25]}).spot('vb' + x, 'rest', 'ベンチで休む', x, 0, z, 1.1);
  k.box('beam', -3.5, 0, -6.2, .1, 1.7, .1).box('beam', -5.1, 0, -6.2, .1, 1.7, .1).box('floorwood', -4.3, .8, -6.2, 1.8, 1, .06).part('sign', 'sign', -4.3, 1.55, -6.15, {text: '村の掲示板', w: 1.4, h: .3}).spot('board', 'board', '掲示板を読む', -4.3, 0, -5.5, 1.4);
  // --- Farm ---------------------------------------------------------------
  k.at(FARM.x + 24, H(FARM.x + 24, FARM.z + 22), FARM.z + 22, Math.PI).house({w: 11, d: 7.5, h: 3.4, wall: 'planks', roof: 'tileGrey', floor: 'planks', chimney: 0, open: 2.4, name: '農場の納屋'}); F = k.F;
  for (const [x, z, y] of [[-4, -2.4, 0], [-2.7, -2.4, 0], [-3.3, -2.4, .7], [4, -2.2, 0]]) k.box('hay', x, F + y, z, 1.2, .7, .8, {ry: x}); k.model('wooden_barrels_01', 4.6, F, 1.5, 0, {node: 'barrel02', r: .4}).spot('barn', 'sleep', '干し草で眠る', -3.3, F, -1.4, 1.6, {lie: [-3.3, .02, -1.2]});
  const fence = (pts, gate) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 2.5), ry = -Math.atan2(bz - az, bx - ax); for (let q = 0; q < n; q++) { if (gate && gate[0] === i && Math.abs(q - gate[1]) < 1) continue; const t = (q + .5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = H(x, z); k.at(x, y, z, ry); k.box('beam', 0, .72, 0, L / n, .1, .05, {solid: false}).box('beam', 0, .36, 0, L / n, .1, .05, {solid: false}); world.addBox({x, z, hx: L / n / 2, hz: .06, rot: ry, y0: y, y1: y + .85, noCam: 1}); k.box('beam', -L / n / 2, -.2, 0, .11, 1.15, .11, {solid: false}); } } };
  const fx = FARM.x, fz = FARM.z; fence([[fx - 40, fz + 12], [fx - 8, fz + 12], [fx - 8, fz + 34], [fx - 40, fz + 34], [fx - 40, fz + 12]], [0, 6]);
  k.at(fx - 24, H(fx - 24, fz + 24), fz + 24, 0).box('planks', 0, 0, 0, 2.2, .35, .7).part('pool', 'water', 0, .37, 0, {w: 2, l: .5}).spot('trough', 'drink', '水を飲む', 0, 0, 0, 1.6);
  k.at(fx + 6, H(fx + 6, fz - 20), fz - 20, 0).box('planks', 0, .5, 0, 2.6, 1.2, 1.8).part('roof', 'thatch', 0, 2.0, .5, {w: 3, l: 1.4, t: .08, rx: .6}).part('roof', 'thatch', 0, 2.0, -.5, {w: 3, l: 1.4, t: .08, rx: -.6}).box('hay', 1.9, 0, .9, .8, .18, .7, {ry: .3}).spot('coop', 'coop', '巣箱をのぞく', 1.9, 0, .9, 1.4); for (const [x, z] of [[-1.2, -.8], [1.2, -.8], [-1.2, .8], [1.2, .8]]) k.box('beam', x, 0, z, .12, .5, .12, {solid: false});
  k.at(fx - 2, H(fx - 2, fz - 9), fz - 9, 0).box('planks', 0, 0, 0, .9, .9, .9).part('pool', 'water', 0, .82, 0, {w: .8, l: .8}).spot('tank', 'sprinkler', '畑ぜんぶに水をまく', 0, 0, 0, 1.6);
  k.at(fx - 4, H(fx - 4, fz + 6.5), fz + 6.5, 0).post('beam', 0, 0, 0, .05, 1.9).box('beam', 0, 1.25, 0, 1.5, .07, .07, {solid: false}).box('cloth0', 0, .85, 0, .55, .6, .2, {solid: false}).box('hay', 0, 1.5, 0, .3, .32, .3, {solid: false}).part('cone', 'thatch', 0, 1.95, 0, {r: .42, h: .3});
  k.at(fx + 10, H(fx + 10, fz + 10), fz + 10, 0).model('wooden_picnic_table', 0, 0, 0, .4, {box: [1.1, .75, 1.45]}).spot('farmtable', 'rest', 'ひと休みする', 0, 0, 0, 2.5).model('wicker_basket_01', .2, .75, 0);
  // --- Piers --------------------------------------------------------------
  const pier = (x, z, rot, len, id) => { k.at(x, 0, z, rot); for (let i = 0; i < len; i += 2) { k.box('planks', 0, .62, i + 1, 2, .12, 1.98); for (const s of [-1, 1]) k.post('beam', s * .92, -5, i + 1, .1, 5.9 + (i % 4 ? 0 : .45), false); } world.addBox({x: k.p(0, -1.5)[0], z: k.p(0, -1.5)[1], hx: 1, hz: 1.5, rot, y0: -1, y1: .74, ramp: 1}).y0 = H(...k.p(0, -3)) - .1; k.parts.push({k: 'box', m: 'planks', x: k.p(0, -1.5)[0], y: .68, z: k.p(0, -1.5)[1], sx: 2, sy: .1, sz: 3, rot, rx: 0, rz: 0}); k.spot(id, 'pierfish', '桟橋で釣りをする', 0, .74, len - .8, 1.7).model('wooden_bucket_01', .7, .74, len - 2.2, 0).model('wooden_lantern_01', -.75, .74, len - .4).light(-.75, 1.1, len - .4, 0xffb060, 1.2, 7); };
  pier(LAKE.x + 89, LAKE.z - 24, -Math.PI / 2 - .1, 14, 'lakepier'); pier(BEACH.x + 28, 372, 0, 22, 'seapier');
  k.at(BEACH.x - 12, H(BEACH.x - 12, 352), 352, .4).model('stone_fire_pit', 0, 0, 0, 0, {r: .6, h: .4}).light(0, .6, 0, 0xff8a3a, 2.2, 10, {flicker: 1, fire: 1}).spot('beachfire', 'cook', '浜辺のたき火で料理', 0, 0, 0, 1.7).model('dead_tree_trunk', 0, 0, 2.2, 1.57);
  // --- Hot spring, shrine, bell ------------------------------------------------
  k.at(ONSEN.x, H(ONSEN.x, ONSEN.z), ONSEN.z, 0); for (let i = 0; i < 15; i++) { const a = i / 15 * 6.283; if (Math.abs(a - 1.6) < .45) continue; k.model(i % 3 ? 'rock_moss_set_01' : 'namaqualand_boulder_05', Math.cos(a) * 4.1, -.05, Math.sin(a) * 3.3, a * 2, {s: i % 3 ? .5 : .85, r: .55, h: .7, node: i % 3 ? 'rock0' + (1 + i % 5) : null}); }
  k.part('disc', 'hotwater', 0, .16, 0, {r: 3.9, sz: .82}).part('disc', 'stone', 0, .03, 0, {r: 3.9, sz: .82}).spot('onsen', 'bath', '温泉につかる', 0, 0, .4, 3.4, {lie: [0, .02, 0]}).model('wooden_lantern_01', 3.4, 0, 3.6).light(3.4, .4, 3.6, 0xffb060, 1.4, 8).model('painted_wooden_bench', -4.5, 0, 4.5, .5, {box: [.6, .48, .25]}).spot('onsenbench', 'rest', 'ベンチで休む', -4.5, 0, 4.5, 1.2);
  k.at(SHRINE.x, H(SHRINE.x, SHRINE.z), SHRINE.z, .75); for (const s of [-1, 1]) k.post('vermilion', s * 1.5, 0, 5, .13, 3.3); k.box('vermilion', 0, 2.55, 5, 3.6, .16, .14, {solid: false}).box('vermilion', 0, 3.2, 5, 4.4, .2, .24, {solid: false}).box('beam', 0, 3.4, 5, 4.7, .1, .34, {solid: false});
  k.box('stone', 0, 0, 0, 2.6, .4, 2.2).box('floorwood', 0, .4, -.2, 1.5, 1.2, 1.1).box('beam', 0, .5, .38, .9, 1, .04, {solid: false}).part('roof', 'thatch', 0, 2.0, .55, {w: 2.3, l: 1.4, t: .1, rx: .62}).part('roof', 'thatch', 0, 2.0, -.85, {w: 2.3, l: 1.2, t: .1, rx: -.62}).spot('shrine', 'shrine', 'お参りする', 0, 0, 1.6, 1.8).model('wooden_lantern_01', 1.1, .4, .8).light(1.1, .8, .8, 0xffb060, 1.2, 8);
  k.at(SUMMIT.x, H(SUMMIT.x, SUMMIT.z), SUMMIT.z, .5); for (const s of [-1, 1]) k.post('beam', s * 1.1, 0, 0, .1, 2.5); k.box('beam', 0, 2.4, 0, 2.8, .16, .18, {solid: false}).part('bell', 'bronze', 0, 1.55, 0, {}).spot('bell', 'bell', '幸せの鐘を鳴らす', 0, 0, 0, 2).model('painted_wooden_bench', 0, 0, 5, Math.PI, {box: [.6, .48, .25]}).spot('topbench', 'view', '景色をながめる', 0, 0, 5, 1.3);
  return {parts: k.parts, models: k.models, spots: k.spots, lights: k.lights};
}
