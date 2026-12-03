import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDynamicBox,
  addStaticBox,
  createPhysicsWorld,
  isOutsideBounds,
  isSleeping,
  makeKinematic,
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
