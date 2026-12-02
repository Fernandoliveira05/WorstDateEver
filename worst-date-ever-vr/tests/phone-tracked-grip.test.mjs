import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { phoneGrip } from '../src/grip-pose.mjs';
import { approachPoint } from '../src/hand-grab.mjs';

// The game's real phone (wde_51) with a tracked hand goes through the phone
// path, not generic seating: grab, then main.js applyPhoneGrip -> fixGrip with
// phoneGrip(), and the drawn hand uses the 'phone' preset.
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

    const eye = new THREE.Vector3(0, 1.6, .2);
    const fixed = phoneGrip(THREE, wrist, basis, side, eye, new THREE.Vector3(0, 1, 0),
      new THREE.Vector3().copy(prop.body.position));
    physics.fixGrip(side, fixed.position, fixed.orientation, fixed.basis);
    physics.updateGrab(side, palm, basis);
    for (let i = 0; i < 90; i++) physics.tick(1 / 120);

    const pose = physics.handOnObject(side, { position: wrist, orientation: basis, tracked: {} });
    assert.equal(pose.heldBody, prop.body);
    assert.equal(pose.preset, 'phone');
    assert.ok(pose.position.distanceTo(wrist) < .03, `drawn wrist ${pose.position.distanceTo(wrist)}`);
    // The phone moved into the grip and faces the eye (screen on local -Z).
    assert.ok(new THREE.Vector3().copy(prop.body.position).distanceTo(fixed.position) < .02);
    const screen = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion));
    const toEye = eye.clone().sub(prop.body.position).normalize();
    assert.ok(screen.dot(toEye) > .7, `screen faces the eye (${screen.dot(toEye).toFixed(2)})`);
  });
}
