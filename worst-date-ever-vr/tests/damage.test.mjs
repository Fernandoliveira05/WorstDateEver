import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveMass, impactEnergy, impactDamage, createDamageState } from '../src/interaction/damage.mjs';

test('impact damage uses normal energy, reduced mass and optional impulse threshold', () => {
  assert.equal(effectiveMass(2, 0), 2);
  assert.equal(effectiveMass(2, 2), 1);
  assert.equal(impactEnergy(2, 3), 9);
  const component = { threshold: 3, impulseNs: 5 };
  const impact = { mass: 2, otherMass: 0, normalSpeed: 1, impulse: 0 };
  assert.equal(impactDamage(component, impact), 0);
  assert.equal(impactDamage(component, { ...impact, normalSpeed: 3 }), 1);
  assert.equal(impactDamage(component, { ...impact, impulse: 5 }), 1);
  assert.ok(impactDamage(component, { ...impact, normalSpeed: 3, otherMass: 2 }) < 1);
});

test('damage accumulates independently and fracture is terminal', () => {
  const state = createDamageState({ health: 1, components: [{ id: 'glass' }, { id: 'hinge' }] });
  assert.equal(state.apply('glass', .25).stage, 0);
  assert.equal(state.apply('glass', .25).stage, 1);
  assert.equal(state.apply('hinge', .25).stage, 0);
  assert.equal(state.apply('glass', .5).stage, 2);
  assert.equal(state.apply('glass', .5), null);
});

test('breakable effects run after the solver and publish each component fracture once', async () => {
  const { Body, Vec3, Material } = await import('cannon-es');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createBreakables } = await import('../src/interaction/breakables.mjs');
  const events = createInteractionEvents();
  const breakables = createBreakables(events);
  const bodyA = new Body({ mass: 1, material: new Material('glass') });
  const bodyB = new Body({ mass: 0 });
  bodyA.userData = { interactionId: 'test-glass' };
  const stages = [], broken = [];
  events.on('break', detail => broken.push(detail));
  breakables.register(bodyA, { profile: { health: 1, components: [{ id: 'body', threshold: 3 }] },
    onStage: detail => stages.push(detail.stage) });
  const hit = { bodyA, bodyB, point: new Vec3(), normal: new Vec3(0, -1, 0), normalSpeed: 3, impulse: 1 };
  events.emit('impact', hit);
  assert.equal(broken.length, 0);
  breakables.flush();
  assert.deepEqual(stages, [2]);
  assert.equal(broken[0].objectId, 'test-glass');
  assert.equal(broken[0].material, 'glass');
  events.emit('impact', hit);
  breakables.flush();
  assert.equal(broken.length, 1);
});
