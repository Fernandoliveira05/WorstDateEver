import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { controllerSpaces, createXRWeddingShortcut, pointRay, sampleViewerPose } from '../src/xr-input.js';
import { handTriangles } from '../src/avatar-hands.js';

test('controller model uses grip independently from the pointing ray', () => {
  const rig = new THREE.Group();
  rig.position.set(1, 0, 2);
  rig.rotation.y = Math.PI / 2;
  const gripSpace = { matrix: new THREE.Matrix4().makeTranslation(.2, 1.2, -.3).elements };
  const targetRaySpace = { matrix: new THREE.Matrix4().makeTranslation(.1, 1.2, -.5).elements };
  const scene = {
    renderer: { xr: { getReferenceSpace: () => ({}) } },
    frame: { getPose: space => ({ transform: space }) }
  };
  const both = controllerSpaces(THREE, scene, rig, { gripSpace, targetRaySpace }, 'right');
  const left = controllerSpaces(THREE, scene, rig, { gripSpace, targetRaySpace }, 'left');
  assert.ok(both.contact.distanceTo(new THREE.Vector3(.7, 1.2, 1.8)) < 1e-7);
  assert.ok(both.position.distanceTo(new THREE.Vector3(.7, 1.308, 1.777)) < 1e-7);
  assert.ok(left.position.distanceTo(new THREE.Vector3(.7, 1.308, 1.823)) < 1e-7);
  assert.equal(both.hasGrip, true);
  const ray = new THREE.Raycaster();
  pointRay(THREE, ray, both.aim);
  assert.ok(ray.ray.origin.distanceTo(new THREE.Vector3(.5, 1.2, 1.9)) < 1e-7);
  const fallback = controllerSpaces(THREE, scene, rig, { targetRaySpace }, 'left');
  assert.ok(fallback.position.distanceTo(new THREE.Vector3(.59, 1.182, 1.9)) < 1e-7);
  assert.equal(fallback.hasGrip, false);
});

test('hand geometry selects wrist and finger influences and keeps other body faces out', () => {
  const torso = new THREE.Bone(), wrist = new THREE.Bone(), finger = new THREE.Bone();
  torso.add(wrist); wrist.add(finger);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
    1,0,0,0, 2,0,0,0, 1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0
  ], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(
    Array.from({length:6}, () => [1,0,0,0]).flat(), 4));
  geometry.setIndex([0,1,2, 3,4,5, 0,1,3]);
  assert.deepEqual(handTriangles(geometry, [torso,wrist,finger], wrist), [0,1,2]);
});

test('native select and squeeze events retain short taps between XR frames', async () => {
  const { nativeControllerButtons } = await import('../src/xr-input.js');
  const session = new EventTarget(), source = {};
  const buttons = nativeControllerButtons(session);
  const emit = type => session.dispatchEvent(Object.assign(new Event(type), { inputSource:source }));
  emit('selectstart'); emit('selectend');
  assert.deepEqual(buttons.read(source), [true,false]);
  assert.deepEqual(buttons.read(source), [false,false]);
  emit('squeezestart');
  assert.deepEqual(buttons.read(source), [false,true]);
  emit('squeezeend');
  assert.deepEqual(buttons.read(source), [false,false]);
  buttons.dispose();
});

test('XR pose sampling uses the active renderer frame when the scene frame has expired', () => {
  const rig = new THREE.Group();
  const transform = { matrix: new THREE.Matrix4().makeTranslation(.2, 1.2, -.3).elements };
  const scene = {
    renderer: { xr: { getReferenceSpace: () => ({}), getFrame: () => ({ getPose: () => ({ transform }) }) } },
    frame: { getPose() { throw new Error('Expired frame'); } }
  };
  const hand = { handedness: 'left', hand: new Map(), targetRaySpace: {} };
  assert.deepEqual(controllerSpaces(THREE, scene, rig, hand, 'left').aim.position.toArray(), [.2, 1.2, -.3]);
});

test('a temporarily unavailable hand pointing pose recovers on the following frame', () => {
  const rig = new THREE.Group();
  const source = { handedness: 'left', hand: new Map(), targetRaySpace: {} };
  const scene = {
    renderer: { xr: { getReferenceSpace: () => ({}) } },
    frame: { getPose() { throw new DOMException('Tracking is changing', 'InvalidStateError'); } }
  };
  assert.equal(controllerSpaces(THREE, scene, rig, source, 'left'), null);

  const transform = { matrix: new THREE.Matrix4().makeTranslation(.2, 1.2, -.3).elements };
  scene.frame = { getPose: () => ({ transform }) };
  assert.deepEqual(controllerSpaces(THREE, scene, rig, source, 'left').aim.position.toArray(), [.2, 1.2, -.3]);
});

test('viewer tracking is sampled once for each frame and reference space', () => {
  let reads = 0;
  const first = {}, second = {};
  const frame = { getViewerPose: reference => ({ reference, reads: ++reads }) };
  assert.equal(sampleViewerPose(frame, first), sampleViewerPose(frame, first));
  assert.equal(reads, 1);
  assert.equal(sampleViewerPose(frame, second).reference, second);
  assert.equal(reads, 2);
  frame.predictedDisplayTime = 24;
  assert.equal(sampleViewerPose(frame, second).reads, 3);
  frame.predictedDisplayTime = 36;
  assert.equal(sampleViewerPose(frame, second).reads, 4);
  delete frame.predictedDisplayTime;
  assert.equal(sampleViewerPose(frame, second, 48).reads, 5);
  assert.equal(sampleViewerPose(frame, second, 60).reads, 6);
});

test('native hand select pulses survive missing or incomplete joint samples', async () => {
  const { nativeControllerButtons } = await import('../src/xr-input.js');
  const session = new EventTarget(), hand = { hand: new Map() };
  const buttons = nativeControllerButtons(session);
  for (const type of ['selectstart', 'selectend'])
    session.dispatchEvent(Object.assign(new Event(type), { inputSource: hand }));
  assert.deepEqual(buttons.read(hand), [true, false]);
  assert.deepEqual(buttons.read(hand), [false, false]);
  buttons.dispose();
});

test('the VR dev shortcut requires both thumbsticks and fires once per hold', () => {
  const update = createXRWeddingShortcut();
  const stick = side => ({
    handedness: side, gamepad: { mapping: 'xr-standard', buttons: [{}, {}, {}, { pressed: true }] }
  });
  const left = stick('left'), right = stick('right');
  const controllers = [left, right];
  assert.equal(update([left], .7, true), false);
  assert.equal(update([left, { ...right, hand: {} }], .7, true), false);
  assert.equal(update(controllers, .3, true), false);
  assert.equal(update(controllers, .3, false), false);
  assert.equal(update(controllers, .2, true), false);
  assert.equal(update(controllers, .26, true), true);
  assert.equal(update(controllers, .7, true), false);
  assert.equal(update([left], .1, true), false);
  assert.equal(update(controllers, .5, true), true);
});
