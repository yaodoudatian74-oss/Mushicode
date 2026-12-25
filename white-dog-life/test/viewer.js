// Turntable used to inspect animals: viewer.html?a=hero&mode=sit&speed=2&view=side
import * as THREE from 'three'; import {loadAnimal, AnimalModel} from '../src/render/animalModel.js'; import {makeRig} from '../src/render/rig.js';
window.go = async (list, w, h) => {
  const r = window.R ??= new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true}); r.setSize(w, h); r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping; document.body.appendChild(r.domElement);
  const sc = new THREE.Scene(); sc.background = new THREE.Color(.45, .55, .62); sc.add(new THREE.HemisphereLight(0xbfd8ff, 0x6b7a4a, 1.6)); const L = new THREE.DirectionalLight(0xfff0d8, 3.2); L.position.set(2, 4, 3); L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.normalBias = .01; Object.assign(L.shadow.camera, {left: -3, right: 3, top: 3, bottom: -3}); sc.add(L);
  const pm = new THREE.PMREMGenerator(r), es = new THREE.Scene(); es.background = new THREE.Color(.5, .6, .75); es.add(new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial({color: new THREE.Color(9, 8, 7)})).translateY(6).translateZ(5)); sc.environment = pm.fromScene(es).texture; sc.environmentIntensity = .5;
  const gr = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({color: 0x66803f})); gr.rotation.x = -Math.PI / 2; gr.receiveShadow = true; sc.add(gr); if (list[0].clear) { sc.background = null; gr.visible = false; document.body.style.background = 'none'; }
  const cols = Math.ceil(Math.sqrt(list.length * w / h / 1.2)), rows = Math.ceil(list.length / cols); r.setScissorTest(true); r.setClearColor(0, list[0].clear ? 0 : 1); let i = 0;
  for (const c of list) {
    const head = await loadAnimal(`assets/animals/${c.a}.bin`), m = new AnimalModel(head, {shells: c.shells ?? 20, lod: c.lod || 0}), rig = makeRig(m, {gait: c.gait || 'dog', seed: 1}); sc.add(m.group);
    if (c.look) rig.look = c.look; for (let t = 0; t < (c.t || 2); t += 1 / 60) { rig.update(1 / 60, {speed: c.speed || 0, mode: c.mode || 'stand', air: c.air, vy: c.vy, pant: c.pant, ground: () => 0}); if (c.bark && t > (c.t || 2) - .22 && !rig.bk) { rig.bk = 1; rig.bark(); } }
    const cw = w / cols, ch = h / rows, x = i % cols * cw, y = h - (Math.floor(i / cols) + 1) * ch, cam = new THREE.PerspectiveCamera(c.fov || 28, cw / ch, .01, 50), H = head.height * (head.kind === 'quad' ? 1.35 : 1);
    const A = {side: [3.2, .7, .1], front: [.35, .75, 3.3], q: [1.9, .95, 2.5], back: [-1.6, 1, -2.7], face: [.45, .75, 1.25], top: [.1, 4, .1]}[c.view || 'q'], z = c.zoom || 1; cam.position.set(A[0] * H / z, A[1] * H * (c.view === 'face' ? 1.15 : 1), A[2] * H / z);
    cam.lookAt(0, c.view === 'face' ? head.eyeH[1] : H * .5, c.view === 'face' ? head.eyeH[2] : 0); r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(sc, cam); sc.remove(m.group); i++;
  }
  return r.info.programs.length;
}; window.ready = 1;
