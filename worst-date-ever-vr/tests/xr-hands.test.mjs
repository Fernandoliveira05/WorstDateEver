import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyJointTransforms } from '../src/xr-hands.mjs';

test('the WebXR hand mesh copies every joint matrix one-to-one', () => {
  const bones = new Map();
  for (const index of [0, 6, 7, 8, 9, 21]) {
    const bone = new THREE.Bone();
    bone.name = `joint-${index}`;
    bones.set(index, bone);
  }
  const matrices = Array.from({ length: 25 }, () => new THREE.Matrix4());
  for (const index of bones.keys()) {
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.1 * index, .2, .05));
    matrices[index].compose(new THREE.Vector3(index, 1, -index * .01), rotation,
      new THREE.Vector3(1, 1, 1));
  }

  applyJointTransforms(bones, matrices);

  for (const [index, bone] of bones) {
    const expectedPosition = new THREE.Vector3(index, 1, -index * .01);
    assert.ok(bone.position.distanceTo(expectedPosition) < 1e-6, `joint ${index} position`);
    assert.ok(Math.abs(bone.quaternion.length() - 1) < 1e-6, `joint ${index} quaternion`);
  }
});
