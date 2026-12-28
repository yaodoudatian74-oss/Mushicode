// Download CC0 models from Poly Haven, decimate them and pack them as small GLBs.
import fs from 'node:fs'; import path from 'node:path'; import {execFileSync} from 'node:child_process';
import {NodeIO} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {simplify, weld, dedup, prune, textureCompress, meshopt, join, flatten} from '@gltf-transform/functions';
import {MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier} from 'meshoptimizer'; import sharp from 'sharp';
const here = path.dirname(new URL(import.meta.url).pathname), cache = here + '/../.cache/m', out = here + '/../public/assets/models';
// name: [target triangles for the whole file, texture size]
const MODELS = {
  rock_moss_set_01: [2400, 512], namaqualand_boulder_02: [900, 512], namaqualand_boulder_05: [700, 512],
  fern_02: [1500, 512], shrub_04: [3000, 512], shrub_01: [4500, 512], periwinkle_plant: [1500, 512],
  flower_gazania: [3000, 512], tree_stump_01: [900, 512], dead_tree_trunk: [900, 512],
  Rockingchair_01: [2500, 512], painted_wooden_bench: [1200, 512], wooden_picnic_table: [1500, 512],
  vintage_day_bed: [3500, 512], sofa_02: [3500, 512], wooden_bookshelf_worn: [900, 512], wicker_basket_01: [2200, 512],
  potted_plant_01: [4500, 512], potted_plant_04: [2500, 512], street_lamp_01: [2500, 512], wooden_lantern_01: [2500, 512],
  wooden_barrels_01: [1800, 512], stone_fire_pit: [1500, 512], wooden_crate_02: [1200, 512],
  round_wooden_table_01: [1800, 512], wooden_table_02: [800, 512], wooden_bucket_01: [1800, 512], football: [1600, 512],
  food_apple_01: [500, 256], wooden_bowl_01: [700, 256], sweet_potato: [500, 256], barrel_stove: [1800, 512],
};
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder});
const get = (u, p) => { if (fs.existsSync(p)) return; fs.mkdirSync(path.dirname(p), {recursive: true}); execFileSync('curl', ['-sSfo', p, u]); };
const tris = d => { let n = 0; for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; return n; };
fs.mkdirSync(out, {recursive: true});
const only = process.argv.slice(2);
for (const [name, [target, size]] of Object.entries(MODELS)) {
  if (only.length && !only.includes(name)) continue;
  const dir = `${cache}/${name}`; get(`https://api.polyhaven.com/files/${name}`, dir + '/files.json');
  const g = JSON.parse(fs.readFileSync(dir + '/files.json')).gltf['1k'].gltf;
  get(g.url, dir + '/m.gltf'); for (const [rel, f] of Object.entries(g.include)) get(f.url, `${dir}/${rel}`);
  const doc = await io.read(dir + '/m.gltf'), before = tris(doc);
  const foliage = doc.getRoot().listMaterials().some(m => m.getAlphaMode() !== 'OPAQUE');
  await doc.transform(dedup(), flatten(), weld());
  // `error` limits the damage; foliage is made of islands, so it needs `sloppy`-like freedom.
  let t = tris(doc);
  for (const error of [0.01, 0.03, 0.1, 0.3]) {
    if (t <= target * 1.1) break;
    await doc.transform(simplify({simplifier: MeshoptSimplifier, ratio: target / t, error, lockBorder: false})); t = tris(doc);
  }
  for (const m of doc.getRoot().listMaterials()) { m.setMetallicRoughnessTexture(null).setOcclusionTexture(null); if (m.getAlphaMode() === 'BLEND') m.setAlphaMode('MASK'); if (foliage) m.setNormalTexture(null); if (m.getMetallicFactor() > .5 || true) m.setMetallicFactor(0).setRoughnessFactor(.8); }
  await doc.transform(prune(), textureCompress({encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 74}), meshopt({encoder: MeshoptEncoder, level: 'medium'}));
  await io.write(`${out}/${name}.glb`, doc);
  console.log(name, before | 0, '->', tris(doc) | 0, (fs.statSync(`${out}/${name}.glb`).size / 1024 | 0) + 'KB', doc.getRoot().listNodes().map(n => n.getName()).join(','), foliage ? 'foliage' : '');
}
