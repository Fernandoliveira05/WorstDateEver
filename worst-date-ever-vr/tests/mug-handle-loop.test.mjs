import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { handleLoop } from '../src/bedroom-physics.js';

// Real "Alça curva" bounds of the bedroom mug, local to the mug body.
const bounds = new THREE.Box3(new THREE.Vector3(-.080, -.0355, -.007), new THREE.Vector3(-.037, .0455, .007));

const inside = (point, [center, half]) =>
  [0, 1, 2].every(axis => Math.abs(point[axis] - center[axis]) <= half[axis] + 1e-9);

test('the mug handle collider is an open loop a finger can pass through', () => {
  const boxes = handleLoop(bounds);
  assert.equal(boxes.length, 3);
  // Every box stays inside the handle bounds.
  for (const [center, half] of boxes)
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(center[axis] - half[axis] >= bounds.min.getComponent(axis) - 1e-9);
      assert.ok(center[axis] + half[axis] <= bounds.max.getComponent(axis) + 1e-9);
    }
  // The middle of the opening is free, with room for a ~16 mm finger.
  const hole = [-.0555, .005, 0];
  assert.ok(!boxes.some(box => inside(hole, box)), 'opening is blocked');
  for (const dx of [-.008, .008]) for (const dy of [-.008, .008])
    assert.ok(!boxes.some(box => inside([hole[0] + dx, hole[1] + dy, 0], box)), 'opening too small');
  // The outer bar is on the far side from the cup wall.
  const outer = boxes[0];
  assert.ok(outer[0][0] < -.07, `outer bar at ${outer[0][0]}`);
  assert.ok(inside([-.078, .04, 0], boxes[1]) || inside([-.078, .04, 0], outer));
});
