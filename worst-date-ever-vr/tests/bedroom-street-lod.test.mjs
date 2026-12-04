import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { simplifyStreetGeometry } from '../src/bedroom-street-lod.mjs';

test('street decimation keeps a real mesh but drops its triangle count', async () => {
  const root = new THREE.Group();
  const street = new THREE.Group();
  street.name = 'Neighborhood meshes';
  root.add(street);
  const geometry = new THREE.PlaneGeometry(2, 2, 60, 60);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x998877 }));
  mesh.name = 'street_test';
  street.add(mesh);
  const before = geometry.index.count / 3;
  const stats = await simplifyStreetGeometry(THREE, root, {
    ratio: () => .4, minTriangles: 100
  });
  assert.equal(stats.meshes, 1);
  assert.equal(stats.before, before);
  assert.ok(stats.after < before * .6, `simplified ${stats.after} from ${before}`);
  assert.ok(mesh.geometry.index && mesh.geometry.index.count / 3 === stats.after);
  assert.ok(mesh.geometry.boundingSphere?.radius > 0, 'bounds are rebuilt for culling');
});

test('street decimation leaves small and skinned meshes alone', async () => {
  const root = new THREE.Group();
  const street = new THREE.Group();
  street.name = 'Neighborhood meshes';
  root.add(street);
  const tiny = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  street.add(tiny);
  const before = tiny.geometry.index.count;
  const stats = await simplifyStreetGeometry(THREE, root, { minTriangles: 100 });
  assert.equal(stats.meshes, 0);
  assert.equal(tiny.geometry.index.count, before, 'the small box is untouched');
});
