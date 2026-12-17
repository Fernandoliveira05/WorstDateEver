import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { handPointerPose, pickPointerSource } from '../src/hand-pointer.mjs';

function hand(wrist, { active = true, tipOffset = [.03, .06, -.12] } = {}) {
  const wristPosition = new THREE.Vector3(...wrist);
  const indexTipWorld = wristPosition.clone().add(new THREE.Vector3(...tipOffset));
  return { active, wristPosition, indexTipWorld, pinchPosition: indexTipWorld.clone().add(new THREE.Vector3(0, -.01, .01)) };
}
const head = new THREE.Vector3(0, 1.6, 0);
const headQ = new THREE.Quaternion();

test('the hand pointer starts at the live index fingertip wherever the hand is', () => {
  for (const wrist of [[.1, 1.3, -.5], [.35, 1.55, -.6], [-.3, 1.1, -.35]]) {
    const h = hand(wrist);
    const pose = handPointerPose(h, new THREE.Quaternion(), head, headQ, 'right');
    assert.ok(pose.position.distanceTo(h.indexTipWorld) < 1e-9, `origin follows the tip at ${wrist}`);
    assert.notEqual(pose.position, h.indexTipWorld, 'a copy, not the live hand vector');
  }
});

test('the pointer is not a fixed pose: moving the hand moves the ray, with or without a native target ray', () => {
  const a = handPointerPose(hand([.1, 1.3, -.5]), null, head, headQ, 'right');
  const b = handPointerPose(hand([.4, 1.6, -.6]), null, head, headQ, 'right');
  assert.ok(a.position.distanceTo(b.position) > .3);
  const direction = pose => new THREE.Vector3(0, 0, -1).applyQuaternion(pose.orientation);
  assert.ok(direction(a).angleTo(direction(b)) > 1e-3, 'shoulder fallback aims through the moved palm');
  // The estimated ray passes through the hand, away from the viewer.
  assert.ok(direction(a).z < 0);
});

test('a native target ray orientation is used as is', () => {
  const native = new THREE.Quaternion().setFromEuler(new THREE.Euler(.2, -.4, 0));
  const pose = handPointerPose(hand([0, 1.4, -.4]), native, head, headQ, 'left');
  assert.ok(pose.orientation.angleTo(native) < 1e-6);
  assert.notEqual(pose.orientation, native);
});

test('an untracked hand gives no pointer', () => {
  assert.equal(handPointerPose(hand([0, 1, 0], { active: false }), null, head, headQ, 'left'), null);
});

test('a tracked hand source wins over a controller listed first', () => {
  const controller = { handedness: 'right', targetRayMode: 'tracked-pointer' };
  const trackedHand = { handedness: 'right', targetRayMode: 'tracked-pointer', hand: {} };
  const gaze = { handedness: 'none', targetRayMode: 'gaze' };
  const sources = [gaze, controller, trackedHand, { handedness: 'left', hand: {}, targetRayMode: 'tracked-pointer' }];
  assert.equal(pickPointerSource(sources, 'right', true), trackedHand);
  assert.equal(pickPointerSource(sources, 'right', false), controller, 'no tracked hand: controller drives');
  assert.equal(pickPointerSource([], 'right', true), undefined);
  assert.equal(pickPointerSource([gaze], 'right', true), undefined);
});
