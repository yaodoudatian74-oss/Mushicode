// Uniforms and shader patches shared by everything that stands outdoors.
import * as THREE from 'three';
export const env = {
  uTime: {value: 0}, uWind: {value: 1}, uSnow: {value: 0}, uWetG: {value: 0}, uSeason: {value: 0},
  uSunDir: {value: new THREE.Vector3(0, 1, 0)}, uNight: {value: 0},
  uFogSun: {value: new THREE.Color(1, .9, .7)},
};
/// Adds settled snow and rain darkening to a standard material.
export function seasonPatch(m, {snow = 1, sway = 0, tint = false, key = ''} = {}) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r); Object.assign(s.uniforms, env);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWind; varying vec3 vUpN; varying vec3 vWP;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
vUpN = inverseTransformDirection(transformedNormal, viewMatrix);`)
      .replace('#include <project_vertex>', `vec4 wpS = vec4(transformed, 1.);
#ifdef USE_INSTANCING
wpS = instanceMatrix * wpS;
#endif
wpS = modelMatrix * wpS; vWP = wpS.xyz;
${sway ? `float swA = ${sway.toFixed(3)} * uWind * max(transformed.y, 0.); vec3 swO = vec3(sin(uTime * 1.4 + wpS.x * .3 + wpS.z * .2) + .4 * sin(uTime * 4.3 + wpS.x * 1.7), 0., cos(uTime * 1.1 + wpS.z * .3)) * swA;` : 'vec3 swO = vec3(0.);'}
vec4 mvPosition = viewMatrix * vec4(wpS.xyz + swO, 1.); gl_Position = projectionMatrix * mvPosition;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow; uniform float uWetG; varying vec3 vUpN; varying vec3 vWP;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float snA = uSnow * ${snow.toFixed(2)} * smoothstep(.35, .8, normalize(vUpN).y * (gl_FrontFacing ? 1. : 1.) + .25 * uSnow - .15);
diffuseColor.rgb = mix(diffuseColor.rgb * mix(1., .72, uWetG), vec3(.86, .89, .94), snA); roughnessFactor = mix(roughnessFactor * mix(1., .55, uWetG), .85, snA);`);
  };
  m.customProgramCacheKey = () => 'season' + snow + sway + key; return m;
}
