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
