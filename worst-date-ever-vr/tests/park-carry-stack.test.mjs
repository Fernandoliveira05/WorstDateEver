// Park stacked pickup (T2): the lower of two stacked props (cheese on the
// board, bread on the plate, bread in the basket, a book on a book) can be
// picked up and lifted, and the upper one stays a physical body the whole time:
// it is carried by contact and friction or slides off, never teleported, never
// sunk into the lower one. Bodies are built from park-layout.json with the
// same profile/compound-shape path the venue uses, and driven by the venue's
// hold step (wakeTouching at pickup, collectRiders + driveHeldBody per step).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import layout from '../content/shared/park-layout.json' with { type: 'json' };
import { addStaticBox, createPhysicsWorld, driveHeldBody, releaseDynamic } from '../src/physics-world.mjs';
import { applyScenePropProfile, createSceneProfileRuntime } from '../src/date/scene-profile-runtime.js';
import { profileIdForSceneObject } from '../src/interaction/scene-coverage.mjs';
import { collectRiders, wakeTouching } from '../src/interaction/containers.mjs';
import {
  gripZoneDistance, preferStackIntent, rankGrabCandidates, restsOn
} from '../src/interaction/stack-select.mjs';
import { tabletopGripZones } from '../src/date/venue-grips.js';
import { gripSurface } from '../src/grip-pose.mjs';

const entries = Object.fromEntries(layout.props.map(entry => [entry.id, entry]));

function park(ids, extra = []) {
  const world = createPhysicsWorld();
  const runtime = createSceneProfileRuntime(CANNON, world);
  addStaticBox(world, [4, .1, 4], [0, -.05, 0]);
  const props = {};
  for (const entry of [...ids.map(id => entries[id]), ...extra]) {
    const body = new CANNON.Body({ mass: entry.mass, position: new CANNON.Vec3(...entry.position),
      linearDamping: .35, angularDamping: .4 });
    for (const { size, position } of entry.shapes)
      body.addShape(new CANNON.Box(new CANNON.Vec3(...size.map(value => value / 2))), new CANNON.Vec3(...position));
    body.userData = {};
    world.addBody(body);
    const prop = { id: entry.id, body, size: entry.size,
      grip_zones: tabletopGripZones(entry.id, entry.size, { grip: entry.grip }) };
    const profile = runtime.resolve(entry.profileId ?? profileIdForSceneObject(entry.id));
    if (profile) applyScenePropProfile(prop, profile, runtime, { CANNON_NS: CANNON });
    props[entry.id] = prop;
  }
  return { world, props };
}

// Penetration of the deepest contact between two bodies (m, positive = overlap).
function overlap(world, a, b) {
  let worst = 0;
  for (const c of world.contacts) {
    if (!(c.bi === a && c.bj === b) && !(c.bi === b && c.bj === a)) continue;
    const gap = new CANNON.Vec3();
    c.bj.position.vadd(c.rj, gap);
    gap.vsub(c.bi.position.vadd(c.ri), gap);
    worst = Math.max(worst, gap.dot(c.ni));
  }
  return worst;
}

// Pick up `base` the way the venue does, lift it `rise` m and carry it
// sideways at .5 m/s. Returns the rider's offset drift and the worst overlap.
function liftAndCarry(world, base, rider, { fixed = true, rise = .3 } = {}) {
  for (const body of world.bodies) if (body.mass > 0) body.sleep();
  const start = base.position.clone();
  const offset = rider.position.vsub(base.position);
  const rotation = base.quaternion.clone();
  releaseDynamic(base);
  if (fixed) wakeTouching(base, world.bodies);
  let drift = 0, deepest = 0;
  for (let i = 0; i < 180; i++) {
    const riders = fixed ? collectRiders(new Set([base]), world.contacts).get(base) : null;
    for (const body of riders?.bodies ?? []) body.wakeUp();
    const target = { x: start.x + (i > 80 ? Math.min(.4, (i - 80) * .5 / 72) : 0),
      y: start.y + Math.min(rise, i * .005), z: start.z };
    driveHeldBody(base, target, rotation, world.contacts, 8, riders?.carried);
    world.step(1 / 72, 1 / 72, 3);
    assert.ok([base.position.y, rider.position.y].every(Number.isFinite), 'NaN');
    drift = Math.max(drift, rider.position.vsub(base.position).vsub(offset).length());
    deepest = Math.max(deepest, overlap(world, base, rider));
  }
  return { rise: base.position.y - start.y, drift, deepest, moved: base.position.x - start.x };
}

for (const [base, rider] of [['park-board', 'picnic_sandwich'], ['park-cheese-plate', 'park-cheese-bread'],
  ['park-book-manual', 'park-book-poems']]) {
  test(`lifting ${base} carries the asleep ${rider} by contact`, () => {
    const { world, props } = park([base, rider]);
    const lower = props[base].body, upper = props[rider].body;
    const result = liftAndCarry(world, lower, upper);
    assert.ok(result.rise > .27, `${base} rises (${result.rise.toFixed(3)} m)`);
    assert.ok(result.moved > .35, `${base} follows sideways (${result.moved.toFixed(3)} m)`);
    assert.ok(result.drift < .04, `${rider} rides along (drift ${result.drift.toFixed(3)} m)`);
    assert.ok(result.deepest < .01, `no interpenetration (${result.deepest.toFixed(4)} m)`);
    assert.ok(upper.collisionResponse && upper.type === CANNON.Body.DYNAMIC, 'rider still collides');
  });
}

test('without waking riders and ignoring their contacts, the old drive cannot carry the cheese', () => {
  const { world, props } = park(['park-board', 'picnic_sandwich']);
  const result = liftAndCarry(world, props['park-board'].body, props.picnic_sandwich.body, { fixed: false });
  assert.ok(result.drift > .1, `the cheese is launched or left behind (${result.drift.toFixed(3)} m)`);
});

// No bread prop ships inside the park basket, so seed one on its floor.
const basketBread = { id: 'basket-bread', mass: .15, profileId: null,
  position: [-.74323, .0484 + .031 + .001, -.62803], size: [.26, .06, .08],
  shapes: [{ size: [.26, .06, .08], position: [0, 0, 0] }] };

test('lifting the basket carries the bread inside it', () => {
  const { world, props } = park(['picnic_basket'], [basketBread]);
  const basket = props.picnic_basket.body, bread = props['basket-bread'].body;
  for (let i = 0; i < 120; i++) world.step(1 / 72);
  assert.ok(basket.shapes.length > 1, 'the basket is a hollow compound');
  const result = liftAndCarry(world, basket, bread);
  assert.ok(result.rise > .27, `basket rises (${result.rise.toFixed(3)} m)`);
  assert.ok(result.drift < .04, `bread rides inside (drift ${result.drift.toFixed(3)} m)`);
  assert.ok(result.deepest < .01, `no interpenetration (${result.deepest.toFixed(4)} m)`);
});

// Selection, as the venue measures it: physical collider, a visual box of the
// authored size, and the authored grip zones.
const box = (prop, point) => {
  const local = new THREE.Vector3().copy(point).sub(prop.body.position)
    .applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion).invert());
  const half = prop.size.map(value => value / 2);
  const q = [Math.abs(local.x) - half[0], Math.abs(local.y) - half[1], Math.abs(local.z) - half[2]];
  return Math.hypot(...q.map(value => Math.max(value, 0))) + Math.min(Math.max(...q), 0);
};
const measure = {
  body: prop => prop.body,
  collider: (prop, point) => gripSurface(THREE, prop.body)(point),
  visual: box,
  zone: (prop, point) => gripZoneDistance(prop.body, prop.grip_zones, point)
};
const at = (body, x, y, z) => new THREE.Vector3(body.position.x + x, y, body.position.z + z);

test('grab selection: the hand at the lower prop rim takes it, the hand on the rider takes the rider', () => {
  const cases = [
    // [lower, upper, point at the lower prop's rim/grip, point on the rider]
    ['park-board', 'picnic_sandwich', b => at(b, .185, .025, 0), (b, u) => at(u, 0, .2, 0)],
    ['park-cheese-plate', 'park-cheese-bread', b => at(b, .105, .035, 0), (b, u) => at(u, 0, .082, 0)],
    ['park-book-manual', 'park-book-poems', b => at(b, .13, .05, .1), (b, u) => at(u, 0, .128, 0)]
  ];
  for (const [lowerId, upperId, rim, top] of cases) {
    const { props } = park([lowerId, upperId]);
    const lower = props[lowerId], upper = props[upperId];
    assert.ok(restsOn(upper.body, lower.body), `${upperId} rests on ${lowerId}`);
    assert.ok(!restsOn(lower.body, upper.body));
    // The old order put the smaller (upper) prop first; both orders resolve.
    for (const order of [[upper, lower], [lower, upper]]) {
      assert.equal(rankGrabCandidates(order, rim(lower.body), measure)[0], lower, `${lowerId} rim`);
      assert.equal(rankGrabCandidates(order, top(lower.body, upper.body), measure)[0], upper, `${upperId} top`);
      assert.equal(rankGrabCandidates(order, rim(lower.body), measure).length, 2, 'every candidate kept');
    }
    // A tracked palm hovers a few cm off the surface it grips.
    const palm = rim(lower.body).add(new THREE.Vector3(0, .03, 0));
    assert.equal(preferStackIntent(palm, upper, lower, measure), lower, `${lowerId} palm over rim`);
    const above = top(lower.body, upper.body).add(new THREE.Vector3(0, .03, 0));
    assert.equal(preferStackIntent(above, upper, lower, measure), upper, `${upperId} palm above`);
  }
});

test('grab selection: basket rim versus the bread inside it; unstacked pairs keep their order', () => {
  const { world, props } = park(['picnic_basket', 'park-cup-0'], [basketBread]);
  for (let i = 0; i < 120; i++) world.step(1 / 72);
  const basket = props.picnic_basket, bread = props['basket-bread'], cup = props['park-cup-0'];
  const top = basket.body.position.y + basket.size[1] / 2;
  assert.ok(restsOn(bread.body, basket.body));
  assert.equal(rankGrabCandidates([bread, basket], at(basket.body, .31, top - .01, 0), measure)[0], basket);
  assert.equal(rankGrabCandidates([basket, bread], at(bread.body, 0, bread.body.position.y + .032, 0), measure)[0], bread);
  assert.deepEqual(rankGrabCandidates([cup, basket], at(cup.body, 0, .1, 0), measure), [cup, basket]);
});
