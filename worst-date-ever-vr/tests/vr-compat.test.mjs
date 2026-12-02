import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVrCompatibilityMaterials } from '../src/vr-compat.js';

test('the compatibility render preserves texture and color and restores the source material', () => {
  const source = new THREE.MeshStandardMaterial({
    color: 0x8d7059, map: new THREE.Texture(), emissive: 0x2c261a, emissiveIntensity: .5
  });
  source.onBeforeCompile = () => {};
  const visual = new THREE.Mesh(new THREE.BoxGeometry(), source);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  scene.add(visual);

  const compatibility = createVrCompatibilityMaterials(THREE);
  compatibility.apply(scene, camera);
  const variant = visual.material;
  assert.ok(variant.isMeshLambertMaterial);
  assert.equal(variant.map, source.map);
  assert.equal(variant.color, source.color);
  assert.equal(variant.onBeforeCompile, source.onBeforeCompile);
  compatibility.restore();
  assert.equal(visual.material, source);

  source.emissiveIntensity = .8;
  compatibility.apply(scene, camera);
  assert.equal(visual.material, variant);
  assert.equal(variant.emissiveIntensity, .8);
  compatibility.restore();
  assert.equal(visual.material, source);
});
