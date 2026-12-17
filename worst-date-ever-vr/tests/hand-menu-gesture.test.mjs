import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PALM_MENU_GESTURE, handPalmPose, palmFacingViewer, palmMenuGesture } from '../src/hand-menu-gesture.mjs';

// Build an open left hand with the palm facing +Y (up toward a viewer above).
function palmUpHand({ justPinched = true, curls = {}, grab = false, fist = false } = {}) {
  const matrices = Array.from({ length: 25 }, () => new THREE.Matrix4());
  const set = (index, x, y, z) => matrices[index].makeTranslation(x, y, z);
  // Wrist behind the knuckles (+Z); thumb side at -X so the left palm normal
  // (local -Y of the hand basis) points world +Y.
  set(0, 0, 1.3, -.3);
  set(6, -.04, 1.3, -.38);
  set(11, 0, 1.3, -.38);
  set(21, .04, 1.3, -.38);
  return {
    active: true, justPinched,
    worldMatrices: matrices,
    actions: {
      grab, fist, curls: { thumb: .1, index: .1, middle: .1, ring: .1, pinky: .1, ...curls }
    }
  };
}

const viewerAbove = new THREE.Vector3(0, 1.6, -.1);

test('left palm facing the viewer exposes a palm frame and affordance facing value', () => {
  const hand = palmUpHand();
  const pose = handPalmPose(hand, 'left');
  assert.ok(pose);
  assert.ok(Math.abs(pose.normal.y - 1) < 1e-6, `palm normal ${pose.normal.toArray()}`);
  const facing = palmFacingViewer(hand, 'left', viewerAbove);
  assert.ok(facing.faces);
  assert.ok(facing.facing > PALM_MENU_GESTURE.facing);
});

test('the palm menu gesture requires the left hand, palm facing the player and an open pinch', () => {
  const hand = palmUpHand();
  assert.ok(palmMenuGesture(hand, 'left', viewerAbove));
  assert.equal(palmMenuGesture(hand, 'right', viewerAbove), null, 'right hand does not open the menu');
  assert.equal(palmMenuGesture({ ...hand, justPinched: false }, 'left', viewerAbove), null);
  assert.equal(palmMenuGesture(hand, 'left', viewerAbove, { holding: true }), null);
  assert.equal(palmMenuGesture(palmUpHand({ curls: { middle: .8 } }), 'left', viewerAbove), null,
    'closed fingers are not an open palm');
  assert.equal(palmMenuGesture(palmUpHand({ grab: true }), 'left', viewerAbove), null);
  // Flip the palm to face down: the gesture must not fire.
  const flipped = palmUpHand();
  for (const matrix of flipped.worldMatrices) matrix.premultiply(new THREE.Matrix4().makeRotationX(Math.PI));
  assert.equal(palmFacingViewer(flipped, 'left', viewerAbove).faces, false);
  assert.equal(palmMenuGesture(flipped, 'left', viewerAbove), null);
});
