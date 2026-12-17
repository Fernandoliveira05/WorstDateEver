// The ice in the bar's bucket is dressing: no physics bodies, no collision with
// the bottle, but it is arranged around the bottle, slumps when the bottle is
// pulled out and parts again when it is put back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BOTTLE_RADIUS, closestOnSegment, createIceBed, iceTarget, splitBucketIce
} from '../src/date/ice-bucket.mjs';

// The 18 cube centres baked into Boteco_Balde_Gelo_01 (bucket-local, metres),
// measured from public/assets/boteco/props.glb.
const CUBES = [
  [-.060, .077, -.054], [.063, .057, .045], [.030, .067, -.002], [.019, .055, -.026], [-.054, .055, -.012],
  [-.044, .060, -.005], [.054, .073, -.033], [-.034, .075, -.036], [.062, .063, -.034], [.002, .055, .065],
  [-.056, .075, -.029], [.004, .069, .077], [-.019, .083, -.070], [.001, .077, .089], [.007, .071, .087],
  [.008, .077, -.029], [.057, .071, -.022], [.018, .069, .038]
].map(([x, y, z]) => ({ x, y, z }));
// The bottle's home pose from boteco-layout.json: bottle (.1608, .9098, -.4651), bucket (.2, .8577, -.43).
const HOME = { bottom: { x: .1608 - .2, y: .9098 - .8577 - .151, z: -.4651 + .43 }, up: { x: 0, y: 1, z: 0 }, length: .302 };

const distanceToBottle = (point, bottle) => {
  const p = closestOnSegment(point, bottle.bottom, bottle.up, bottle.length);
  return Math.hypot(point.x - p.x, point.y - p.y, point.z - p.z);
};

test('the baked ice intersects the bottle; with the bottle in, every cube is arranged around it', () => {
  const baked = CUBES.filter(cube => distanceToBottle(cube, HOME) < BOTTLE_RADIUS);
  assert.ok(baked.length >= 2, 'the source mesh has cubes inside the bottle');
  for (const cube of CUBES) {
    const target = iceTarget(cube, HOME, null);
    assert.ok(distanceToBottle(target, HOME) >= BOTTLE_RADIUS - 1e-6, `cube ${JSON.stringify(cube)} still in the bottle`);
  }
});

test('cubes away from the bottle stay where they were baked', () => {
  const far = CUBES.filter(cube => distanceToBottle(cube, HOME) > .09);
  assert.ok(far.length > 5);
  for (const cube of far) assert.deepEqual(iceTarget(cube, HOME, null), cube);
});

test('with the bottle out the ice near its old place slumps down and in', () => {
  const axis = { x: HOME.bottom.x, z: HOME.bottom.z };
  const near = CUBES.filter(cube => Math.hypot(cube.x - axis.x, cube.z - axis.z) < .06);
  assert.ok(near.length >= 3);
  for (const cube of near) {
    const target = iceTarget(cube, null, axis);
    assert.ok(target.y < cube.y - .001, 'lower than the baked cube');
    assert.ok(Math.hypot(target.x - axis.x, target.z - axis.z) < Math.hypot(cube.x - axis.x, cube.z - axis.z) + 1e-9,
      'toward the hole');
  }
  const far = CUBES.find(cube => Math.hypot(cube.x - axis.x, cube.z - axis.z) > .12);
  assert.deepEqual(iceTarget(far, null, axis), far);
});

function bucketMesh() {
  const bucket = new THREE.CylinderGeometry(.115, .1, .21, 16, 1, true);
  const cubes = CUBES.map(({ x, y, z }) => new THREE.BoxGeometry(.04, .04, .04).translate(x, y, z));
  const geometry = mergeGeometries([bucket, ...cubes]);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  group.add(mesh);
  return { group, mesh, bucketTriangles: bucket.index.count / 3 };
}

test('splitBucketIce lifts the cubes out of the bucket mesh into one extra mesh and nothing else', () => {
  const { group, mesh, bucketTriangles } = bucketMesh();
  const ice = splitBucketIce(THREE, mesh);
  assert.equal(ice.centers.length, CUBES.length);
  assert.equal(group.children.length, 2, 'one extra draw call for all the ice');
  assert.equal(mesh.geometry.index.count / 3, bucketTriangles, 'the bucket keeps its own triangles');
  assert.equal(ice.mesh.geometry.index.count / 3, CUBES.length * 12);
  // No physics anywhere: plain meshes, no body, no collider.
  for (const node of group.children) { assert.equal(node.body, undefined); assert.equal(node.userData.body, undefined); }
});

test('the ice animates only while it has to: parts for the bottle, slumps when it leaves, settles to sleep', () => {
  const { mesh } = bucketMesh();
  const ice = splitBucketIce(THREE, mesh);
  let bottle = HOME;
  const bed = createIceBed(THREE, ice, () => bottle);
  bed.settle();
  assert.equal(bed.isAsleep(), true);
  const parted = bed.offsets().map(o => Math.hypot(o.x, o.z));
  assert.ok(parted.filter(d => d > .01).length >= 3, 'cubes were moved aside at load');
  assert.equal(bed.update(1 / 72), false, 'nothing to do: no vertex work while the bottle stays put');

  bottle = null;                       // the bottle is taken out
  let moved = 0;
  for (let i = 0; i < 72 * 3; i++) if (bed.update(1 / 72)) moved++;
  assert.ok(moved > 5 && moved < 72 * 2, `animates then sleeps (${moved} frames)`);
  assert.equal(bed.isAsleep(), true);
  const sunk = bed.offsets().filter((o, i) => CUBES[i].y + o.y < CUBES[i].y - .001);
  assert.ok(sunk.length >= 3, 'the ice level dips where the bottle was');
  assert.ok(bed.offsets().every(o => Number.isFinite(o.x + o.y + o.z)));

  bottle = HOME;                       // put back in
  for (let i = 0; i < 72 * 3; i++) bed.update(1 / 72);
  assert.equal(bed.isAsleep(), true);
  for (let i = 0; i < CUBES.length; i++) {
    const at = { x: CUBES[i].x + bed.offsets()[i].x, y: CUBES[i].y + bed.offsets()[i].y, z: CUBES[i].z + bed.offsets()[i].z };
    assert.ok(distanceToBottle(at, HOME) >= BOTTLE_RADIUS - 2e-3, 'no cube pokes through the bottle after it is pushed back in');
  }
});

test('ice is not a physics object: the module has no physics, the venue adds no bodies for it', () => {
  const source = readFileSync(new URL('../src/date/ice-bucket.mjs', import.meta.url), 'utf8');
  assert.equal(/cannon|CANNON|world\.addBody/.test(source.replace(/\/\/.*$/gm, '')), false);
  const venue = readFileSync(new URL('../src/date/venue.js', import.meta.url), 'utf8');
  const block = venue.slice(venue.indexOf('let iceBed = null'), venue.indexOf('iceBed.settle()'));
  assert.ok(block.includes('splitBucketIce') && block.includes('createIceBed'));
  assert.equal(/addBody|new CANNON\.Body/.test(block), false, 'the ice block creates no bodies');
  assert.ok(venue.includes('iceBed?.update(worldDt)'));
});
