import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { runtimeCounts, selectNearestLights } from '../src/render-budget.mjs';

test('only the nearest lit point lights survive the budget', () => {
  const anchor = { x: 0, y: 1, z: 0 };
  const lights = [
    { name: 'far', intensity: 2, position: { x: 0, y: 1, z: 8 } },
    { name: 'near', intensity: 2, position: { x: 0, y: 1, z: 1 } },
    { name: 'middle', intensity: .6, position: { x: 0, y: 1, z: 3 } },
    { name: 'off', intensity: 0, position: { x: 0, y: 1, z: 0 } },
    { name: 'hidden', intensity: 4, visible: false, position: { x: 0, y: 1, z: .1 } }
  ];
  const kept = selectNearestLights(lights, anchor, 2);
  assert.deepEqual(kept.map(light => light.name), ['near', 'middle']);
  assert.equal(selectNearestLights(lights, anchor, 0).length, 0);
});

test('runtime counts separate lights, shadow casters and frozen matrices', () => {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false;
  const point = new THREE.PointLight();
  const spot = new THREE.SpotLight();
  spot.castShadow = true;
  root.add(mesh, point, spot);
  root.updateMatrixWorld(true);

  const counts = runtimeCounts(root);
  assert.equal(counts.objects, 4);
  assert.equal(counts.meshes, 1);
  assert.equal(counts.lights, 2);
  assert.equal(counts.pointLights, 1);
  assert.equal(counts.spotLights, 1);
  assert.equal(counts.shadowLights, 1);
  assert.equal(counts.shadowCasters, 1);
  assert.equal(counts.matrixFrozen, 1);
  assert.equal(counts.matrixAutoUpdate, 3);
});
