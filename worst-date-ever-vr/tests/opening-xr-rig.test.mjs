import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  headingOf, wrapAngle, stepYaw, headYawOf, rigYawFor, rigPositionFor, dipLevel, phoneViewpoint,
  createXrCinematicRig, XR_COMFORT
} from '../src/cinematic/xr-cinematic-rig.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

/** Rotates (x, z) by yaw like THREE's R_y. */
function rotate(x, z, yaw) { return { x: x * Math.cos(yaw) + z * Math.sin(yaw), z: -x * Math.sin(yaw) + z * Math.cos(yaw) }; }

test('heading convention matches R_y applied to +Z', () => {
  for (const yaw of [0, .4, -1.2, 2.9]) {
    const v = rotate(0, 1, yaw);
    close(headingOf(v.x, v.z), wrapAngle(yaw));
  }
});

test('head yaw is the heading of the view direction (−Z) and ignores pitch', () => {
  close(Math.abs(headYawOf(new THREE.Quaternion())), Math.PI);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.6, .5, 0, 'YXZ'));
  close(headYawOf(q), headingOf(-Math.sin(.5), -Math.cos(.5)));
});

test('the shot heading lands in front of the captured head and the head on the shot position', () => {
  const shot = { px: 3, py: 20, pz: -4, tx: 8, tz: 1 };
  const headQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 1.1, 0, 'YXZ'));
  const headYaw = headYawOf(headQ);
  const yaw = rigYawFor(shot, headYaw);
  const offset = { x: .3, y: 1.5, z: -.2 };
  const place = rigPositionFor(shot, offset, yaw);
  const world = rotate(offset.x, offset.z, yaw);
  close(place.x + world.x, shot.px); close(place.y + offset.y, shot.py); close(place.z + world.z, shot.pz);
  // Head forward in world = rig yaw + head yaw = shot heading.
  close(wrapAngle(yaw + headYaw), headingOf(shot.tx - shot.px, shot.tz - shot.pz));
  assert.equal(rigYawFor({ px: 0, py: 0, pz: 0, tx: .01, tz: 0 }, 0), null, 'straight down has no heading');
});

test('rig yaw eases, is rate-capped, and holds while the head turns', () => {
  const dt = 1 / 72;
  let yaw = 0;
  for (let i = 0; i < 72; i++) {
    const next = stepYaw(yaw, 2, dt);
    assert.ok(Math.abs(next - yaw) <= XR_COMFORT.maxYawRate * dt + 1e-9);
    yaw = next;
  }
  assert.ok(yaw > 0 && yaw < 2);
  assert.equal(stepYaw(yaw, 2, dt, XR_COMFORT, XR_COMFORT.headTurnHold + .1), yaw, 'no rig turn while the user turns');
});

function fakeRig(head) {
  const rig = new THREE.Group();
  const entity = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  rig.add(entity); entity.add(camera);
  rig.position.set(0, .2, 0);
  const xr = createXrCinematicRig(THREE, {
    rig, cameraEntity: entity, viewCamera: camera,
    headPose: () => ({ transform: { position: head.p, orientation: head.q } })
  });
  return { rig, xr };
}

test('the rig stays level, the head stays free, and a shot entry re-aims to the current head', () => {
  const head = { p: new THREE.Vector3(.1, 1.6, 0), q: new THREE.Quaternion() };
  const { rig, xr } = fakeRig(head);
  const pose = { position: new THREE.Vector3(0, 10, 0), target: new THREE.Vector3(0, 4, -10) };   // pitched-down shot
  const euler = new THREE.Euler();
  for (let i = 0; i < 120; i++) {
    xr.apply(pose, 1 / 72);
    euler.setFromQuaternion(rig.quaternion, 'YXZ');
    close(euler.x, 0); close(euler.z, 0);
  }
  const yawBefore = xr.yaw;
  // The user turns their head quickly: the rig does not turn with it.
  const turn = new THREE.Euler(0, 0, 0, 'YXZ');
  for (let i = 1; i <= 20; i++) {
    turn.y = i * .05;
    head.q.setFromEuler(turn);
    xr.apply(pose, 1 / 72);
  }
  close(xr.yaw, yawBefore, 1e-9);
  // Next shot: its look direction is brought in front of the new head yaw, gently.
  xr.shotEntry();
  for (let i = 0; i < 72 * 8; i++) xr.apply(pose, 1 / 72);
  close(wrapAngle(xr.yaw + headYawOf(head.q) - headingOf(0, -10)), 0, 1e-3);
  xr.release();
  close(rig.position.y, .2);
});

test('cuts blink to black, dips follow the configured window', () => {
  const head = { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion() };
  const { xr } = fakeRig(head);
  const a = { position: new THREE.Vector3(0, 5, 0), target: new THREE.Vector3(0, 5, -1) };
  for (let i = 0; i < 60; i++) xr.apply(a, 1 / 60);
  close(xr.fade, 0);
  xr.apply({ position: new THREE.Vector3(30, 5, 0), target: new THREE.Vector3(30, 5, -1) }, 1 / 60);
  for (let i = 0; i < 8; i++) xr.apply(null, 1 / 60);
  assert.ok(xr.fade > .5, 'a cut blinks');
  const [dip] = XR_COMFORT.dips;
  close(dipLevel(dip.state, dip.at), 1);
  close(dipLevel(dip.state, dip.at + dip.length), 0);
  close(dipLevel('CITY_ESTABLISHING', dip.at), 0);
});

test('no vignette or tunnelling: only the full-view fade sphere, the skip ring and the prompt', () => {
  assert.ok(!('vignette' in XR_COMFORT) && !('wideVignette' in XR_COMFORT));
  const head = { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion() };
  const rig = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  rig.add(camera);
  const xr = createXrCinematicRig(THREE, { rig, viewCamera: camera, headPose: () => ({ transform: { position: head.p, orientation: head.q } }) });
  assert.ok(!('vignette' in xr) && !('setWideVignette' in xr));
  // Fast flight (40 m/s) in the open: nothing darkens any part of the view.
  for (let i = 0; i < 200; i++) {
    xr.apply({ position: new THREE.Vector3(0, 30, -i * .5), target: new THREE.Vector3(0, 28, -i * .5 - 10) }, 1 / 80);
  }
  close(xr.fade, 0);
  const visible = [];
  camera.traverseVisible(o => { if (o.isMesh) visible.push(o.name); });
  assert.deepEqual(visible, []);
  camera.traverse(o => { if (o.isMesh) assert.ok(!(o.material.isShaderMaterial), 'no shader overlay (vignette) exists'); });
});

test('dips mark the two perspective changes', () => {
  assert.deepEqual(XR_COMFORT.dips.map(d => d.state), ['BIRD_POV_TRANSITION', 'HOUSE_APPROACH']);
  for (const d of XR_COMFORT.dips) assert.ok(d.length <= .5, 'short');
});

test('phone viewpoint sits out from and above the phone, looking at it', () => {
  const view = phoneViewpoint([0, .7, 0], [2, 1.5, 0]);
  close(view.position[0], XR_COMFORT.phone.out); close(view.position[1], .7 + XR_COMFORT.phone.up); close(view.position[2], 0);
  assert.deepEqual(view.target, [0, .7, 0]);
});
