import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { createLiquidRuntime } from '../src/interaction/liquid-runtime.mjs';
import { buildChairBody, createChairRig } from '../src/interaction/chair-runtime.mjs';
import {
  addDynamicBox,
  addStaticBox,
  createPhysicsWorld,
  isOutsideBounds,
  isSleeping,
  makeKinematic,
  makeStatic,
  moveKinematic,
  releaseDynamic,
  releaseProp,
  stepPhysics
} from '../src/physics-world.mjs';

test('gravity drops a prop onto a static room surface', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [2, 0.1, 2], [0, -0.05, 0]);
  const body = addDynamicBox(world, {
    size: [0.2, 0.2, 0.2],
    mass: 0.2,
    position: [0, 1, 0]
  });
  for (let i = 0; i < 288; i++) { stepPhysics(world, 1 / 72); }
  assert.ok(body.position.y > 0.09);
  assert.ok(body.position.y < 0.16);
  assert.ok(isSleeping(body));
});

test('static desk blocks a falling phone-sized body', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [2, 0.07, 0.92], [0, 0.7525, 0]);
  const body = addDynamicBox(world, {
    size: [0.18, 0.30, 0.023],
    mass: 0.17,
    position: [0, 1.4, 0]
  });
  for (let i = 0; i < 288; i++) { stepPhysics(world, 1 / 72); }
  // The thin phone tips over and rests flat on the desk instead of falling
  // through it; its center settles near half the phone thickness above the top.
  assert.ok(body.position.y > 0.78);
  assert.ok(body.position.y < 0.83);
});

test('two dynamic props collide and transfer motion', () => {
  const world = createPhysicsWorld();
  world.gravity.set(0, 0, 0);
  addStaticBox(world, [4, 0.1, 4], [0, -0.05, 0]);
  const first = addDynamicBox(world, { size: [0.2, 0.2, 0.2], mass: 0.2, position: [0, 0.2, 0] });
  const second = addDynamicBox(world, { size: [0.2, 0.2, 0.2], mass: 0.2, position: [0.55, 0.2, 0] });
  first.velocity.set(2, 0, 0);
  for (let i = 0; i < 144; i++) { stepPhysics(world, 1 / 72); }
  assert.ok(second.position.x > 0.55);
  assert.ok(second.velocity.length() > 0.05);
});

test('kinematic hand pose produces a release velocity', () => {
  const world = createPhysicsWorld();
  const body = addDynamicBox(world, {
    size: [0.18, 0.30, 0.023],
    mass: 0.17,
    position: [0, 1.2, 0]
  });
  makeKinematic(body);
  const position = { x: 0.12, y: 1.24, z: -0.4 };
  const quaternion = { x: 0, y: 0, z: 0, w: 1 };
  moveKinematic(body, position, quaternion, 0.05);
  assert.ok(body.velocity.x > 2);
  assert.ok(Math.abs(body.position.y - 1.24) < 1e-6);
  releaseDynamic(body);
  assert.equal(body.type, 1);
  assert.ok(body.velocity.length() > 5.9);
  assert.ok(body.velocity.length() <= 6.001);
});

test('a placement release drops the hand-drive velocity instead of throwing', () => {
  const world = createPhysicsWorld();
  const body = addDynamicBox(world, { size: [0.07, 0.26, 0.07], mass: 0.31, position: [0, 1.2, 0] });
  makeKinematic(body);
  // Simulate the residual velocity of a hand lift, as the venue's driveHeldBody
  // leaves it on the kinematic body before release.
  moveKinematic(body, { x: 0, y: 1.55, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 1 / 30);
  body.angularVelocity.set(0, 12, 0);
  assert.ok(body.velocity.length() > 2, 'the hand was moving');
  releaseProp(body, { throwIt: false, velocity: body.velocity });

  assert.equal(body.type, 1, 'dynamic again');
  assert.equal(body.velocity.length(), 0, 'placing does not throw the prop');
  assert.equal(body.angularVelocity.length(), 0, 'placing does not spin the prop');

  // A real throw keeps the hand's linear speed (still clamped).
  makeKinematic(body);
  body.velocity.set(4.2, 0, 0);
  releaseProp(body, { throwIt: true, velocity: { x: 4.2, y: 0, z: 0 } });
  assert.ok(Math.abs(body.velocity.length() - 4.2) < 1e-6);
});

test('a 0.4 m drop still lands at the same speed after the release fix', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [2, 0.1, 2], [0, -0.05, 0]);
  const body = addDynamicBox(world, { size: [0.07, 0.26, 0.07], mass: 0.31, position: [0, 0.53, 0] });
  let peak = 0;
  for (let i = 0; i < 144; i++) {
    stepPhysics(world, 1 / 72);
    // The glass body is 0.26 tall, so its centre is 0.13 above the floor at
    // rest; sample only while it is still in the air.
    if (body.position.y > 0.15) peak = Math.max(peak, Math.abs(body.velocity.y));
  }
  // v = sqrt(2 g h) for 0.4 m is 2.8 m/s: below the 3 m/s glass break speed.
  assert.ok(peak > 2.4 && peak < 3.0, `impact ${peak.toFixed(2)} m/s`);
});

test('bounds predicate catches a phone that fell out of the room', () => {
  const world = createPhysicsWorld();
  const body = addDynamicBox(world, { size: [0.1, 0.1, 0.1], mass: 0.1, position: [0, 3.5, 0] });
  const bounds = { minX: -2.4, maxX: 2.4, minY: -0.2, maxY: 2.85, minZ: -3.3, maxZ: 2.1 };
  assert.equal(isOutsideBounds(body, bounds), true);
  body.position.set(0, 1, 0);
  assert.equal(isOutsideBounds(body, bounds), false);
});

test('64 rotated grab, drop, refill and pour cycles preserve the authored mass tensor', () => {
  const world = createPhysicsWorld();
  const size = [.12, .26, .10];
  const mass = .31;
  const body = addDynamicBox(world, {
    size, mass, position: [0, .35, 0],
    quaternion: new CANNON.Quaternion().setFromEuler(.4, .2, .7)
  });
  const inertia = [
    mass * (size[1] ** 2 + size[2] ** 2) / 12,
    mass * (size[0] ** 2 + size[2] ** 2) / 12,
    mass * (size[0] ** 2 + size[1] ** 2) / 12
  ];
  const snapshot = () => [body.mass, body.invMass, body.inertia.toArray(), body.invInertia.toArray()];
  const original = snapshot();
  original[2].forEach((value, i) => assert.ok(Math.abs(value - inertia[i]) < 1e-12));

  const root = new THREE.Group();
  function vessel(id, y, vesselBody) {
    const object = new THREE.Group();
    object.position.y = y;
    root.add(object);
    vesselBody.material = { name: 'glass' };
    return { def: { id }, active: true, object, body: vesselBody,
      profile: { modules: { LiquidContainer: {
        center: [0, 0, 0], interior: [[0, .04], [.1, .04]],
        capacityL: .5, fillL: 0, pourable: true
      } } } };
  }
  const source = vessel('source', .35, body);
  const receiver = vessel('receiver', 0, new CANNON.Body({ mass: .29 }));
  const liquid = createLiquidRuntime(THREE, root,
    new Map([['source', source], ['receiver', receiver]]), createInteractionEvents());

  let seed = 682;
  function angle() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 2 ** 32 * 2 * Math.PI;
  }

  for (let i = 0; i < 64; i++) {
    if (i % 2) makeKinematic(body);
    else makeStatic(body);
    source.object.rotation.set(Math.PI, angle(), 0, 'YXZ');
    source.liquid.fillL = .025;
    receiver.liquid.fillL = 0;
    for (let frame = 0; frame < 100; frame++) liquid.tick(1 / 120);
    assert.equal(source.liquid.fillL, 0);
    assert.ok(Math.abs(receiver.liquid.fillL - .025) < 1e-8);
    body.quaternion.setFromEuler(angle(), angle(), angle());
    releaseProp(body, { throwIt: i % 2 === 1, velocity: { x: 1, y: 0, z: 0 } });
    assert.deepEqual(snapshot(), original);
    assert.equal(body.invMassSolve, original[1]);
    assert.deepEqual(body.invInertiaSolve.toArray(), original[3]);
  }
});

test('a chair returns to its authored compound inertia after changing occupancy at a tilted pose', () => {
  const world = createPhysicsWorld();
  const body = buildChairBody(CANNON, world, { mass: 8.1, yaw: .6 });
  const rig = createChairRig({ body, CANNON });
  const inertia = body.inertia.toArray();
  rig.setOccupied(true);
  assert.equal(body.invMass, 0);
  body.quaternion.setFromEuler(.3, 2.1, 1.2);
  rig.setOccupied(false);
  assert.equal(body.mass, 8.1);
  assert.equal(body.invMass, 1 / 8.1);
  assert.deepEqual(body.inertia.toArray(), inertia);
});

test('a released small prop hits a thin table at speed and honors collision masks', () => {
  function fire(disabled) {
    const world = createPhysicsWorld();
    world.gravity.setZero();
    const table = addStaticBox(world, [1, .01, 1], [0, 0, 0]);
    const prop = addDynamicBox(world, { size: [.02, .02, .02], mass: .1, position: [0, .06, 0] });
    if (disabled) table.collisionFilterMask = 0;
    let impact = 0;
    prop.addEventListener('collide', ({ contact }) => { impact = Math.abs(contact.getImpactVelocityAlongNormal()); });
    releaseProp(prop, { throwIt: true, velocity: { x: 0, y: -6, z: 0 } });
    for (let step = 0; step < 4; step++) stepPhysics(world, 1 / 72);
    return { impact, y: prop.position.y };
  }

  const solid = fire(false);
  assert.ok(solid.y > 0, 'the projectile did not reach the opposite side of the tabletop');
  assert.ok(solid.impact > 5, 'the sweep preserved the speed until contact');
  const filtered = fire(true);
  assert.equal(filtered.impact, 0);
  assert.ok(filtered.y < 0, 'the filtered tabletop does not block the projectile');
});
