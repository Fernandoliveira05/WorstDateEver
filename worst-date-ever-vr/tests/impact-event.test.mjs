import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import {
  IMPACT_REGIONS, IMPACT_SIDES, IMPACT_SOURCES, buildImpactEvent, compactImpact,
  describeImpact, impactLocalDir, impactRegion, isImpactEvent, normalizeSeverity
} from '../src/date/impact-event.mjs';

const identity = { x: 0, y: 0, z: 0, w: 1 };
const yaw180 = { x: 0, y: 1, z: 0, w: 0 }; // 180° about Y

test('region enum is exactly the six actor regions (no pelvis)', () => {
  assert.deepEqual(IMPACT_REGIONS, ['head', 'torso', 'armL', 'armR', 'legL', 'legR']);
  assert.deepEqual(IMPACT_SIDES, ['front', 'back', 'left', 'right', 'up']);
  assert.deepEqual(IMPACT_SOURCES, ['thrown', 'held', 'hand', 'env']);
});

test('ragdoll and sensor part keys map to the coarse actor region', () => {
  assert.equal(impactRegion('head'), 'head');
  assert.equal(impactRegion('neck'), 'head');
  assert.equal(impactRegion('chest'), 'torso');
  assert.equal(impactRegion('abdomen'), 'torso');
  // Pelvis and hips are torso, never a seventh region.
  assert.equal(impactRegion('pelvis'), 'torso');
  assert.equal(impactRegion('hips'), 'torso');
  assert.equal(impactRegion('upperArmL'), 'armL');
  assert.equal(impactRegion('lowerArmR'), 'armR');
  assert.equal(impactRegion('handL'), 'armL');
  assert.equal(impactRegion('thighR'), 'legR');
  assert.equal(impactRegion('shinL'), 'legL');
  assert.equal(impactRegion('kneeR'), 'legR');
  assert.equal(impactRegion('shoulderL'), 'armL');
});

test('the hit side is actor-local: rotating the actor flips the world direction', () => {
  assert.equal(impactLocalDir([1, 0, 0], identity).side, 'right');
  assert.equal(impactLocalDir([1, 0, 0], yaw180).side, 'left');
  assert.equal(impactLocalDir([-1, 0, 0], identity).side, 'left');
  assert.equal(impactLocalDir([0, 0, 1], identity).side, 'back');
  assert.equal(impactLocalDir([0, 0, -1], identity).side, 'front');
  assert.equal(impactLocalDir([0, -1, 0], identity).side, 'up');
});

test('buildImpactEvent normalises every field and freezes the result', () => {
  const event = buildImpactEvent({
    t: 12.3456,
    prop: { id: 'berry-3', kind: 'strawberry', material: 'fruit', body: { mass: .008 } },
    speed: 3.21,
    impulse: .0257,
    worldDir: { x: 0, y: 0, z: -1 },
    actorQuaternion: identity,
    part: 'head',
    bone: 'Head',
    point: { x: 0, y: 1.5, z: -0.4 },
    rawSeverity: 4.1,
    source: 'object',
    actorState: 'ragdoll'
  });
  assert.ok(Object.isFrozen(event));
  assert.equal(event.objectKind, 'strawberry');
  assert.equal(event.material, 'fruit');
  assert.equal(event.mass, .008);
  assert.equal(event.speed, 3.21);
  assert.equal(event.region, 'head');
  assert.equal(event.source, 'thrown');
  assert.equal(event.localDir, 'front');
  assert.deepEqual(event.point, [0, 1.5, -0.4]);
  assert.ok(event.severity > .75 && event.severity <= 1, 'a knockdown normalises near 1');
  assert.ok(isImpactEvent(event));
});

test('a hand impact defaults to skin material and hand source', () => {
  const event = buildImpactEvent({
    t: 0, speed: 5, impulse: 3, worldDir: [1, 0, 0], part: 'chest', source: 'hand'
  });
  assert.equal(event.material, 'skin');
  assert.equal(event.objectKind, 'hand');
  assert.equal(event.source, 'hand');
  assert.equal(event.region, 'torso');
});

test('severity normalisation is monotone and saturating', () => {
  assert.ok(normalizeSeverity(0) === 0);
  assert.ok(normalizeSeverity(1) < normalizeSeverity(2));
  assert.ok(normalizeSeverity(2) < normalizeSeverity(4));
  assert.ok(normalizeSeverity(100) === 1);
});

test('compactImpact fits the server wire schema', () => {
  const schema = JSON.parse(readFileSync(
    new URL('../specs/002-vr-first-date/contracts/date-context.schema.json', import.meta.url)));
  const validate = new Ajv2020().compile(schema.properties.world.properties.impacts.items);
  const event = buildImpactEvent({
    t: 1, prop: { id: 'biscuit-1', kind: 'biscuit', material: 'biscuit', body: { mass: .02 } },
    speed: 2, impulse: .04, worldDir: [0, 0, -1], part: 'torso', source: 'thrown',
    actorState: 'staggering'
  });
  const compact = compactImpact(event);
  assert.deepEqual(Object.keys(compact).sort(),
    ['actorState', 'id', 'localDir', 'material', 'objectKind', 'region', 'severity', 'source', 't']);
  assert.ok(validate(compact), JSON.stringify(validate.errors));
});

test('describeImpact renders a prompt-safe PT-BR line', () => {
  const event = buildImpactEvent({
    t: 1, prop: { id: 'strawberry-1', kind: 'strawberry', material: 'fruit', body: { mass: .008 } },
    speed: 3, impulse: .024, worldDir: [0, 0, -1], part: 'head', source: 'thrown',
    actorState: 'active'
  });
  const line = describeImpact(event);
  assert.match(line, /strawberry/);
  assert.match(line, /cabeça/);
  assert.match(line, /pela frente/);
});
