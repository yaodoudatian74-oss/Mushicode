// Animal minds: needs, schedules, fear, friendship and play.
import {SPECIES, matches} from './data.js';
import {clamp, lerp, dist, wrapAngle, rng, hash, smooth} from './util.js';
import {VILLAGE, FARM, FOREST, LAKE, HOME, SUMMIT} from './world.js';
// [species, name, home x, home z, range]
export const POPULATION = [
  ['shiba', 'こむぎ', 228, 52, 26], ['lab', 'クロ', 244, 40, 28], ['corgi', 'モカ', 240, 58, 24], ['shiba', 'さくら', 30, 18, 24], ['cat', 'トラ', 222, 36, 20], ['calico', 'みけ', 250, 60, 20], ['cat', 'ノア', -13, 14, 18], ['calico', 'すず', 78, 210, 18],
  ...['もも', 'しろ', 'ふわ', 'こはる'].map((n, i) => ['sheep', n, FARM.x - 30 + i * 4, FARM.z + 22 + i % 2 * 4, 8]), ...['ぴよ', 'こっこ', 'まめ', 'ひな'].map((n, i) => ['chicken', n, FARM.x + 7 + i, FARM.z - 15 + i % 2 * 2, 8]),
  ['deer', 'ハヤテ', -190, -160, 60], ['doe', 'こもれび', -200, -180, 55], ['doe', 'しずく', -260, -170, 55], ['deer', 'つの丸', 120, -250, 50], ['doe', 'かえで', 105, -240, 50], ['fox', 'コン', -150, -120, 60], ['fox', 'あかね', -270, -250, 60],
  ...['ぴょん', 'ちまき', 'わらび', 'つくし', 'よもぎ', 'あんこ'].map((n, i) => ['rabbit', n, [60, -60, -110, 110, 45, -40][i], [70, 60, -60, 100, -50, -40][i], 26]),
  ...['ちゅん', 'つぶ', 'こつぶ', 'ぷち', 'あわ', 'きび'].map((n, i) => ['sparrow', n, [8, -8, 232, 240, 50, 70][i], [16, 20, 40, 52, 185, 200][i], 16]), ...['なぎ', 'しお', 'うみ', 'かい'].map((n, i) => ['gull', n, 0 + i * 30, 362, 34]), ...['がーこ', 'みずき', 'あおば', 'るり'].map((n, i) => ['duck', n, LAKE.x + 55 - i * 14, LAKE.z - 30 + i * 9, 30]),
];
const FEARS = {rabbit: ['fox'], sparrow: ['cat', 'calico', 'fox'], chicken: ['fox'], gull: [], duck: ['fox']};
export class Animals {
  constructor(world, saved = {}, seed = 1) {
    this.w = world; this.r = rng(seed * 977 + 5); this.list = POPULATION.map(([sp, name, hx, hz, hr], i) => { const o = saved[i] || [], S = SPECIES[sp], a = {id: i, sp, S, name, hx, hz, hr, x: o[7] ?? hx, z: o[8] ?? hz, y: 0, yaw: this.r() * 6, speed: 0, vy: 0, state: 'idle', mode: 'stand', t: this.r() * 3, friend: o[0] || 0, hunger: o[1] ?? 60 + this.r() * 40, energy: o[2] ?? 60 + this.r() * 40, met: o[3] || 0, fed: o[4] ?? -1, pet: o[5] ?? -99, gift: o[6] ?? -1, alt: 0, look: 0, wag: 0, call: 0, acc: 0, born: hash(i, 7)}; a.y = this.surface(a); return a; });
  }
  save() { return this.list.map(a => [Math.round(a.friend * 10) / 10, a.hunger | 0, a.energy | 0, a.met, a.fed, a.pet, a.gift, Math.round(a.x * 10) / 10, Math.round(a.z * 10) / 10]); }
  surface(a) { const h = this.w.floor(a.x, a.z, a.y || 1e9, .5); return a.S.swim || a.S.fly ? Math.max(h, a.S.swim ? -.02 : h) : Math.max(h, -.35); }
  awake(a, hour) { const [s, e] = a.S.wake; const h = (hour + a.born * 1.2 - .6 + 24) % 24; return s < e ? h >= s && h < e : h >= s || h < e; }
  goal(a, x, z, state, run, arrive) { a.tx = x; a.tz = z; a.state = state; a.run = run; a.arrive = arrive; a.t = 5 + dist(a.x, a.z, x, z) / (run ? a.S.run * .6 : a.S.walk * .8); a.stuck = 0; }
  roam(a, R = a.hr) { for (let i = 0; i < 8; i++) { const q = this.r() * 6.283, d = Math.sqrt(this.r()) * R, x = a.hx + Math.cos(q) * d, z = a.hz + Math.sin(q) * d, h = this.w.height(x, z); if (a.S.swim ? h < 2.5 : h > .35 && this.w.normal(x, z)[1] > .78) return [x, z]; } return [a.hx, a.hz]; }
  think(a, c) {
    const r = this.r, awake = this.awake(a, c.hour), stormy = c.weather === 'storm' && a.S.fly; a.run = false; a.arrive = null;
    if (a.follow > 0) { a.state = 'follow'; a.t = 1; return; }
    if (!awake || a.energy < 12 || stormy) { const x = a.hx + (a.born - .5) * 5, z = a.hz + (hash(a.id, 3) - .5) * 5; const far = dist(a.x, a.z, x, z); if (far > 12 && a.S.fly) return this.takeoff(a, x, z); if (far > 3) return this.goal(a, x, z, 'go', far > 15, 'sleep'); a.state = 'sleep'; a.t = 6; return; }
    if (a.hunger < 45) { const [x, z] = this.roam(a, a.hr * .7); return this.goal(a, x, z, 'go', false, 'eat'); }
    const q = r(), d = dist(a.x, a.z, c.x, c.z);
    if (d < 16 && a.friend >= (a.S.shy ? 35 : 0) && q < .30 + a.friend / 300 && c.floorY < a.y + 1.5) return this.goal(a, c.x, c.z, 'greet', a.friend > 60 || !a.S.shy, null);
    if (a.S.play && q < .45) { const m = this.list.find(b => b !== a && b.S.play && b.state !== 'sleep' && dist(a.x, a.z, b.x, b.z) < 18); if (m) { a.mate = m; m.mate = a; const [x, z] = this.roam(a); this.goal(m, x, z, 'go', true, 'idle'); this.goal(a, x, z, 'chase', true, 'idle'); return; } }
    if (a.S.fly && q < .55) { const [x, z] = this.roam(a); this.takeoff(a, x, z); return; }
    if (q < .80) { const [x, z] = this.roam(a); return this.goal(a, x, z, 'go', a.S.gait === 'hop' && r() < .4, r() < .4 ? 'sniff' : 'idle'); }
    a.state = q < .88 && !a.S.bird ? 'sit' : q < .94 && !a.S.bird ? 'lie' : 'idle'; a.t = 3 + r() * 7;
  }
  takeoff(a, x, z) { a.state = 'fly'; a.tx = x; a.tz = z; a.t = 4 + this.r() * 7; a.circle = this.r() < .5 ? 1 : -1; }
  flee(a, x, z, by) { const q = Math.atan2(a.x - x, a.z - z) + (this.r() - .5) * .9, d = a.S.fly ? 22 : 16; let tx = a.x + Math.sin(q) * d, tz = a.z + Math.cos(q) * d; if (dist(tx, tz, a.hx, a.hz) > a.hr * 2.2) { tx = a.hx + (this.r() - .5) * a.hr; tz = a.hz + (this.r() - .5) * a.hr; } if (a.S.fly) { this.takeoff(a, tx, tz); a.t = 4; } else this.goal(a, tx, tz, 'flee', true, 'idle'); a.scare = 3; if (by) a.friend = Math.max(0, a.friend - by); }
  /// c: {x,z,floorY,hour,weather,speed,still,bark,gentle,day}
  update(dt, c, emit) {
    for (const a of this.list) {
      const d = dist(a.x, a.z, c.x, c.z); a.d = d; a.acc += dt; if (d > 130 && a.acc < 1 || d > 60 && a.acc < .1) continue; const h = Math.min(a.acc, 1); a.acc = 0;
      const S = a.S; a.t -= h; a.scare = Math.max(0, (a.scare || 0) - h); a.follow = Math.max(0, (a.follow || 0) - h);
      // Needs, per real second (a game hour is about a minute)
      a.hunger = clamp(a.hunger + (a.state === 'eat' ? 5 : -.045) * h, 0, 100); a.energy = clamp(a.energy + (a.state === 'sleep' ? .9 : a.state === 'lie' || a.state === 'sit' ? .25 : a.speed > S.walk * 1.5 ? -.28 : -.03) * h, 0, 100);
      if (!a.met && d < 7) { a.met = c.day + 1; emit('meet', a); }
      // Reactions to the player
      const asleep = a.state === 'sleep', shy = S.shy * (1 - a.friend / 90) * (c.speed > 6 ? 1.7 : c.speed > 2.4 ? 1.1 : c.still ? .3 : .6) * c.gentle * (asleep ? .5 : 1);
      if (S.shy && d < shy && a.state !== 'flee' && a.state !== 'fly' && a.follow <= 0) { this.flee(a, c.x, c.z, c.speed > 6 ? .6 : 0); emit('fled', a); }
      if (c.bark && d < 26) { if (S.shy && a.friend < 45 && d < 15) this.flee(a, c.x, c.z, .5); else if (!asleep && (a.friend >= 25 || !S.shy)) { a.call = .3 + this.r() * .8; a.yawTo = Math.atan2(c.x - a.x, c.z - a.z); if (a.friend >= 60 && !S.bird) { a.follow = 45; emit('follow', a); } } }
      for (const f of FEARS[a.sp] || []) if (a.state !== 'fly' && a.state !== 'flee') for (const b of this.list) if (b.sp === f && dist(a.x, a.z, b.x, b.z) < 5 && b.state !== 'sleep') { this.flee(a, b.x, b.z); break; }
      if (a.call > 0 && (a.call -= h) <= 0) { a.voiced = true; emit('voice', a); } else if (!asleep && d < 45 && this.r() < h * .012) emit('voice', a);
      if (a.t <= 0) this.think(a, c);
      this.move(a, h, c, emit); this.pose(a, h, c);
    }
  }
  move(a, h, c, emit) {
    const S = a.S; let want = 0, tx = a.tx, tz = a.tz;
    if (a.state === 'follow') { tx = c.x - Math.sin(c.yaw) * 1.8 + (a.id % 3 - 1) * .9; tz = c.z - Math.cos(c.yaw) * 1.8; const d = dist(a.x, a.z, tx, tz); want = d > 6 ? S.run : d > 1.2 ? Math.min(S.run, Math.max(S.walk, c.speed * 1.1)) : 0; }
    else if (a.state === 'greet') { tx = c.x; tz = c.z; if (a.d < 1.25) { a.state = 'enjoy'; a.t = 3 + this.r() * 3; emit('greet', a); } want = a.run ? S.run * .6 : S.walk; if (a.d > 24) a.t = 0; }
    else if (a.state === 'chase') { const m = a.mate; if (m) { tx = m.x; tz = m.z; } want = S.run * .72; if (dist(a.x, a.z, tx, tz) < 1.1) { a.state = 'bow'; a.t = 1.6; } }
    else if (a.state === 'go' || a.state === 'flee') want = a.run ? S.run * (a.state === 'flee' ? 1 : .6) : S.walk;
    if (a.state === 'fly') {
      const d = dist(a.x, a.z, a.tx, a.tz), land = a.t <= 0 || a.t < 2.5 && d < 14; const g = Math.max(this.w.height(a.x, a.z), 0), alt = land ? 0 : (a.sp === 'gull' ? 9 : a.sp === 'duck' ? 5 : 4) + a.born * 3; const q = Math.atan2(a.tx - a.x, a.tz - a.z) + (land || d > 12 ? 0 : a.circle * 1.5), turn = clamp(wrapAngle(q - a.yaw), -2.2 * h, 2.2 * h); a.yaw += turn; a.bank = lerp(a.bank || 0, -turn / Math.max(h, .01) * .3, .1); a.speed = lerp(a.speed, land && d < 6 ? 2 : S.run, h * 2); const vy = clamp((g + alt - a.y) * 1.2, -2.6, 3); a.y += vy * h; a.pitch = -vy * .12; a.glide = vy < .3 && a.sp === 'gull';
      a.x += Math.sin(a.yaw) * a.speed * h; a.z += Math.cos(a.yaw) * a.speed * h; if (a.t > -8) { if (land && a.y < g + .15 && (S.swim || this.w.height(a.x, a.z) > .1)) { a.state = 'idle'; a.t = 2 + this.r() * 5; a.y = g; } else if (land && a.y < g + .4 && !S.swim && this.w.height(a.x, a.z) <= .1) a.t = 3; if (a.t <= 0) a.t = Math.max(a.t, .01); } return;
    }
    if (want > 0) {
      const d = dist(a.x, a.z, tx, tz), q = Math.atan2(tx - a.x, tz - a.z) + (a.dodge || 0); const dq = wrapAngle(q - a.yaw); a.turn = clamp(dq * 4, -4, 4); const step = a.turn * h; a.yaw = wrapAngle(a.yaw + (Math.abs(step) > Math.abs(dq) ? dq : step)); if (h > .5) a.turn = 0;
      if (d < .5 && a.state !== 'follow') { a.state = a.arrive || 'idle'; a.t = a.state === 'eat' ? 6 + this.r() * 6 : 2 + this.r() * 5; a.arrive = null; want = 0; }
      else { const k = Math.max(.15, Math.cos(clamp(a.turn / 4, -1.5, 1.5))); a.speed = lerp(a.speed, want * k, clamp(h * 5)); const p = {x: a.x + Math.sin(a.yaw) * a.speed * h, z: a.z + Math.cos(a.yaw) * a.speed * h}, hy = this.w.height(p.x, p.z);
        if (!S.swim && hy < .12 && a.state !== 'follow' || hy - this.w.height(a.x, a.z) > .9 * a.speed * h + .3) { a.dodge = (a.dodge || 0) + 1.2; a.stuck += 1; if (a.stuck > 6) { a.t = 0; a.dodge = 0; } } else { if (this.w.collide(p, S.bird ? .15 : .3, a.y, .5, .3)) { a.stuck += h; a.dodge = (a.born > .5 ? 1 : -1) * Math.min(1.4, a.stuck * 1.5); if (a.stuck > 3) { a.t = 0; a.dodge = 0; } } else a.dodge = (a.dodge || 0) * (1 - h * 1.5); a.x = p.x; a.z = p.z; } }
    } else { a.turn = 0; a.speed = lerp(a.speed, 0, clamp(h * 7)); if (a.state === 'enjoy' || a.yawTo != null) { const q = a.state === 'enjoy' ? Math.atan2(c.x - a.x, c.z - a.z) : a.yawTo, dq = wrapAngle(q - a.yaw); a.yaw += clamp(dq, -3 * h, 3 * h); if (Math.abs(dq) < .1) a.yawTo = null; } }
    const g = this.surface(a); a.y = Math.abs(g - a.y) > 1.5 ? g : lerp(a.y, g, clamp(h * 14));
  }
  pose(a, h, c) {
    const swim = this.w.height(a.x, a.z) < -.2; a.mode = a.state === 'fly' ? 'fly' : swim ? 'swim' : {sleep: 'sleep', eat: 'eat', sniff: 'sniff', sit: 'sit', lie: 'lie', bow: 'bow'}[a.state] || 'stand';
    a.wag = a.state === 'enjoy' || a.state === 'greet' || a.state === 'follow' ? 1 : a.state === 'chase' || a.state === 'bow' ? .8 : a.friend > 40 && a.d < 8 ? .6 : .1;
    a.look = a.d < 9 && a.state !== 'sleep' && a.state !== 'eat' ? wrapAngle(Math.atan2(c.x - a.x, c.z - a.z) - a.yaw) : Math.sin(c.time * .4 + a.id * 3) * .5; if (Math.abs(a.look) > 1.7) a.look = 0;
  }
  likes(a, id) { return a.S.likes.some(t => matches(t, id)); }
}
