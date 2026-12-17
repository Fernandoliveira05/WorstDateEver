import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createNpcAnimation } from '../src/date/npc-animation.js';
import { createXrCinematicRig } from '../src/cinematic/xr-cinematic-rig.js';
import { OPENING_SHOTS } from '../src/cinematic/opening-shots.config.mjs';

test('npc-animation kick bends the leg and moves the foot toward a ground prop', () => {
  const actor = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, .7, 0); actor.add(hips);
  const upper = new THREE.Bone(); upper.name = 'UpperLegL'; hips.add(upper);
  const lower = new THREE.Bone(); lower.name = 'LowerLegL'; lower.position.set(0, -.32, 0); upper.add(lower);
  const foot = new THREE.Bone(); foot.name = 'FootL'; foot.position.set(0, -.32, 0); lower.add(foot);
  actor.updateMatrixWorld(true);
  const bones = { UpperLegL: upper, LowerLegL: lower, FootL: foot };
  const animation = createNpcAnimation(THREE, actor, bones);
  const target = new THREE.Vector3(-.35, .06, .32);
  const before = foot.getWorldPosition(new THREE.Vector3());
  animation.kick('L', target, 1);
  actor.updateMatrixWorld(true);
  const after = foot.getWorldPosition(new THREE.Vector3());
  const distanceBefore = before.distanceTo(target);
  const distanceAfter = after.distanceTo(target);
  assert.ok(after.distanceTo(before) > .04, `foot moved only ${after.distanceTo(before).toFixed(3)} m`);
  assert.ok(distanceAfter < distanceBefore, `foot did not move toward the prop (${distanceBefore.toFixed(3)} -> ${distanceAfter.toFixed(3)})`);
  assert.ok(after.toArray().every(Number.isFinite), 'kick produced a non-finite foot position');
});

test('opening XR fade sphere stays beyond the outdoor near plane', () => {
  const rig = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  rig.add(camera);
  const xr = createXrCinematicRig(THREE, { rig, cameraEntity: camera, viewCamera: camera, headPose: () => null });
  const fade = camera.getObjectByName('Abertura · XR fade');
  assert.ok(fade, 'fade sphere exists');
  const radius = fade.geometry.parameters.radius;
  assert.ok(radius > OPENING_SHOTS.outdoorNearMax,
    `fade sphere radius ${radius} must exceed outdoorNearMax ${OPENING_SHOTS.outdoorNearMax}`);
  xr.dispose();
});
