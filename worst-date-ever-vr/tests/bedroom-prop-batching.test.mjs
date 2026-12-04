import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPropBatches, materialSignature } from '../src/bedroom-prop-batching.mjs';

const paint = (color, roughness = .8, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

function mesh(geometry, material, x = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.position.x = x;
  return object;
}

function sceneWith(groupName, meshes) {
  const root = new THREE.Group();
  const group = new THREE.Group();
  group.name = groupName;
  for (const object of meshes) group.add(object);
  root.add(group);
  return root;
}

test('a batched prop still follows its body and keeps its picking mesh', () => {
  const geometry = new THREE.BoxGeometry(.1, .1, .1);
  const material = paint(0x336699);
  const prop = new THREE.Group();
  prop.name = 'prop';
  const a = mesh(geometry, material, 0), b = mesh(new THREE.BoxGeometry(.05, .05, .05), material, .2);
  prop.add(a, b);
  const root = sceneWith('Loose props', [prop]);
  const batches = createPropBatches(THREE, root);
  assert.equal(batches.batches, 1);
  assert.equal(batches.instances, 2);
  assert.equal(batches.meshes, 2);
  // The source meshes leave every camera pass but keep their material/geometry.
  assert.equal(a.layers.mask, 1 << 30);
  assert.equal(a.material, material);

  // A ray with the source layer enabled still hits the prop.
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 0, -1));
  ray.layers.enable(30);
  assert.ok(ray.intersectObject(prop, true).length > 0, 'the batched prop stays grabbable by ray');

  // Moving the body moves the instance matrix on the next update.
  prop.position.set(2, .5, -.25);
  prop.updateMatrixWorld(true);
  batches.update();
  const batch = batches.meshList[0];
  const matrix = new THREE.Matrix4();
  batch.getMatrixAt(0, matrix);
  const position = new THREE.Vector3().setFromMatrixPosition(matrix);
  assert.ok(position.distanceTo(new THREE.Vector3(2, .5, -.25)) < 1e-6);

  // Hiding the prop (broken/contained) hides its instances without removing them.
  prop.visible = false;
  batches.update();
  assert.equal(batch.getVisibleAt(0), false);
  assert.equal(batch.visible, false);
});

test('identical materials share one batch and keep their visual parameters', () => {
  const geometry = new THREE.BoxGeometry();
  const a = paint(0x884422, .31), b = paint(0x884422, .31);
  const root = sceneWith('Loose props', [mesh(geometry, a, 0), mesh(geometry, b, .2)]);
  const batches = createPropBatches(THREE, root);
  assert.equal(batches.batches, 1);
  const batch = batches.meshList[0];
  assert.equal(batch.material.roughness, .31);
  assert.equal(batch.material.color.getHex(), 0x884422);

  const c = paint(0x884422, .7), d = paint(0x884422, .7);
  const other = sceneWith('Loose props', [mesh(geometry, c, 0), mesh(geometry, d, .2)]);
  const rough = createPropBatches(THREE, other);
  assert.equal(rough.batches, 1);
  assert.equal(rough.meshList[0].material.roughness, .7);
});

test('a multi-material mesh becomes one instance per material group', () => {
  const geometry = new THREE.BoxGeometry();
  geometry.clearGroups();
  geometry.addGroup(0, 18, 0);
  geometry.addGroup(18, 18, 1);
  const red = paint(0xff0000), blue = paint(0x0000ff);
  const make = x => {
    const object = new THREE.Mesh(geometry, [red, blue]);
    object.position.x = x;
    return object;
  };
  const root = sceneWith('Loose props', [make(0), make(.2)]);
  const batches = createPropBatches(THREE, root);
  assert.equal(batches.batches, 2);
  assert.equal(batches.instances, 4);
  assert.equal(batches.meshes, 2, 'both source meshes leave the camera once all groups are batched');
});

test('syncObjects re-syncs only the instances of the moved objects', () => {
  const geometry = new THREE.BoxGeometry(.1, .1, .1);
  const material = paint(0x336699);
  const moving = new THREE.Group(); moving.name = 'moving';
  const still = new THREE.Group(); still.name = 'still';
  const ma = mesh(geometry, material, 0), mb = mesh(new THREE.BoxGeometry(.05, .05, .05), material, .2);
  moving.add(ma, mb);
  const sa = mesh(geometry, material, 2), sb = mesh(new THREE.BoxGeometry(.05, .05, .05), material, 2.2);
  still.add(sa, sb);
  const root = sceneWith('Loose props', [moving, still]);
  const batches = createPropBatches(THREE, root);
  const batch = batches.meshList[0];
  // Sync only the `moving` group after moving it.
  moving.position.set(3, 0, 0);
  moving.updateMatrixWorld(true);
  batches.syncObjects([moving]);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const at = index => { batch.getMatrixAt(index, matrix); return position.setFromMatrixPosition(matrix).clone(); };
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  // The two moving instances follow the group; the two still ones stay put.
  assert.ok(near(at(0).x, 3) && near(at(1).x, 3.2), 'moving instances track the group');
  assert.ok(near(at(2).x, 2) && near(at(3).x, 2.2), 'untouched instances stay put');
});

test('a lone material and transparent or skinned meshes keep their own draw', () => {
  const geometry = new THREE.BoxGeometry();
  const unique = mesh(geometry, paint(0x123456));
  const transparent = mesh(geometry, paint(0x654321, .8, { transparent: true }));
  const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(), paint(0xabcdef));
  skinned.bind(new THREE.Skeleton([new THREE.Bone()]));
  const root = sceneWith('Loose props', [unique, transparent, skinned]);
  const batches = createPropBatches(THREE, root);
  assert.equal(batches.batches, 0);
  assert.equal(batches.meshes, 0);
  assert.ok(unique.layers.mask & 1, 'unique material keeps rendering itself');
  assert.ok(transparent.layers.mask & 1);
  assert.ok(skinned.layers.mask & 1);
});

test('materialSignature rejects screens and per-mesh shader state, accepts stateful twins', () => {
  assert.equal(materialSignature(new THREE.MeshBasicMaterial({ map: new THREE.Texture() })), null);
  assert.equal(materialSignature(new THREE.MeshStandardMaterial({ transparent: true })), null);
  const stateful = new THREE.MeshStandardMaterial();
  stateful.onBeforeCompile = () => {};
  const signature = materialSignature(stateful);
  assert.ok(signature.includes('stateful:'));
  assert.equal(materialSignature(new THREE.MeshStandardMaterial()), materialSignature(new THREE.MeshStandardMaterial()));
});
