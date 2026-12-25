// Ground: chunked height field with eight blended photo materials.
import * as THREE from 'three';
import {HALF, CELL, N} from '../sim/world.js'; import {env} from './shared.js';
const LAYERS = ['leafy_grass', 'forrest_ground_01', 'rock_face_03', 'coast_sand_01', 'brown_mud_dry', 'brown_mud', 'snow_02', 'grassy_cobblestone'], Q = 64;
async function arrayTexture(suffix, size, srgb, loader) {
  const data = new Uint8Array(size * size * 4 * LAYERS.length), cv = document.createElement('canvas'); cv.width = cv.height = size; const cx = cv.getContext('2d', {willReadFrequently: true});
  const imgs = await Promise.all(LAYERS.map(l => loader(`assets/tex/${l}_${suffix}.webp`))); imgs.forEach((im, i) => { cx.drawImage(im, 0, 0, size, size); data.set(cx.getImageData(0, 0, size, size).data, i * size * size * 4); });
  const t = new THREE.DataArrayTexture(data, size, size, LAYERS.length); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; }; return t;
}
export class Terrain {
  constructor(world) { this.w = world; this.group = new THREE.Group(); this.uGrass = {value: new THREE.Color(1, 1, 1)}; this.uForest = {value: new THREE.Color(1, 1, 1)};
    const f = new Float32Array(N * N); f.set(world.h); this.heightTex = new THREE.DataTexture(f, N, N, THREE.RedFormat, THREE.FloatType); this.heightTex.needsUpdate = true; }
  async load(size, loader) { const [d, n] = await Promise.all([arrayTexture('d', size, true, loader), arrayTexture('n', size, false, loader)]); this.build(d, n); }
  build(tD, tN) {
    const m = this.mat = new THREE.MeshStandardMaterial({roughness: .95}); m.onBeforeCompile = s => {
      Object.assign(s.uniforms, env, {tD: {value: tD}, tN: {value: tN}, uGrass: this.uGrass, uForest: this.uForest});
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 w0; attribute vec4 w1; varying vec4 vW0; varying vec4 vW1; varying vec3 vP; varying vec3 vNw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW0 = w0; vW1 = w1; vP = position; vNw = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
precision highp sampler2DArray; uniform sampler2DArray tD; uniform sampler2DArray tN; uniform vec3 uGrass; uniform vec3 uForest; uniform float uSnow; uniform float uWetG;
varying vec4 vW0; varying vec4 vW1; varying vec3 vP; varying vec3 vNw; vec3 gN; float gR;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
void layer(int i, float w, vec2 uv, float sc, float far, inout vec3 c, inout vec2 n, inout float r, inout float t){
  if (w < .012) return; vec2 a = uv * sc, dx = dFdx(a), dy = dFdy(a); vec4 d = vec4(0.), m = vec4(0.);
  if (far < .98) { d += textureGrad(tD, vec3(a, float(i)), dx, dy) * (1.-far); m += textureGrad(tN, vec3(a, float(i)), dx, dy) * (1.-far); }
  if (far > .02) { float k = .19; d += textureGrad(tD, vec3(a*k+.37, float(i)), dx*k, dy*k) * far; m += textureGrad(tN, vec3(a*k+.37, float(i)), dx*k, dy*k) * far; }
  if (i == 0) d.rgb *= uGrass; else if (i == 1) d.rgb *= uForest; else if (i == 6) d.rgb = mix(vec3(dot(d.rgb, vec3(.33))), d.rgb, .4) * 1.45;
  float lum = dot(d.rgb, vec3(.33)); float q = w * w * (.25 + lum * 1.6); c += d.rgb * q; n += (m.xy * 2. - 1.) * q; r += m.z * q; t += q; }`)
        .replace('#include <map_fragment>', `
float dst = length(vViewPosition), farK = smoothstep(14., 55., dst); vec3 wn = normalize(vNw);
float mac = vn(vP.xz * .045) * .6 + vn(vP.xz * .17) * .4;
vec4 a0 = vW0, a1 = vW1; float sn = uSnow * smoothstep(.55, .9, wn.y) * smoothstep(.1, 1.2, vP.y) * smoothstep(1.05 - uSnow, 1.25 - uSnow, .25 + mac + .25 * vn(vP.xz * 2.3));
a0 *= 1. - sn; a1 *= 1. - sn; a1.z += sn;
vec3 c = vec3(0.); vec2 nn = vec2(0.); float r = 0., t = 1e-4; vec2 uv = vP.xz; vec2 ruv = abs(wn.x) > abs(wn.z) ? vP.zy : vP.xy; if (wn.y > .8) ruv = uv;
layer(0, a0.x, uv, .42, farK, c, nn, r, t); layer(1, a0.y, uv, .38, farK, c, nn, r, t); layer(2, a0.z, ruv, .17, farK * .8, c, nn, r, t); layer(3, a0.w, uv, .4, farK, c, nn, r, t);
layer(4, a1.x, uv, .45, farK, c, nn, r, t); layer(5, a1.y, uv, .5, farK, c, nn, r, t); layer(6, a1.z, uv, .3, farK, c, nn, r, t); layer(7, a1.w, uv, .36, farK * .5, c, nn, r, t);
c /= t; nn /= t; gR = r / t; c *= mix(.78, 1.18, mac);
float shoreW = smoothstep(.75, .1, vP.y) * smoothstep(-6., -.2, vP.y + 5.); float wetK = max(uWetG * (1. - a1.z), shoreW * .8); c *= mix(1., .58, wetK); gR = mix(gR, .38, wetK * .8); if (vP.y < 0.) c *= mix(vec3(1.), vec3(.5, .78, .8), clamp(-vP.y * .5, 0., 1.));
gN = normalize(wn + (vec3(nn.x, 0., -nn.y)) * .9 * (1. - farK * .4)); diffuseColor.rgb = c;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(.55 + gR * .45, gR, wetK), .2, 1.);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);');
    };
    // Shared index buffers per level of detail, with skirts hiding the seams
    const V = Q + 1, ix = this.ix = [1, 2, 4, 8].map(st => { const a = []; for (let j = 0; j < Q; j += st) for (let i = 0; i < Q; i += st) { const p = j * V + i, q = p + st, r = p + st * V, s = r + st; a.push(p, r, q, q, r, s); } const edge = (f, o, flip) => { for (let i = 0; i < Q; i += st) { const p = f(i), q = f(i + st), P = V * V + o + i, R = P + st; flip ? a.push(p, P, q, q, P, R) : a.push(p, q, P, q, R, P); } }; edge(i => i, 0, 0); edge(i => Q * V + i, V, 1); edge(i => i * V, V * 2, 1); edge(i => i * V + Q, V * 3, 0); return new THREE.BufferAttribute(new Uint16Array(a), 1); });
    const H = this.w.h, B = this.w.biome, chunks = this.chunks = [], C = (N - 1) / Q; const g = (i, j) => H[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
    for (let cj = 0; cj < C; cj++) for (let ci = 0; ci < C; ci++) { const n = V * V + V * 4, P = new Float32Array(n * 3), Nn = new Int8Array(n * 4), W0 = new Uint8Array(n * 4), W1 = new Uint8Array(n * 4); let lo = 1e9, hi = -1e9;
      const put = (k, i, j, drop) => { const gi = ci * Q + i, gj = cj * Q + j, h = g(gi, gj), nx = g(gi - 1, gj) - g(gi + 1, gj), nz = g(gi, gj - 1) - g(gi, gj + 1), l = Math.hypot(nx, 4, nz); P.set([gi * CELL - HALF, h - drop, gj * CELL - HALF], k * 3); Nn.set([nx / l * 127, 508 / l, nz / l * 127], k * 4); const b = (gj * N + gi) * 8; W0.set(B.subarray(b, b + 4), k * 4); W1.set(B.subarray(b + 4, b + 8), k * 4); lo = Math.min(lo, h); hi = Math.max(hi, h); };
      for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) put(j * V + i, i, j, 0); for (let i = 0; i < V; i++) { put(V * V + i, i, 0, 6); put(V * V + V + i, i, Q, 6); put(V * V + V * 2 + i, 0, i, 6); put(V * V + V * 3 + i, Q, i, 6); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 4, true)); geo.setAttribute('w0', new THREE.BufferAttribute(W0, 4, true)); geo.setAttribute('w1', new THREE.BufferAttribute(W1, 4, true)); geo.setIndex(ix[0]);
      const S = Q * CELL, cx = ci * S - HALF + S / 2, cz = cj * S - HALF + S / 2; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (lo + hi) / 2, cz), Math.hypot(S * .72, (hi - lo) / 2 + 3)); const mesh = new THREE.Mesh(geo, m); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; chunks.push({mesh, cx, cz, l: 0}); this.group.add(mesh); }
  }
  update(x, z, detail = 1) { for (const c of this.chunks) { const d = Math.max(Math.abs(x - c.cx), Math.abs(z - c.cz)) / 128, l = d < .55 + .4 * detail ? 0 : d < 1.1 + .8 * detail ? 1 : d < 2 + 3 * detail ? 2 : 3; if (l !== c.l) { c.l = l; c.mesh.geometry.setIndex(this.ix[l]); } } }
}
