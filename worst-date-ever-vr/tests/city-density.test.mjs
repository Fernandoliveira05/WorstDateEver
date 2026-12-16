import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInstanceMatrices, buildInstanceColors, applyInstanceOrder } from '../src/city/city-instances.mjs';
import { pruneInstances, keepInstance, WINDOW_INSTANCE_VIEW, minimumPieceSize } from '../src/city/city-lod.js';
import { buildImpostorGeometry, impostorCorridors, IMPOSTOR_DEFAULTS } from '../src/city/city-impostors.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('instanced city assets: transforms, tints and reordering', () => {
  const matrices = buildInstanceMatrices([[1, 2, 3, Math.PI / 2, 2, 1, 1, 1]]);
  assert.equal(matrices.length, 16);
  // Rotation 90 degrees about +y, uniform scale 2, translated to (1,2,3).
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  near(matrices[0], 0); near(matrices[1], 0); near(matrices[2], -2);
  near(matrices[5], 2);
  near(matrices[8], 2); near(matrices[9], 0); near(matrices[10], 0);
  near(matrices[12], 1); near(matrices[13], 2); near(matrices[14], 3); near(matrices[15], 1);
  assert.equal(buildInstanceColors([[0, 0, 0, 0, 1, 1, 1, 1]]), null);
  const colors = buildInstanceColors([[0, 0, 0, 0, 1, .5, .25, 1]]);
  assert.deepEqual([...colors], [.5, .25, 1]);
  const ordered = applyInstanceOrder([[1], [2], [3]], Uint32Array.from([2, 0, 1]));
  assert.deepEqual(ordered, [[3], [1], [2]]);
});

test('city LOD prunes instanced dressing by size and the bedroom window cone', () => {
  // Near small piece (size rule minimum is 0 under 18 m) stays; far small piece
  // (diagonal .5 < 2 at 80 m) is dropped; far large piece stays.
  assert.equal(keepInstance([2, 0, 0, 0, 1], .3, [0, 0, 0]), true);
  assert.equal(keepInstance([0, 0, 80, 0, 1], .5, [0, 0, 0]), false);
  assert.equal(keepInstance([0, 0, 80, 0, 1], 3, [0, 0, 0]), true);
  assert.equal(minimumPieceSize(80), 2);
  // Window view: behind the window and beyond the far radius are dropped.
  const eye = [1.2, 1.6, 3.5];
  assert.equal(keepInstance([1.2, 1.6, -5, 0, 1], 8, eye, minimumPieceSize, WINDOW_INSTANCE_VIEW), false);
  assert.equal(keepInstance([1.2, 1.6, 100, 0, 1], 8, eye, minimumPieceSize, WINDOW_INSTANCE_VIEW), false);
  assert.equal(keepInstance([1.2, 1.6, 22, 0, 1], 8, eye, minimumPieceSize, WINDOW_INSTANCE_VIEW), true);
  const instances = [
    [1.2, 0, 22, 0, 1],        // kept
    [1.2, 0, -10, 0, 1],       // behind
    [1.2, 0, 30, 0, 1],        // kept
    [1.2, 0, 120, 0, 1]        // too far
  ];
  const { order, count } = pruneInstances(instances, 6, eye, minimumPieceSize, WINDOW_INSTANCE_VIEW);
  assert.equal(count, 2);
  assert.deepEqual([...order.slice(0, 2)], [0, 2]);
  assert.equal(order.length, 4);
});

test('impostor ring: dense, deterministic, outside the playable blocks and clear of the flight route', () => {
  const roads = read('../public/assets/city/city-roads.json');
  const anchors = read('../public/assets/city/city-anchors.json');
  const route = anchors.anchors.find(anchor => anchor.id === 'opening.flight_route');
  const corridors = impostorCorridors(roads);
  assert.deepEqual(corridors.horizontal.sort((a, b) => a - b), [-42, 12, 66]);
  assert.deepEqual(corridors.vertical.sort((a, b) => a - b), [-38, 40]);
  const groundY = -.31;
  const geometry = buildImpostorGeometry(roads.bounds, groundY, { corridors });
  assert.ok(geometry.buildings > 200 && geometry.buildings < 600, `${geometry.buildings} impostor buildings`);
  assert.ok(geometry.triangles > 3000 && geometry.triangles <= IMPOSTOR_DEFAULTS.maxTriangles,
    `${geometry.triangles} triangles`);
  assert.equal(geometry.positions.length, geometry.triangles * 9);
  assert.equal(geometry.colors.length, geometry.triangles * 12);
  const again = buildImpostorGeometry(roads.bounds, groundY, { corridors });
  assert.deepEqual(geometry.positions.slice(0, 300), again.positions.slice(0, 300));

  const [minX, minZ] = roads.bounds.min, [maxX, maxZ] = roads.bounds.max;
  const ring = IMPOSTOR_DEFAULTS.ring;
  const p = geometry.positions;
  const sides = { left: 0, right: 0, bottom: 0, top: 0 };
  let maxY = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (y > maxY) maxY = y;
    if (x < minX - ring - 1) sides.left++;
    if (x > maxX + ring + 1) sides.right++;
    if (z < minZ - ring - 1) sides.bottom++;
    if (z > maxZ + ring + 1) sides.top++;
    // Everything above ground plates lies outside the playable bounds + ring.
    if (y > groundY + .1) {
      assert.ok(x <= minX - ring + .01 || x >= maxX + ring - .01 ||
        z <= minZ - ring + .01 || z >= maxZ + ring - .01,
        `impostor vertex inside the playable clearance at ${x},${y},${z}`);
    }
  }
  for (const [name, n] of Object.entries(sides)) assert.ok(n > 100, `${name} side has ${n} vertices`);
  assert.ok(maxY < 32 && maxY > 18, `varied skyline height ${maxY}`);

  // The flight path clears every impostor vertex by at least 2.5 m (horizontal 10 m).
  for (const sample of route.samples) {
    const [sx, sy, sz] = sample;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] < sy - 2.5) continue;
      const dx = p[i] - sx, dz = p[i + 2] - sz;
      assert.ok(dx * dx + dz * dz > 100, `impostor too close to the flight route at ${p[i]},${p[i + 1]},${p[i + 2]}`);
    }
  }
});

test('built city density data: instancing prototypes, transforms and non-overlapping footprints', () => {
  const data = read('../public/assets/city/city-instances.json');
  for (const key of ['tree_oak', 'tree_ipe', 'tree_palm', 'pole_wire', 'pole_lamp', 'bin', 'water_tank', 'ac_unit', 'antenna', 'car']) {
    assert.ok(data.prototypes[key], key);
    assert.ok(data.prototypes[key].diagonal > .5 && data.prototypes[key].triangles > 0, key);
    assert.ok(Array.isArray(data.instances[key]), key);
  }
  const count = key => data.instances[key].length;
  assert.ok(count('tree_oak') + count('tree_ipe') + count('tree_palm') > 100, 'dense street/yard trees');
  assert.ok(count('water_tank') > 40 && count('ac_unit') > 40, 'rooftop equipment');
  assert.ok(count('car') > 10 && count('bin') > 10, 'parked cars and bins');
  for (const list of Object.values(data.instances)) {
    for (const item of list) {
      assert.equal(item.length, 8);
      assert.ok(item.every(Number.isFinite));
    }
  }

  const bounds = read('../public/assets/city/city-bounds.json');
  const items = bounds.items;
  const kinds = {};
  for (const item of items) kinds[item.kind] = (kinds[item.kind] || 0) + 1;
  assert.ok(kinds.building > 250, `dense buildings (${kinds.building})`);
  assert.ok(kinds.wall > 80, `courtyard/yard walls (${kinds.wall})`);
  assert.ok(kinds.roof > 100, `rooftop equipment footprints (${kinds.roof})`);
  assert.ok(kinds.car > 10, `parked cars (${kinds.car})`);

  // Boundaries: trees, cars, walls, buildings and props never clip each other.
  const overlaps = (a, b, pad = .02) =>
    a.min[0] < b.max[0] - pad && a.max[0] > b.min[0] + pad &&
    a.min[2] < b.max[2] - pad && a.max[2] > b.min[2] + pad;
  const solidKinds = new Set(['building', 'wall', 'skyline', 'pole', 'lamp', 'street', 'car', 'prop', 'plant', 'tree']);
  const skip = new Set(['reserved', 'sill', 'wire', 'roof', 'player_house', 'player_annex']);
  let clashes = 0;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (!solidKinds.has(a.kind) || skip.has(a.tag)) continue;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (!solidKinds.has(b.kind) || skip.has(b.tag)) continue;
      // The player's pre-existing garden planting sits together inside the lot.
      if (a.kind === 'plant' && b.kind === 'plant') continue;
      if (a.kind === 'tree' || b.kind === 'tree' || a.kind === 'car' || b.kind === 'car' ||
          a.kind === 'wall' || b.kind === 'wall' || (a.kind === 'building' && b.kind === 'building')) {
        if (overlaps(a, b)) clashes++;
      }
    }
  }
  assert.equal(clashes, 0, `${clashes} overlapping solid footprints`);
});
