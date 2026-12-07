import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergePropMaterials } from '../src/bedroom-material-merge.mjs';
import { createPropBatches } from '../src/bedroom-prop-batching.mjs';

function group(name, meshes) {
  const root = new THREE.Group();
  const g = new THREE.Group();
  g.name = name;
  for (const m of meshes) g.add(m);
  root.add(g);
  return root;
}

test('flat-colour materials collapse into one vertex-colour palette', () => {
  const a = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x336699, roughness: .81 }));
  const b = new THREE.Mesh(new THREE.SphereGeometry(.05), new THREE.MeshStandardMaterial({ color: 0xcc5522, roughness: .81 }));
  const root = group('Loose props', [a, b]);
  const result = mergePropMaterials(THREE, root);
  assert.equal(result.baked, 2);
  assert.equal(result.materials, 1);
  // Both meshes now share one white vertex-colour material.
  assert.equal(a.material, b.material);
  assert.equal(a.material.vertexColors, true);
  assert.equal(a.material.color.getHexString(), 'ffffff');
  // The colour moved into the geometry.
  assert.ok(a.geometry.attributes.color);
  assert.ok(b.geometry.attributes.color);
});

test('merged palette feeds a single prop batch', () => {
  const a = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x336699, roughness: .81 }));
  const b = new THREE.Mesh(new THREE.SphereGeometry(.05), new THREE.MeshStandardMaterial({ color: 0xcc5522, roughness: .81 }));
  const root = group('Loose props', [a, b]);
  mergePropMaterials(THREE, root);
  const batches = createPropBatches(THREE, root);
  // One shared material -> one batch, two instances, both source meshes hidden.
  assert.equal(batches.batches, 1);
  assert.equal(batches.instances, 2);
  assert.equal(a.layers.mask, 1 << 30);
});

test('textured, metallic and animated materials are left alone', () => {
  const texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  texture.needsUpdate = true;
  const textured = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0xffffff, map: texture }));
  const metallic = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x888888, metalness: .5, roughness: .4 }));
  const animated = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshBasicMaterial({ color: 0x336699 }));
  animated.material.wdeAnimated = true;
  const flat = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x336699, roughness: .81 }));
  const root = group('Loose props', [textured, metallic, animated, flat]);
  const result = mergePropMaterials(THREE, root);
  assert.equal(result.baked, 1);
  assert.ok(textured.material.map);
  assert.equal(metallic.material.metalness, .5);
  assert.equal(animated.material.color.getHexString(), '336699');
  assert.equal(flat.material.vertexColors, true);
});

test('nearby roughness values share one palette, far ones stay apart', () => {
  const a = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .66 }));
  const b = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: .67 }));
  const c = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ color: 0x333333, roughness: .40 }));
  const root = group('Loose props', [a, b, c]);
  mergePropMaterials(THREE, root);
  assert.equal(a.material, b.material);
  assert.notEqual(a.material, c.material);
});
