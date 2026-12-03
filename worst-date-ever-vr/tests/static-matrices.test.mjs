import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchStaticMeshes, freezeStaticTransforms } from '../src/static-matrices.mjs';

function mesh(x = 0) {
  const node = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  node.position.x = x;
  return node;
}

test('freezing static transforms skips animated subtrees and bakes matrices', () => {
  const root = new THREE.Group();
  const staticA = mesh(1);
  const staticChild = mesh(2);
  staticA.add(staticChild);
  const staticGroup = new THREE.Group();
  staticGroup.add(mesh(3));
  const dynamic = mesh(4);
  const dynamicChild = mesh(5);
  dynamic.add(dynamicChild);
  root.add(staticA, staticGroup, dynamic);
  root.updateMatrixWorld(true);

  const result = freezeStaticTransforms(root, { dynamic: [dynamic] });

  assert.equal(result.skipped, 1);
  assert.equal(result.frozen, 4);
  assert.equal(root.matrixAutoUpdate, true);
  assert.equal(staticA.matrixAutoUpdate, false);
  assert.equal(staticChild.matrixAutoUpdate, false);
  assert.equal(staticGroup.matrixAutoUpdate, false);
  assert.equal(staticGroup.children[0].matrixAutoUpdate, false);
  assert.equal(dynamic.matrixAutoUpdate, true);
  assert.equal(dynamicChild.matrixAutoUpdate, true);
  assert.equal(staticA.matrix.elements[12], 1);

  // A frozen node keeps its cached world matrix until something asks for an
  // explicit refresh; an animated node still follows its position.
  dynamic.position.x = 9;
  root.updateMatrixWorld(true);
  assert.equal(dynamic.matrixWorld.elements[12], 9);
  assert.equal(staticA.matrixWorld.elements[12], 1);
});

test('freezing a precise dynamic list can also freeze children of moving nodes', () => {
  const root = new THREE.Group();
  const moving = mesh(0);
  const child = mesh(1);
  moving.add(child);
  root.add(moving);
  const result = freezeStaticTransforms(root, { dynamic: [moving], skipSubtrees: false });
  assert.equal(result.frozen, 1);
  assert.equal(result.skipped, 1);
  assert.equal(moving.matrixAutoUpdate, true);
  assert.equal(child.matrixAutoUpdate, false);
});

test('batching merges static meshes per material and leaves transparent meshes alone', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ name: 'shared' });
  for (let i = 0; i < 5; i++) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    part.position.set(i * 2, 0, 0);
    part.receiveShadow = true;
    root.add(part);
  }
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ transparent: true }));
  glass.position.set(0, 5, 0);
  root.add(glass);
  root.updateMatrixWorld(true);

  const result = batchStaticMeshes(THREE, root, { min: 4 });

  assert.equal(result.before, 5);
  assert.equal(result.merged, 5);
  assert.equal(result.batches, 1);
  assert.equal(result.after, 1);
  const batched = root.children.find(child => child.name.startsWith('Batched'));
  assert.ok(batched);
  assert.equal(root.children.filter(child => child.isMesh).length, 2);
  assert.ok(root.children.includes(glass));
  assert.equal(batched.matrixAutoUpdate, false);
  assert.equal(batched.castShadow, false);
  assert.equal(batched.receiveShadow, true);
  batched.geometry.computeBoundingBox();
  assert.equal(batched.geometry.boundingBox.min.x, -0.5);
  assert.equal(batched.geometry.boundingBox.max.x, 8.5);
});

test('batching keeps groups below the minimum untouched', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshBasicMaterial();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  root.updateMatrixWorld(true);
  const result = batchStaticMeshes(THREE, root, { min: 4 });
  assert.equal(result.merged, 0);
  assert.equal(root.children.length, 2);
});

// Regression: meshopt/quantized GLBs store positions as normalized Int16.
// Baking world matrices into those arrays shredded the picnic props.
test('batching keeps quantized and mirrored geometry intact', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 4; i++) {
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true);
    geometry.setAttribute('position', position);
    geometry.setIndex([0, 1, 2]);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i * 2, 0, 0);
    mesh.scale.set(i === 3 ? -.5 : .5, .5, .5);
    root.add(mesh);
  }
  batchStaticMeshes(THREE, root, { min: 4 });
  const batched = root.children.find(child => child.name.startsWith('Batched'));
  assert.ok(batched);
  const p = batched.geometry.attributes.position;
  assert.ok(p.array instanceof Float32Array);
  // second mesh: vertex 1 sits at x = 2 + .5
  assert.ok(Math.abs(p.getX(4) - 2.5) < 1e-3, 'x ' + p.getX(4));
  // mirrored mesh keeps a front-facing (counter-clockwise) triangle
  const index = batched.geometry.index.array;
  const [a, b, c] = [index[9], index[10], index[11]].map(k => new THREE.Vector3().fromBufferAttribute(p, k));
  const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  assert.ok(normal.z > 0);
});
