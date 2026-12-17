import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createInteriorCull } from '../src/cinematic/opening-interior-cull.js';
import { createPropBatches } from '../src/bedroom-prop-batching.mjs';
import { createWindowVisibility } from '../src/bedroom-scenery.js';

const room = { min: [-2.3, 0, -2.3], max: [2.3, 2.9, 3.4] };
const box = (name, [x, y, z], size = .3) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshStandardMaterial());
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
};

test('the interior cull hides only meshes wholly inside the room and restores them exactly', () => {
  const scene = new THREE.Scene();
  const bedroom = new THREE.Group();
  const city = new THREE.Group();
  scene.add(bedroom, city);
  const lamp = box('lamp', [0, 1, 0]);
  const hiddenBefore = box('hidden-before', [1, 1, 1]);
  hiddenBefore.visible = false;
  const wall = box('outer wall', [1, 1.4, 3.45], 1);       // pokes through the facade
  const sky = box('sky', [0, 0, 0], 300);
  const house = box('house sill', [1.2, 1, 2]);            // inside the volume but city-owned
  const light = new THREE.PointLight();
  bedroom.add(lamp, hiddenBefore, wall, sky, light);
  city.add(house);
  const cull = createInteriorCull(THREE, { root: scene, room, exclude: [city] });

  cull.set(false);
  assert.equal(lamp.visible, false);
  assert.equal(wall.visible, true);
  assert.equal(sky.visible, true);
  assert.equal(house.visible, true);
  assert.equal(light.visible, true);
  assert.equal(bedroom.visible, true);
  assert.equal(cull.count, 2);

  cull.set(true);
  assert.equal(lamp.visible, true);
  assert.equal(hiddenBefore.visible, false);
});

test('meshes under a userData.noBatch ancestor are never batched or moved to the hidden layer', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const city = new THREE.Group();
  city.userData.noBatch = true;
  root.add(city);
  const chunks = [0, 1, 2].map(i => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    mesh.position.x = i * 3;
    city.add(mesh);
    return mesh;
  });
  const batches = createPropBatches(THREE, root, {});
  assert.equal(batches.batches, 0);
  for (const mesh of chunks) assert.equal(mesh.layers.mask, 1);
});

test('an eye above the roof counts as outdoors for the exterior gate', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(.4, .95, 3.1), new THREE.Vector3(2.1, 2.3, 3.5));
  const visible = createWindowVisibility(THREE, bounds, { roofY: 3.2 });
  const eye = new THREE.PerspectiveCamera(80, 1, .025, 170);
  eye.position.set(1, 12, -20);   // above the city, window behind the viewer
  eye.lookAt(1, 12, -40);
  eye.updateMatrixWorld();
  assert.equal(visible([eye]), true);
  eye.position.set(1, 1.6, .5);
  eye.lookAt(1, 1.6, -2);
  eye.updateMatrixWorld();
  assert.equal(visible([eye]), false);
});

test('the interior is drawn from outside only while the window is in view and big enough to resolve', async () => {
  const { shouldDrawInterior, windowSubtendedDegrees } = await import('../src/cinematic/opening-interior-cull.js');
  // A 2 m window: ~1.1 deg from 100 m, ~2.9 deg from 40 m, ~11 deg from 10 m.
  assert.ok(Math.abs(windowSubtendedDegrees(2, 100) - 1.146) < .01);
  assert.ok(windowSubtendedDegrees(2, 40) > 2.8 && windowSubtendedDegrees(2, 40) < 3);
  const draw = (distance, extra = {}) => shouldDrawInterior({ inFrustum: true, width: 2, distance, minDegrees: 2.5, ...extra });
  assert.equal(draw(100), false, 'a speck at 100 m draws no furniture');
  assert.equal(draw(40), true);
  assert.equal(draw(10), true);
  assert.equal(shouldDrawInterior({ inFrustum: false, width: 2, distance: 5, minDegrees: 2.5 }), false, 'out of view: never');
  assert.equal(shouldDrawInterior({ inFrustum: true, width: 2, distance: 500, minDegrees: 0 }), true, 'threshold off = the old rule');
  // Hysteresis: just under the threshold keeps a shown interior, but does not turn a hidden one on.
  const nearEdge = 2 / (2 * Math.tan(2.4 / 2 * Math.PI / 180));
  assert.equal(draw(nearEdge, { wasShown: true }), true);
  assert.equal(draw(nearEdge, { wasShown: false }), false);
});
