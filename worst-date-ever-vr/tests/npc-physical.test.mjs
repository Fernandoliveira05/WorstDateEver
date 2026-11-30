import test from 'node:test';
import assert from 'node:assert/strict';
import { handImpactKind, objectImpactKind } from '../src/date/npc-physical.mjs';

test('hand impacts distinguish touch, push, slap and punch', () => {
  assert.equal(handImpactKind(.4), null);
  assert.equal(handImpactKind(1.3), 'tap');
  assert.equal(handImpactKind(3.0), 'push');
  assert.equal(handImpactKind(5.0), 'slap');
  assert.equal(handImpactKind(8.0), 'punch');
});

test('object impact scales by mass as well as speed', () => {
  assert.equal(objectImpactKind(1.0, .05), null);
  assert.equal(objectImpactKind(5.0, .1), 'tap');
  assert.equal(objectImpactKind(7.0, .25), 'push');
  assert.equal(objectImpactKind(9.0, .5), 'slap');
  assert.equal(objectImpactKind(12.0, 1.2), 'punch');
});
