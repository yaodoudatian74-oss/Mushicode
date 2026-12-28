// Loads the binaries written by tools/sculpt.py and builds furred, skinned animals.
import * as THREE from 'three';
import {seasonPatch} from './shared.js';

export async function loadAnimal(url) {
  const buf = await (await fetch(url)).arrayBuffer(), n = new Uint32Array(buf, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
  const T = {position: [Int16Array, 3, true], normal: [Int8Array, 3, true], color: [Uint8Array, 3, true], fur: [Uint8Array, 2, true],
    skinIndex: [Uint8Array, 4, false], skinWeight: [Uint8Array, 4, true]};
  head.geos = head.lods.map(l => {
    const g = new THREE.BufferGeometry();
    for (const k in T) { const [A, s, norm] = T[k]; g.setAttribute(k, new THREE.BufferAttribute(new A(buf.slice(at + l[k][0], at + l[k][0] + l[k][1] * A.BYTES_PER_ELEMENT)), s, norm)); }
    // int16 positions cannot carry a scale through skinning, so expand them.
    const q = g.attributes.position.array, p = new Float32Array(q.length); for (let i = 0; i < q.length; i++) p[i] = q[i] / 32767 * l.scale;
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(at + l.index[0], at + l.index[0] + l.index[1] * 2)), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, head.height * .6, 0), head.height * 2.4);
    return g;
  });
  return head;
}

let strandTex;
/// Tileable 3D noise: R is strand height, G is clump tint.
function strands() {
  if (strandTex) return strandTex;
  const N = 64, a = new Float32Array(N ** 3), d = new Uint8Array(N ** 3 * 2); let s = 7;
  const rnd = () => (s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (s >>> 0) / 2 ** 32);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  const G = 8, c = new Float32Array(G ** 3).map(rnd), w = i => (i + G) % G;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = x + y * N + z * N * N, fx = x / N * G, fy = y / N * G, fz = z / N * G, ix = fx | 0, iy = fy | 0, iz = fz | 0; let v = 0;
    for (let k = 0; k < 8; k++) { const dx = k & 1, dy = k >> 1 & 1, dz = k >> 2; v += c[w(ix + dx) + w(iy + dy) * G + w(iz + dz) * G * G] * (dx ? fx - ix : 1 - fx + ix) * (dy ? fy - iy : 1 - fy + iy) * (dz ? fz - iz : 1 - fz + iz); }
    d[i * 2] = a[i] * 255; d[i * 2 + 1] = v * 255;
  }
  strandTex = new THREE.Data3DTexture(d, N, N, N); strandTex.format = THREE.RGFormat;
  strandTex.wrapS = strandTex.wrapT = strandTex.wrapR = THREE.RepeatWrapping;
  strandTex.magFilter = THREE.LinearFilter; strandTex.minFilter = THREE.LinearMipmapLinearFilter; strandTex.generateMipmaps = true; strandTex.unpackAlignment = 1; strandTex.needsUpdate = true;
  return strandTex;
}

export function baseMaterial(u) {
  const m = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .92});
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 fur; varying vec2 vFur; varying vec3 vRest; uniform float uGrow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2)); vFur = fur; vRest = position; if (uGrow > 0.) transformed += normal * fur.x * .1 * uGrow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vFur; varying vec3 vRest; uniform vec3 uTint; uniform float uDirt; uniform float uWet; uniform highp sampler3D uStrand; uniform float uShelled; uniform vec3 uEye;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float haired = step(.004, vFur.x); diffuseColor.rgb *= mix(vec3(1.), uEye, step(.985, vFur.y));
diffuseColor.rgb *= mix(vec3(1.), uTint, haired);
float cl = texture(uStrand, vRest * 9.).g;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23,.16,.10), haired * uDirt * smoothstep(.75 - uDirt * .5, 1., cl + .25 - vRest.y * .3));
diffuseColor.rgb *= mix(1., .72, haired * uWet);
diffuseColor.rgb *= mix(1., .62, haired * uShelled * smoothstep(.02,.2,vFur.x));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(.42, .06, smoothstep(.6, 1., vFur.y)), min(vFur.y * 1.6, 1.)); roughnessFactor = mix(roughnessFactor, .45, uWet * haired);');
  };
  m.customProgramCacheKey = () => 'animal-base'; return m;
}

export function furMaterial(u) {
  const m = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .8, transparent: true, depthWrite: false});
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 fur; attribute float shell; varying vec2 vFur; varying vec3 vRest; varying float vH; varying float vWY; uniform float uLen; uniform vec3 uSway; uniform float uWet;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vColor.rgb = pow(vColor.rgb, vec3(2.2)); vFur = fur; vRest = position; vH = shell;
float L = fur.x * .1 * uLen * mix(1., .45, uWet);
vec3 comb = vec3(0., -.55 - uWet, -.75) + uSway; comb -= normal * dot(comb, normal) * .8;
transformed += (normal * shell + comb * shell * shell * .62) * L;`).replace('#include <project_vertex>', '#include <project_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.)).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vFur; varying vec3 vRest; varying float vH; varying float vWY; uniform vec3 uTint; uniform float uDirt; uniform float uWet; uniform highp sampler3D uStrand; uniform float uDensity;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vFur.x < .012 || vWY < .0) discard;
float longF = smoothstep(.06, .22, vFur.x); float stR = mix(texture(uStrand, vRest * uDensity * 2.1).r, texture(uStrand, vRest * uDensity).r, longF); float clump = texture(uStrand, vRest * 9.).g;
float tall = clamp((stR - .5) * 2.1 + .5, 0., 1.) * mix(.72, 1.05, clump);
float a = smoothstep(vH - .10, vH + .22, tall + .12 * (1. - vH));
if (a < .03) discard;
diffuseColor.a = a * (1. - vH * .25);
diffuseColor.rgb *= uTint * mix(.60, 1.12, pow(vH, .7)) * mix(.90, 1.06, clump);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23,.16,.10), uDirt * smoothstep(.75 - uDirt * .5, 1., clump + .25 - vRest.y * .3));
diffuseColor.rgb *= mix(1., .72, uWet);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
// Light scattering through the coat's edge
float rimF = pow(1. - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 2.5);
reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * rimF * vH * .5;`);
  };
  m.customProgramCacheKey = () => 'animal-fur'; return m;
}

const furGeo = new Map();
function shelled(geo, shells) {
  const key = geo.uuid + shells; if (furGeo.has(key)) return furGeo.get(key);
  // Bald triangles need no shells
  const g = new THREE.InstancedBufferGeometry(), f = geo.attributes.fur, idx = geo.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) if (Math.max(f.getX(idx[i]), f.getX(idx[i + 1]), f.getX(idx[i + 2])) > .012) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(keep), 1)); g.boundingSphere = geo.boundingSphere;
  g.setAttribute('shell', new THREE.InstancedBufferAttribute(new Float32Array(shells).map((_, i) => (i + 1) / shells), 1)); g.instanceCount = shells;
  furGeo.set(key, g); return g;
}

/// One animal in the scene.
export class AnimalModel {
  constructor(head, {shells = 0, lod = 0, tint = 0xffffff, shadow = true, density = 7} = {}) {
    this.head = head; this.group = new THREE.Group(); this.bones = {}; this.rest = {};
    const list = [];
    for (const [name, parent, pos] of head.bones) {
      const b = new THREE.Bone(); b.name = name; const p = new THREE.Vector3(...pos); this.rest[name] = p; this.bones[name] = b; list.push(b);
      if (parent) { this.bones[parent].add(b); b.position.copy(p).sub(this.rest[parent]); } else { b.position.copy(p); this.root = b; }
    }
    const inv = head.bones.map(b => new THREE.Matrix4().makeTranslation(-b[2][0], -b[2][1], -b[2][2]));
    this.skeleton = new THREE.Skeleton(list, inv); this.group.add(this.root);
    this.u = {uTint: {value: new THREE.Color(tint)}, uDirt: {value: 0}, uWet: {value: 0}, uStrand: {value: strands()}, uLen: {value: 1}, uSway: {value: new THREE.Vector3()}, uDensity: {value: density / Math.min(1, head.S * 1.15)}, uGrow: {value: 0}, uShelled: {value: 0}, uEye: {value: new THREE.Color(1, 1, 1)}};
    this.base = new THREE.SkinnedMesh(head.geos[lod], baseMaterial(this.u)); this.base.castShadow = shadow; this.base.receiveShadow = true; this.base.frustumCulled = false;
    this.base.bind(this.skeleton, new THREE.Matrix4()); this.base.bindMode = 'attached'; this.group.add(this.base);
    this.setShells(shells); this.setLod(lod);
  }
  setShells(n) {
    if (n === this.shells) return; this.shells = n; if (this.furMesh) { this.group.remove(this.furMesh); this.furMesh = null; }
    this.u.uShelled.value = n ? 1 : 0; this.u.uGrow.value = n ? 0 : .75;
    if (n) { this.furMat ??= furMaterial(this.u); const f = this.furMesh = new THREE.SkinnedMesh(shelled(this.base.geometry, n), this.furMat); f.bind(this.skeleton, new THREE.Matrix4()); f.frustumCulled = false; f.receiveShadow = true; f.renderOrder = 2; this.group.add(f); }
  }
  setLod(l) { const g = this.head.geos[Math.min(l, this.head.geos.length - 1)]; if (this.base.geometry !== g) { this.base.geometry = g; if (this.shells) { const n = this.shells; this.shells = -1; this.setShells(n); } } }
  dispose() { this.base.material.dispose(); this.furMat?.dispose(); this.skeleton.dispose(); }
}
