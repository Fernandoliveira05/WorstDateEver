import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { phoneGrip, phoneHold } from '../src/grip-pose.mjs';
import { approachPoint } from '../src/hand-grab.mjs';

// The game's real phone (wde_51) with a tracked hand goes through the phone
// path, not generic seating: grab, then main.js applyPhoneGrip -> fixGrip with
// phoneGrip(), and the drawn hand uses the 'phone' preset at the fixed hold.
const scene = JSON.parse(readFileSync(new URL('../public/assets/bedroom/scene.json', import.meta.url)));
const phoneDef = structuredClone(scene.props.find(prop => prop.id === scene.phone.id));

function world() {
  const root = new THREE.Group();
  const phone = new THREE.Group();
  phone.position.set(0, 1.1, -.3);
  const door = new THREE.Group();
  door.position.set(-4, 0, 0);
  root.add(phone, door);
  const shape = { position: [0, 0, 0], rotation: [0, 0, 0, 1], size: [.1, .1, .1], sphere: false };
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [], soft: [], drawers: [], pulls: [], props: [phoneDef],
    phone: scene.phone, door: { id: 'door', shapes: [shape] },
    station: { position: [9, 9, 9], shape }
  }, id => ({ [scene.phone.id]: phone, door })[id], () => {});
  return physics;
}

for (const side of ['right', 'left']) {
  test(`a tracked ${side} hand holds the real phone with the phone grip`, () => {
    const physics = world();
    const prop = physics.props.get(scene.phone.id);
    assert.ok(prop.def.gripZones?.length, 'phone rails attached');
    const before = new THREE.Vector3().copy(prop.body.position);
    const palm = before.clone().add(new THREE.Vector3(side === 'right' ? .05 : -.05, 0, 0));
    // Palm facing the phone from the side.
    const palmar = new THREE.Vector3(side === 'right' ? -1 : 1, 0, 0);
    const y = side === 'right' ? palmar : palmar.clone().negate();
    const z = new THREE.Vector3(0, -1, 0);
    const x = new THREE.Vector3().crossVectors(y, z);
    const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const wrist = palm.clone().addScaledVector(z, .06);

    assert.ok(physics.grab(side, palm, basis, prop,
      { contact: palm, from: approachPoint(palm, basis, side), wrist }));
    const held = physics.hand.get(side);
    assert.equal(held.seat, undefined, 'the phone does not use generic seating');

    // Before applyPhoneGrip runs (main.js runs it in the same frame, before
    // the hand is drawn) the hand is still drawn holding the phone.
    const early = physics.handOnObject(side, { position: wrist, orientation: basis, tracked: {} });
    assert.equal(early.heldBody, prop.body);

    const fixed = phoneGrip(THREE, wrist, basis, side);
    physics.fixGrip(side, fixed.position, fixed.orientation, fixed.hold);
    physics.updateGrab(side, palm, basis);
    for (let i = 0; i < 90; i++) physics.tick(1 / 120);

    const pose = physics.handOnObject(side, { position: wrist, orientation: basis, tracked: {} });
    assert.equal(pose.heldBody, prop.body);
    assert.equal(pose.preset, 'phone');
    assert.ok(pose.position.distanceTo(wrist) < .03, `drawn wrist ${pose.position.distanceTo(wrist)}`);
    assert.ok(new THREE.Vector3().copy(prop.body.position).distanceTo(fixed.position) < .02);
    // The drawn hand sits exactly at the fixed hold on the phone body.
    const body = new THREE.Quaternion().copy(prop.body.quaternion);
    const local = pose.position.clone().sub(prop.body.position).applyQuaternion(body.clone().invert());
    const hold = phoneHold(THREE, side);
    assert.ok(local.distanceTo(hold.position) < 1e-6);
    assert.ok(body.invert().multiply(pose.orientation).angleTo(hold.quaternion) < 1e-5);
  });
}

// Wherever the phone is grabbed, it ends at the same hold in the same hand,
// and the hand drawn on it is the same relative to the case.
for (const side of ['right', 'left']) {
  test(`the ${side} phone hold does not depend on where the phone was grabbed`, () => {
    const results = [];
    for (const [dx, dy, dz, roll] of [[.05, 0, 0, 0], [.03, .08, .02, .9], [-.04, -.07, .01, -1.3]]) {
      const physics = world();
      const prop = physics.props.get(scene.phone.id);
      const at = new THREE.Vector3().copy(prop.body.position);
      const contact = at.clone().add(new THREE.Vector3(side === 'right' ? dx : -dx, dy, dz));
      const basis = new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, .4, side === 'right' ? 1.2 : -1.2));
      const wrist = contact.clone().add(new THREE.Vector3(0, 0, .06).applyQuaternion(basis));
      assert.ok(physics.grab(side, contact, basis, prop, { contact, from: approachPoint(contact, basis, side), wrist }));
      // The same hand pose for every grab, once the phone is in the hand.
      const handWrist = new THREE.Vector3(side === 'right' ? .12 : -.12, 1.25, -.25);
      const handBasis = new THREE.Quaternion().setFromEuler(new THREE.Euler(.3, .2, side === 'right' ? -.4 : .4));
      for (let i = 0; i < 120; i++) {
        const fixed = phoneGrip(THREE, handWrist, handBasis, side);
        physics.fixGrip(side, fixed.position, fixed.orientation, fixed.hold);
        physics.updateGrab(side, handWrist, handBasis);
        physics.tick(1 / 120);
      }
      const pose = physics.handOnObject(side, { position: handWrist, orientation: handBasis, tracked: {} });
      assert.equal(pose.preset, 'phone');
      results.push({ phone: new THREE.Vector3().copy(prop.body.position), rotation: new THREE.Quaternion().copy(prop.body.quaternion), pose });
    }
    for (const { phone, rotation, pose } of results.slice(1)) {
      assert.ok(phone.distanceTo(results[0].phone) < .002, `phone position ${phone.distanceTo(results[0].phone)}`);
      assert.ok(rotation.angleTo(results[0].rotation) < .01, `phone rotation ${rotation.angleTo(results[0].rotation)}`);
      assert.ok(pose.position.distanceTo(results[0].pose.position) < .002);
      assert.ok(pose.orientation.angleTo(results[0].pose.orientation) < .01);
    }
  });
}


test('a tracked hand with a live physical proxy reports its frame correction without throwing', () => {
  // Regression: handOnObject referenced the later `rotation` binding in its
  // physical-hand branch (temporal dead zone), aborting poseAvatar every frame
  // for tracked hands before the avatar hand meshes could be drawn.
  const physics = world();
  const position = new THREE.Vector3(2, 1.4, 0);
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.1, .2, .3));
  assert.ok(physics.physicalHands.setPose('left', position, rotation, 0, position));
  const pose = physics.handOnObject('left', { position, orientation: rotation, tracked: {} });
  assert.ok(pose.trackingCorrection, 'physical tracked hand has a tracking correction');
  assert.equal(pose.trackingCorrection.fromPosition, physics.physicalHands.get('left').position);
  assert.equal(pose.trackingCorrection.fromRotation, physics.physicalHands.get('left').rotation);
  assert.ok(pose.trackingCorrection.position instanceof THREE.Vector3);
  assert.ok(pose.trackingCorrection.rotation instanceof THREE.Quaternion);
  assert.ok(pose.trackingCorrection.rotation.angleTo(rotation) < 1e-6);
});
