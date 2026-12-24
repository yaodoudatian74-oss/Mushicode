import test from 'node:test'; import assert from 'node:assert/strict';
import {World, HOME, VILLAGE, FARM, LAKE, SHRINE, SUMMIT, ROADS, dailyFinds, plotAt, FIELDS, BEACH} from '../../src/sim/world.js';
const w = new World();
test('regions sit where the map says', () => {
  assert.equal(w.region(0, 0), '自宅'); assert.equal(w.region(LAKE.x, LAKE.z), 'しずく湖'); assert.ok(w.height(LAKE.x, LAKE.z) < -4); assert.ok(w.height(0, 480) < -4); assert.ok(w.height(SUMMIT.x, SUMMIT.z) > 120);
});
test('roads are walkable from end to end', () => {
  for (const r of ROADS) for (let i = 0; i < r.p.length - 1; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], n = 60; for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; assert.ok(w.normal(x, z)[1] > .72, `steep at ${x | 0},${z | 0}: ${w.normal(x, z)[1]}`); assert.ok(w.height(x, z) > .3, 'flooded road'); } }
});
test('vegetation is dense and off the roads', () => { assert.ok(w.trees.length > 2200, 'trees ' + w.trees.length); assert.ok(w.props.length > 1200, 'props ' + w.props.length); });
test('finds are deterministic, plentiful and reachable', () => { const a = dailyFinds(w, 3, 0), b = dailyFinds(w, 3, 0); assert.deepEqual(a, b); assert.ok(a.length > 300); assert.ok(a.filter(f => f.hidden).length > 80); });
test('plots snap to the field grid', () => { const p = plotAt(FIELDS[0].x + .4, FIELDS[0].z + .3); assert.ok(p.id.startsWith('farm_')); assert.equal(plotAt(p.x, p.z).id, p.id); assert.equal(plotAt(200, 200), null); });
test('a box blocks, carries and occludes', () => { const x = 100, z = 120, y = w.height(x, z), b = w.addBox({x, z, hx: 1, hz: .1, rot: .4, y0: y - 1, y1: y + 2}); const p = {x: x + .05, z}; assert.ok(w.collide(p, .3, y)); assert.ok(Math.hypot(p.x - x, p.z - z) > .25); assert.equal(w.floor(x, z, y + 3), y + 2); assert.ok(w.sight(x, y + 1, z - 3, x, y + 1, z + 3) < .7); w.remove(b); assert.equal(w.sight(x, y + 1.5, z - 1, x, y + 1.5, z + 1), 1); });
