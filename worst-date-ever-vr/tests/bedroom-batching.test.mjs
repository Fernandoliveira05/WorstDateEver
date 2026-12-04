import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchBedroomStatics, mergeFlatColorMeshes, shareIdenticalMaterials } from '../src/bedroom-batching.mjs';

const paint = (color, roughness = .8) => new THREE.MeshStandardMaterial({ color, roughness });
function box(material, x) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), material);
  mesh.position.x = x;
  return mesh;
}

test('flat paint colours merge into one vertex-coloured draw per roughness', () => {
  const root = new THREE.Group();
  const red = box(paint(0xff0000), 0), blue = box(paint(0x0000ff), 1), shiny = box(paint(0x00ff00, .2), 2);
  const textured = box(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }), 3);
  const kept = box(paint(0xffffff), 4);
  root.add(red, blue, shiny, textured, kept);
  const result = mergeFlatColorMeshes(THREE, root, { exclude: mesh => mesh === kept, min: 2 });
  assert.equal(result.batches, 1);
  assert.equal(result.merged, 2);
  const meshes = root.children.filter(child => child.isMesh);
  assert.ok(meshes.includes(shiny) && meshes.includes(textured) && meshes.includes(kept));
  const batched = meshes.find(mesh => mesh.name.startsWith('Batched paint'));
  assert.ok(batched.material.vertexColors);
  const colors = batched.geometry.attributes.color;
  const position = batched.geometry.attributes.position;
  // Vertices from the red box (x < .5) are red, from the blue box blue.
  for (let i = 0; i < position.count; i++) {
    const expected = position.getX(i) < .5 ? [1, 0, 0] : [0, 0, 1];
    assert.deepEqual([colors.getX(i), colors.getY(i), colors.getZ(i)], expected);
  }
});

test('bedroom batching leaves moving and picked subtrees alone', () => {
  const root = new THREE.Group();
  const street = new THREE.Group();
  street.name = 'Neighborhood meshes';
  root.add(street);
  const car = new THREE.Group();
  const material = paint(0x336699);
  car.add(box(material, 0));
  street.add(car, box(material, 1), box(material, 2), box(paint(0x996633), 3));
  const result = batchBedroomStatics(THREE, root, new Set([car]));
  assert.equal(car.children.length, 1, 'the car keeps its own mesh');
  assert.equal(result.merged, 3);
  assert.equal(street.children.filter(child => child.isMesh).length, 1);
});

test('identical scenery materials are shared, glowing ones are not', () => {
  const root = new THREE.Group();
  const a = box(paint(0x123456), 0), b = box(paint(0x123456), 1);
  const glowA = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb86e });
  const glowB = glowA.clone();
  const c = box(glowA, 2), d = box(glowB, 3);
  root.add(a, b, c, d);
  assert.equal(shareIdenticalMaterials(root), 1);
  assert.equal(a.material, b.material);
  assert.notEqual(c.material, d.material);
});
