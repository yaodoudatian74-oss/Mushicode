// Procedural animation: gaits with planted feet, postures and gestures.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const X = V(1), Y = V(0, 1), Z = V(0, 0, 1), {sin, cos, PI, min, max, abs, exp, floor} = Math, TAU = PI * 2;
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const e0 = new THREE.Euler(), q0 = Q(), q1 = Q(), q2 = Q(), v0 = V(), v1 = V(), v2 = V(), v3 = V(), v4 = V(), pole = V();
const LEGS = [['f', 'L'], ['f', 'R'], ['h', 'L'], ['h', 'R']];
// Phase offsets per leg [FL, FR, HL, HR], ground-contact fraction, stride length, lift.
export const GAITS = {
  walk: {off: [.25, .75, 0, .5], duty: .62, stride: .78, lift: .07, bob: .008},
  trot: {off: [0, .5, .5, 0], duty: .46, stride: 1.45, lift: .10, bob: .022},
  gallop: {off: [.45, .57, 0, .12], duty: .30, stride: 2.7, lift: .14, bob: .05},
  hop: {off: [.42, .50, 0, .02], duty: .34, stride: 1.5, lift: .16, bob: .09},
};
// Targets for each posture, in units of a 0.56 m tall dog.
const POSE = {
  stand: {},
  sit: {hy: -.265, hz: .015, pitch: -.72, neck: .52, head: .18, hind: 'sit', fz: -.055, tail: -1.9},
  lie: {hy: -.315, pitch: -.02, neck: -.05, head: .05, hind: 'lie', fore: 'lie', tail: -1.2},
  sleep: {hy: -.325, pitch: .03, neck: 1.02, head: -.72, hind: 'lie', fore: 'lie', lid: 1, tail: -1.5, roll: .10, hyaw: .35},
  sniff: {hy: -.01, pitch: .20, neck: 1.25, head: -.42},
  eat: {hy: -.02, pitch: .23, neck: 1.30, head: -.38},
  dig: {hy: .0, pitch: .36, neck: .85, head: -.25, fz: .05},
  bow: {hy: .0, pitch: .52, neck: -.55, head: -.25, fz: .17, fore: 'bow', tail: .3},
  roll: {hy: -.27, pitch: 0, neck: .8, head: .25, roll: 2.85, hind: 'air', fore: 'air'},
  swim: {hy: -.02, pitch: -.20, neck: -.25, head: .28, fore: 'paddle', hind: 'paddle', tail: -.5},
  paw: {hy: -.01, pitch: .16, neck: .55, head: .05},
  howl: {hy: -.265, hz: .015, pitch: -.72, neck: -.15, head: -.55, hind: 'sit', fz: -.055, tail: -1.9},
};

export class QuadRig {
  constructor(model, {gait = 'dog', seed = 0} = {}) {
    this.m = model; const r = this.r = model.rest, h = model.head; this.S = h.S; this.gaitSet = gait; this.t = seed * 13.7; this.seed = seed;
    this.phase = 0; this.p = {hy: 0, hz: 0, pitch: 0, neck: 0, head: 0, roll: 0, lid: 0, tail: 0, hyaw: 0, fz: 0, slope: 0, side: 0};
    this.mix = {walk: 1, trot: 0, gallop: 0, air: 0, moving: 0}; this.look = 0; this.lookY = 0; this.lookNow = 0; this.lookYNow = 0; this.wag = .2; this.wagNow = .2; this.jaw = 0; this.jawNow = 0; this.barkT = 9; this.shakeT = 9; this.pawT = 9; this.blink = 2; this.turnNow = 0; this.earNow = 0; this.foot = [];
    this.legs = LEGS.map(([a, s], i) => {
      const U = r[a + 'U' + s], L = r[a + 'L' + s], F = r[a + 'F' + s], tip = V(F.x, 0, F.z + (a === 'f' ? .045 : .053) * this.S);
      return {a, s, i, U, L, F, tip, d1: L.clone().sub(U), d2: F.clone().sub(L), d3: tip.clone().sub(F), l1: L.distanceTo(U), l2: F.distanceTo(L), cur: tip.clone(), pit: 0, down: true, parent: a === 'f' ? 'chest' : 'hips', gy: 0};
    });
    this.legLen = r.fUL.y; this.M = {}; for (const b of ['hips', 'spine', 'chest']) this.M[b] = {p: V(), q: Q()};
    this.onStep = null;
  }
  bark() { this.barkT = 0; } shake() { this.shakeT = 0; } pawSwipe() { this.pawT = 0; }
  /// s: {speed, turn, mode, air, vy, ground(x,z)->height in model space, slope, cold}
  update(dt, s) {
    dt = min(dt, .1); this.t += dt; const {p, mix, S, m, r, t} = this, B = m.bones, k = 1 - exp(-dt * 9), kf = 1 - exp(-dt * 16);
    const mode = s.mode || 'stand', P = POSE[mode] || POSE.stand, v = abs(s.speed) / S, still = mode !== 'stand' && mode !== 'sniff';
    // Postures
    for (const c of ['hy', 'hz', 'pitch', 'neck', 'head', 'roll', 'tail', 'hyaw', 'fz']) p[c] += ((P[c] || 0) - p[c]) * (c === 'roll' ? k * .6 : k);
    const leg = this.legLen / (.42 * S);
    this.blink -= dt; if (this.blink < -.14) this.blink = 1.5 + 3.5 * abs(sin(t * 7.3 + this.seed));
    p.lid += (max(P.lid || 0, this.blink < 0 ? 1 : 0, s.tired ? .45 : 0) - p.lid) * (1 - exp(-dt * 28));
    // Gait weights by speed relative to size
    const moving = ss(.08, .5, v) * (still ? 0 : 1); mix.moving += (moving - mix.moving) * k;
    const hop = this.gaitSet === 'hop', gal = hop ? 1 : ss(5.2, 7, v), tro = hop ? 0 : ss(1.9, 2.8, v) * (1 - gal);
    mix.gallop += (gal - mix.gallop) * k * .7; mix.trot += (tro - mix.trot) * k * .7; mix.walk = max(0, 1 - mix.gallop - mix.trot); mix.air += ((s.air ? 1 : 0) - mix.air) * kf;
    const G = [GAITS.walk, GAITS.trot, hop ? GAITS.hop : GAITS.gallop], W = [mix.walk, mix.trot, mix.gallop], g = c => W[0] * G[0][c] + W[1] * G[1][c] + W[2] * G[2][c];
    const legK = lerp(1, leg, .7), stride = g('stride') * S * legK * (.75 + .25 * clamp(v / 4)), duty = g('duty'), lift = g('lift') * S * legK;
    const sp = s.speed; this.phase = (this.phase + dt * sp / stride + 10) % 1; const ph = this.phase * TAU, mv = mix.moving;
    this.turnNow += (clamp(s.turn || 0, -3, 3) - this.turnNow) * k;
    // Trunk
    const breathe = sin(t * (mode === 'sleep' ? 1.5 : s.pant ? 9 : 2.6)) * (mode === 'sleep' ? .007 : .0035), galW = mix.gallop * mv;
    let shakeR = 0; if (this.shakeT < 1.1) { this.shakeT += dt; shakeR = sin(this.shakeT * 42) * .32 * sin(clamp(this.shakeT / 1.1) * PI); }
    let dig = mode === 'dig' ? 1 : 0;
    const bob = (g('bob') * -cos(ph * (galW > .5 ? 1 : 2)) * mv) * S, slope = clamp(s.slope || 0, -.7, .7); p.slope += (slope - p.slope) * k; p.side += (clamp(s.side || 0, -.4, .4) - p.side) * k;
    const flex = sin(ph) * galW, air = mix.air, vy = clamp((s.vy || 0) * .10, -.5, .5) * air, paddle = mode === 'swim' ? 1 : 0;
    const hips = B.hips; hips.position.copy(r.hips); hips.position.y += (p.hy * lerp(1, leg, .95) + breathe * .6) * S + bob - (p.hy < -.2 ? p.hy * .0 : 0) - .02 * S * galW; hips.position.z += p.hz * S;
    if (p.roll > .3) hips.position.y += .02 * S;
    hips.quaternion.setFromEuler(e0.set(p.pitch - p.slope * (1 - min(1, abs(p.roll))) + flex * .16 - vy + dig * sin(t * 24) * .02 + paddle * sin(t * 7) * .02, sin(ph) * .05 * mv * (1 - galW) + dig * sin(t * 12) * .05, p.roll + p.side * .7 + shakeR + this.turnNow * -.05 * mv + sin(ph) * .03 * mv, 'YXZ'));
    const bend = clamp(this.turnNow * .11 * (.4 + mv * .6), -.3, .3), sl = mode === 'sleep' || mode === 'lie' ? .12 : 0;
    B.spine.quaternion.setFromEuler(e0.set(-flex * .17 + (P.hind === 'sit' ? .10 : 0), bend + sl, -shakeR * .4));
    B.chest.quaternion.setFromEuler(e0.set(-flex * .15 + breathe * 2 + (P.hind === 'sit' ? .12 : 0), bend + sl, -shakeR * 1.1));
    // Model-space trunk for the leg solver
    const M = this.M; M.hips.p.copy(hips.position); M.hips.q.copy(hips.quaternion);
    for (const [b, a] of [['spine', 'hips'], ['chest', 'spine']]) { M[b].p.copy(r[b]).sub(r[a]).applyQuaternion(M[a].q).add(M[a].p); M[b].q.copy(M[a].q).multiply(B[b].quaternion); }
    // Neck and head
    let bk = 0; if (this.barkT < .42) { this.barkT += dt; bk = sin(clamp(this.barkT / .42) * PI); }
    this.lookNow += (clamp(this.look, -1.25, 1.25) - this.lookNow) * k * .7; this.lookYNow += (clamp(this.lookY, -.6, .6) - this.lookYNow) * k * .7;
    const sniffW = mode === 'sniff' || mode === 'eat', nod = sin(ph * 2 + .6) * .035 * mv * (1 - galW) + (sniffW ? sin(t * 7) * .035 : 0) + dig * sin(t * 24) * .06, trunkPitch = p.pitch - p.slope;
    const lk = this.lookNow, upFix = -(mode === 'stand' ? trunkPitch : 0) * .8, lowHead = clamp(v / 9) * .30 * (mode === 'stand' ? 1 : 0);
    B.neck.quaternion.setFromEuler(e0.set(p.neck + nod + upFix * .5 + lowHead - bk * .15 - this.lookYNow * .5 - flex * .08, lk * .45 + bend + p.hyaw + (sniffW ? sin(t * 1.7) * .10 : 0), 0, 'YXZ'));
    B.head.quaternion.setFromEuler(e0.set(p.head + upFix * .5 - lowHead * .8 - bk * .22 - this.lookYNow * .5 - nod * .5 - vy * .4, lk * .5 + p.hyaw * .6, shakeR * 1.6 + sin(t * .37 + this.seed) * .05 + (s.tilt || 0), 'YXZ'));
    const chew = mode === 'eat' ? .12 + .14 * abs(sin(t * 8)) : 0; this.jawNow += ((s.pant ? .30 + .05 * sin(t * 9) : 0) + chew + bk * .42 + (mode === 'howl' ? .28 : 0) - this.jawNow) * kf;
    B.jaw.quaternion.setFromAxisAngle(X, -.31 + this.jawNow * 1.15);   // the sculpt rests slightly open
    B.tongue.scale.setScalar(clamp((this.jawNow - .04) * 8, .05));
    for (const n of ['L', 'R']) { const sg = n === 'L' ? 1 : -1; B['lid' + n].quaternion.setFromAxisAngle(X, p.lid * 2.15);
      this.earNow += ((clamp(v / 9) * .55 + (s.pinned || 0) + (P.lid ? .25 : 0)) - this.earNow) * k * .5; const fl = sin(ph * 2) * .10 * mv + shakeR * .8 + (sin(t * 1.1 + sg * 2 + this.seed) > .985 ? .25 : 0);
      B['ear' + n].quaternion.setFromEuler(e0.set(-this.earNow - fl * .6, 0, sg * (-this.earNow * .25 - fl * .4))); }
    // Tail
    this.wagNow += (this.wag - this.wagNow) * k * .5; const wa = this.wagNow, ws = sin(t * lerp(5, 15, clamp(wa)));
    for (let i = 1; i <= 4; i++) { if (!B['tail' + i]) continue; const w = sin(t * lerp(5, 15, clamp(wa)) - i * .5) * wa * .34 + (i === 1 ? -bend : 0) + shakeR * .5; B['tail' + i].quaternion.setFromEuler(e0.set((i === 1 ? p.tail * .55 * (p.pitch < -.3 ? .55 : .3) : 0) - galW * .10 + sin(ph * 2 - i) * .05 * mv, w, w * .4)); }
    if (this.pawT < .5) this.pawT += dt;
    // Legs
    for (const L of this.legs) {
      const fr = L.a === 'f', off = W[0] * G[0].off[L.i] + W[1] * G[1].off[L.i] + W[2] * G[2].off[L.i], c = (this.phase + off) % 1, sg = L.s === 'L' ? 1 : -1;
      const tgt = v0.copy(L.tip); let fp = 0, lf = 0, contact = true;
      const st = fr ? P.fore : P.hind, amp = stride * duty * .5;
      if (st === 'sit') { tgt.set(L.tip.x * 1.25, 0, L.U.z + .20 * S); fp = -.62; }
      else if (st === 'lie') { if (fr) { tgt.set(L.tip.x * 1.05, 0, L.U.z + .235 * S * leg ** .5); fp = -1.2; } else { tgt.set(L.tip.x * 1.7, 0, L.U.z + .19 * S); fp = -.75; } }
      else if (st === 'air') { tgt.copy(L.U).addScaledVector(Y, -.23 * S); tgt.z += (fr ? .06 : .03) * S + sin(t * 3 + L.i * 1.7) * .035 * S; fp = 1.0; contact = false; }
      else if (st === 'paddle') { const c2 = (t * 1.5 + off) % 1 * TAU; tgt.y += (.12 + .07 * sin(c2)) * S; tgt.z += (.03 + .13 * cos(c2)) * S; fp = .5 + .5 * sin(c2); contact = false; }
      else if (st === 'bow') { tgt.z += .20 * S; fp = -1.1; }
      else {
        if (mv > .01) {
          if (c < duty) { const u = c / duty; tgt.z += lerp(amp, -amp, u) * mv; fp = ss(.7, 1, u) * .5 * mv; }
          else { const u = (c - duty) / (1 - duty), e = u * u * (3 - 2 * u); tgt.z += lerp(-amp, amp, e) * mv; lf = sin(u * PI) * lift * mv * (fr ? 1 : .85); fp = sin(clamp(u * 1.25) * PI) * (fr ? 1.25 : .8) * mv; contact = lf < .01; }
          tgt.x -= this.turnNow * .015 * S * mv * (fr ? -1 : 1);
        }
        if (fr) tgt.z += p.fz * S;
        if (dig && fr) { const u = (t * 3.4 + (sg > 0 ? 0 : .5)) % 1; tgt.z += lerp(.12, -.10, u < .5 ? u * 2 : 2 - u * 2) * S; lf = u > .5 ? .10 * S * sin((u - .5) * TAU) : -.015 * S; fp = u > .5 ? 1 : .25; }
        if (fr && sg < 0 && this.pawT < .5) { const u = this.pawT / .5; tgt.z += sin(u * PI) * .20 * S; lf = sin(u * PI) * .16 * S; fp = .4; }
      }
      if (air > .01) { const a = air, ext = clamp((s.vy || 0) * .12, -1, 1); tgt.z += (fr ? .10 + .05 * ext : -.10 - .10 * ext) * S * a; lf = lerp(lf, (fr ? .16 : .13) * S * legK * (1 - abs(ext) * .5), a); fp = lerp(fp, fr ? 1.1 : .7, a); contact = contact && a < .3; }
      let gy = 0; if (contact && s.ground && !paddle) gy = clamp(s.ground(tgt.x, tgt.z), -.28 * S, .32 * S); L.gy += (gy - L.gy) * kf; tgt.y += lf + L.gy;
      if (P.roll || p.roll > .4) { const w = clamp(p.roll / 2.85); v1.copy(tgt).sub(r.hips).applyAxisAngle(Z, p.roll); v1.add(hips.position); tgt.lerp(v1, w); }
      // Smooth posture changes, but track the gait tightly
      const kk = mv > .3 || dig || this.pawT < .5 ? 1 - exp(-dt * 40) : 1 - exp(-dt * 11); L.cur.lerp(tgt, kk); L.pit += (fp - L.pit) * kk;
      const dn = c < duty && mv > .4; if (dn && !L.down && this.onStep && !s.air) this.onStep(L); L.down = dn;
      // Hip or shoulder in model space
      const par = M[L.parent], hip = v1.copy(L.U).sub(r[L.parent]).applyQuaternion(par.q).add(par.p);
      // Ankle position from the foot's pitch
      const fq = q0.setFromAxisAngle(X, L.pit); if (p.roll > .05) fq.premultiply(q1.setFromAxisAngle(Z, p.roll));
      const ank = v2.copy(L.d3).applyQuaternion(fq).negate().add(L.cur);
      const d = v3.copy(ank).sub(hip); let D = d.length(); const mx = (L.l1 + L.l2) * .998, mn = abs(L.l1 - L.l2) * 1.05 + .005; const D1 = clamp(D, mn, mx); d.multiplyScalar(1 / D); if (D > mx) ank.copy(hip).addScaledVector(d, D1);
      const ca = clamp((L.l1 * L.l1 + D1 * D1 - L.l2 * L.l2) / (2 * L.l1 * D1), -1, 1), sa = Math.sqrt(1 - ca * ca);
      pole.set(st === 'lie' && !fr ? sg * .25 : sg * .06, st === 'lie' || st === 'sit' ? .35 : 0, fr ? -1 : 1); if (p.roll > .05) pole.applyAxisAngle(Z, p.roll); pole.addScaledVector(d, -pole.dot(d)).normalize();
      const kneeDir = v4.copy(d).multiplyScalar(ca).addScaledVector(pole, sa);
      const qU = q1.setFromUnitVectors(v0.copy(L.d1).normalize(), kneeDir); const qUw = this._qu ??= Q(); qUw.copy(qU);
      const knee = kneeDir.multiplyScalar(L.l1).add(hip), qL = this._ql ??= Q(); qL.setFromUnitVectors(v0.copy(L.d2).normalize(), pole.copy(ank).sub(knee).normalize());
      B[L.a + 'U' + L.s].quaternion.copy(q2.copy(par.q).invert().multiply(qUw)); B[L.a + 'L' + L.s].quaternion.copy(q2.copy(qUw).invert().multiply(qL)); B[L.a + 'F' + L.s].quaternion.copy(q2.copy(qL).invert().multiply(q0));
    }
    if (m.furMesh) { const u = m.u.uSway.value; v0.set(sin(t * 2.1) * .06 - this.turnNow * .10, bob * -6 / S * .3 - vy, -clamp(v / 8) * .35 + sin(t * 1.3) * .05); u.lerp(v0, k); }
  }
}

export class BirdRig {
  constructor(model, {seed = 0} = {}) { this.m = model; this.S = model.head.S; this.t = seed * 9.1; this.seed = seed; this.fly = 0; this.ph = 0; this.peck = 0; this.sitN = 0; }
  bark() { this.call = .4; }
  update(dt, s) {
    this.t += dt; const {m, S, t} = this, B = m.bones, r = m.rest, k = 1 - exp(-dt * 8); this.fly += ((s.mode === 'fly' ? 1 : 0) - this.fly) * k; const f = this.fly;
    const flapRate = 7 + 1.4 / S, fl = s.glide ? .12 : 1, w = sin(t * flapRate) * .85 * fl + .12;
    this.ph += dt * s.speed / (S * .55); const mv = clamp(s.speed / (S * 2)) * (1 - f), sit = s.mode === 'sleep' || s.mode === 'swim' ? 1 : 0; this.sitN += (sit - this.sitN) * k;
    B.hips.position.copy(r.hips); B.hips.position.y += abs(sin(this.ph * PI)) * .05 * S * mv + sin(t * flapRate + PI) * .06 * S * f * fl - this.sitN * m.head.legH * .8;
    B.hips.quaternion.setFromEuler(e0.set((s.pitch || 0) * f - .05 * f + sin(t * 2) * .01, 0, (s.bank || 0) * f + sin(this.ph * PI) * .06 * mv));
    const pk = s.mode === 'eat' ? ss(.2, .8, sin(t * 7) * .5 + .5) : 0; this.peck += (pk - this.peck) * (1 - exp(-dt * 25)); const lk = sin(floor(t * 1.3 + this.seed) * 12.9) * .7 * (1 - f) * (1 - this.peck) * (s.mode === 'sleep' ? 0 : 1); this.lk = (this.lk || 0) + (lk - (this.lk || 0)) * (1 - exp(-dt * 20));
    B.neck.quaternion.setFromEuler(e0.set(this.peck * 1.35 + f * .5 + (s.mode === 'sleep' ? .3 : 0), this.lk * .4, 0)); B.head.quaternion.setFromEuler(e0.set(-f * .45 + this.peck * .3 + (s.mode === 'sleep' ? .4 : 0) + sin(this.ph * TAU) * .12 * mv, this.lk * .6 + (s.mode === 'sleep' ? 1.2 : 0), 0));
    B.tail1.quaternion.setFromEuler(e0.set(-f * .05 + (s.mode === 'fly' ? 0 : sin(t * 3 + this.seed) > .93 ? .2 : 0), 0, 0));
    for (const n of ['L', 'R']) { const g = n === 'L' ? 1 : -1;
      const lift = lerp(0, w, f), fold = 1 - f;
      B['wing' + n].quaternion.setFromEuler(e0.set(0, g * fold * 1.28, g * (lift * .8 - fold * .35), 'YXZ')); B['wtip' + n].quaternion.setFromEuler(e0.set(0, g * fold * .32, g * (sin(t * flapRate - .8) * .55 * f * fl - fold * .1)));
      const sw = sin(this.ph * TAU * .5 + (g > 0 ? 0 : PI)) * .55 * mv; B['leg' + n].quaternion.setFromAxisAngle(X, s.mode === 'swim' ? sin(t * 6 + g) * .5 + .6 : -sw + f * 1.35 + (this.sitN - 0) * .0); B['leg' + n].scale.y = lerp(1, .25, this.sitN); }
  }
}
export const makeRig = (model, o) => model.head.kind === 'bird' ? new BirdRig(model, o) : new QuadRig(model, o);
