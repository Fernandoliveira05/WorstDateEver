import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createSceneMechanismSystem, doorDescriptor } from '../src/interaction/scene-mechanisms.mjs';

// Regression: the venue entrance is a free (friction) hinge. It used to creep
// at ~0.136 m/s with no contacts because the mechanism read the solver's
// gravity-induced angular velocity back into its scalar state every step.
test('a free venue door stays at rest with no contacts', () => {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const mechanisms = createSceneMechanismSystem({ world, events: null });
  const pivot = new THREE.Group();
  pivot.position.set(3.72, 0, -7.72);
  const door = mechanisms.addHinge(doorDescriptor({
    object: pivot,
    objectId: 'venue-door-entrance',
    joint: { type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-108, 5],
      damping: .22, friction: .08, spring: .06, latch: 'friction' },
    size: [.94, 2.15, .1],
    centre: [.47, 1.075, 0],
    mass: 14
  }));
  const dt = 1 / 72;
  for (let i = 0; i < 360; i++) {
    mechanisms.step(dt);
    world.step(dt, dt, 3);
    mechanisms.sync();
  }
  const tipSpeed = Math.abs(door.mechanism.velocity) * .47;
  assert.ok(Math.abs(door.mechanism.value) < 1e-4,
    `door opened ${door.mechanism.value} rad with no contacts`);
  assert.ok(tipSpeed < .002, `door tip drifts at ${tipSpeed.toFixed(4)} m/s`);
  assert.ok(door.body.velocity.length() < .002,
    `door body carries ${door.body.velocity.length().toFixed(4)} m/s of gravity with no contacts`);
});
