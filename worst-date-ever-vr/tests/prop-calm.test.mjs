// Props at rest are still and silent: they settle and sleep within a few
// seconds of being bumped, produce no impact events while resting, and a real
// strike still gets through. Built from the real venue layouts and the same
// profile path venue.js uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CANNON from 'cannon-es';
import { createPhysicsWorld, addStaticBox } from '../src/physics-world.mjs';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { profileIdForSceneObject } from '../src/interaction/scene-coverage.mjs';
import {
  applyScenePropProfile, applyStaticSceneProfiles, createSceneEvents, createSceneProfileRuntime
} from '../src/date/scene-profile-runtime.js';
import {
  IMPACT_FLOOR_SPEED, calmTableProps, createImpactGate, installGhostPairs, installRestClamp, relieveSpawnOverlaps
} from '../src/date/prop-calm.mjs';

const layoutOf = name => JSON.parse(readFileSync(new URL(`../content/shared/${name}-layout.json`, import.meta.url), 'utf8'));

// The venue.js construction path for table props: physicsBox -> sleep ->
// applyScenePropProfile (damping, material, container compound).
function buildTable(layoutName, { calm = true } = {}) {
  const layout = layoutOf(layoutName);
  const world = createPhysicsWorld();
  const events = createInteractionEvents();
  const runtime = createSceneProfileRuntime(CANNON, world);
  createSceneEvents(world, events, calm ? { accept: createImpactGate() } : undefined);
  const box = (size, position, mass = 0) => {
    const body = new CANNON.Body({ mass, position: new CANNON.Vec3(...position),
      shape: new CANNON.Box(new CANNON.Vec3(...size.map(v => v / 2))), linearDamping: .35, angularDamping: .4 });
    if (mass > 0) { body.allowSleep = true; body.sleepSpeedLimit = .15; body.sleepTimeLimit = .55; }
    body.userData = { soundMaterial: 'wood' };
    world.addBody(body);
    return body;
  };
  for (const collider of layout.colliders) box(collider.size, collider.position).userData.sceneProfileId = collider.profile;
  const props = layout.props.map(def => {
    const body = box(def.size, def.position, def.mass);
    body.sleep();
    const prop = { ...def, body };
    const profileId = def.profileId ?? profileIdForSceneObject(def.id);
    const profile = profileId ? runtime.resolve(profileId) : null;
    if (profile) applyScenePropProfile(prop, profile, runtime, { CANNON_NS: CANNON });
    return prop;
  });
  applyStaticSceneProfiles(world, runtime);
  const impacts = [];
  events.on('impact', event => impacts.push({ t: world.time, a: event.bodyA, b: event.bodyB, speed: event.normalSpeed }));
  const names = new Map(props.map(prop => [prop.body, prop.id]));
  let calmed = null;
  if (calm) {
    const bottle = props.find(prop => prop.id === 'bar-bottle'), bucket = props.find(prop => prop.id === 'beer-bucket');
    calmed = calmTableProps(world, props.filter(prop => prop.body.mass > 0).map(prop => ({
      body: prop.body,
      food: Boolean(prop.edible) || prop.profile?.category === 'food',
      plate: ['plate', 'support'].includes(prop.container?.kind)
    })), { ghostPairs: layoutName === 'boteco' && bottle && bucket ? [[bucket.body, bottle.body]] : [] });
  }
  const step = seconds => { for (let i = 0; i < Math.round(seconds * 60); i++) world.step(1 / 72, 1 / 60, 3); };
  const awake = () => props.filter(prop => prop.body.sleepState !== CANNON.Body.SLEEPING).map(prop => prop.id);
  const bump = () => props.forEach(prop => prop.body.wakeUp());
  return { world, props, impacts, step, awake, bump, calmed, names };
}

for (const venue of ['boteco', 'sushi']) {
  test(`${venue}: props spawned asleep stay still and silent`, () => {
    const table = buildTable(venue);
    table.step(10);
    assert.deepEqual(table.awake(), []);
    assert.equal(table.impacts.length, 0);
  });

  test(`${venue}: props bumped awake settle, sleep within 4 s and stop making impacts`, () => {
    const table = buildTable(venue);
    table.bump();
    table.step(4);
    assert.deepEqual(table.awake(), [], 'every prop is asleep again');
    const settled = table.impacts.length;
    table.step(10);
    assert.equal(table.impacts.length, settled, 'no impact events while resting');
    assert.ok(settled <= 3, `at most a couple of real set-downs, got ${settled}`);
  });
}

test('without the calm pass the croquettes on the bar plate tick for ever (the reported bug)', () => {
  const table = buildTable('boteco', { calm: false });
  table.bump();
  table.step(12);
  assert.ok(table.awake().some(id => id.startsWith('boteco-coxinha')), 'the baseline never sleeps');
});

test('spawn overlaps are trimmed from the colliders: croquettes no longer interpenetrate', () => {
  const table = buildTable('boteco');
  assert.ok(table.calmed.trims.length > 0);
  const coxinhas = table.props.filter(prop => prop.id.startsWith('boteco-coxinha'));
  for (let i = 0; i < coxinhas.length; i++) for (let j = i + 1; j < coxinhas.length; j++) {
    const a = coxinhas[i].body, b = coxinhas[j].body;
    a.updateAABB(); b.updateAABB();
    const overlap = Math.min(a.aabb.upperBound.x - b.aabb.lowerBound.x, b.aabb.upperBound.x - a.aabb.lowerBound.x,
      a.aabb.upperBound.z - b.aabb.lowerBound.z, b.aabb.upperBound.z - a.aabb.lowerBound.z);
    assert.ok(overlap < 0.0006, `${coxinhas[i].id} / ${coxinhas[j].id} overlap ${overlap}`);
  }
  // The prop's visual size is untouched: only the collider shrank.
  for (const prop of coxinhas) assert.deepEqual(prop.size, layoutOf('boteco').props.find(def => def.id === prop.id).size);
});

test('food ignores the plate rim, everything else still collides with it', () => {
  const table = buildTable('boteco');
  const plate = table.props.find(prop => prop.id === 'plate').body;
  const food = table.props.find(prop => prop.id === 'boteco-coxinha-1').body;
  const cup = table.props.find(prop => prop.id === 'cup').body;
  const rim = plate.shapes[1];
  assert.equal(rim.collisionFilterMask & food.shapes[0].collisionFilterGroup, 0);
  assert.notEqual(rim.collisionFilterMask & cup.shapes[0].collisionFilterGroup, 0);
});

test('a real strike still gets through the impact gate; a resting jitter or a flick does not', () => {
  const accept = createImpactGate();
  const a = { id: 1 }, b = { id: 2 };
  assert.equal(accept({ bodyA: a, bodyB: b, normalSpeed: .35, impulse: .1 }, 0), false, 'below the floor speed');
  assert.equal(accept({ bodyA: a, bodyB: b, normalSpeed: 1, impulse: .001 }, 0), false, 'no momentum');
  assert.equal(accept({ bodyA: a, bodyB: b, normalSpeed: 1.4, impulse: .2 }, 1), true);
  assert.equal(accept({ bodyA: b, bodyB: a, normalSpeed: 1.2, impulse: .2 }, 1.05), false, 'debounced');
  assert.equal(accept({ bodyA: a, bodyB: b, normalSpeed: 3, impulse: .4 }, 1.1), true, 'a harder hit inside the cooldown');
  assert.equal(accept({ bodyA: a, bodyB: b, normalSpeed: 1.2, impulse: .2 }, 1.5), true, 'after the cooldown');
  assert.ok(IMPACT_FLOOR_SPEED >= .5);
});

test('a dropped glass still hits the table as a real impact, then rests', () => {
  const table = buildTable('boteco');
  const glass = table.props.find(prop => prop.id === 'water-glass').body;
  glass.position.y += .35;
  glass.wakeUp();
  table.step(.6);
  assert.ok(table.impacts.some(event => table.names.get(event.a) === 'water-glass' || table.names.get(event.b) === 'water-glass'),
    'the fall reports an impact');
  table.step(4);
  assert.equal(glass.sleepState, CANNON.Body.SLEEPING);
});

test('a held prop and anything resting on it is never put to sleep', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [2, .1, 2], [0, -.05, 0]);
  const mk = (y, mass) => {
    const body = new CANNON.Body({ mass, position: new CANNON.Vec3(0, y, 0), shape: new CANNON.Box(new CANNON.Vec3(.1, .02, .1)) });
    body.allowSleep = true; world.addBody(body); return body;
  };
  const tray = mk(.5, .3), cup = mk(.54, .1);
  cup.allowSleep = false;                      // isolate the clamp from cannon's own sleep test
  let held = true;
  installRestClamp(world, [tray, cup], { isFree: body => !(held && body === tray) });
  tray.type = CANNON.Body.KINEMATIC; tray.allowSleep = false; tray.mass = 0; tray.updateMassProperties();
  tray.position.set(0, .5, 0);
  for (let i = 0; i < 360; i++) { tray.position.set(0, .5, 0); tray.velocity.setZero(); world.step(1 / 72); }
  assert.notEqual(cup.sleepState, CANNON.Body.SLEEPING, 'the rider on a held tray keeps simulating');
  assert.notEqual(tray.sleepState, CANNON.Body.SLEEPING);
  held = false;
});

test('the bottle ghosts through its bucket while inside it and collides again once out', () => {
  const world = createPhysicsWorld();
  const bucket = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, position: new CANNON.Vec3(0, .1, 0),
    shape: new CANNON.Box(new CANNON.Vec3(.12, .1, .12)) });
  const bottle = new CANNON.Body({ mass: .3, position: new CANNON.Vec3(0, .1, 0), shape: new CANNON.Box(new CANNON.Vec3(.04, .15, .04)) });
  world.addBody(bucket); world.addBody(bottle);
  const ghosts = installGhostPairs(world, [[bucket, bottle]]);
  world.step(1 / 72);
  assert.equal(ghosts.ghosted(), true);
  assert.equal(world.contacts.length, 0, 'no contact between a bottle in the bucket and the bucket');
  bottle.position.set(.4, .5, 0);
  world.step(1 / 72);
  assert.equal(ghosts.ghosted(), false);
  bottle.position.set(.4, .1, 0); bucket.position.set(.4, .1, 0); bucket.aabbNeedsUpdate = true;
  assert.equal(world.broadphase.needBroadphaseCollision(bucket, bottle), true, 'outside the bucket they collide as usual');
});

test('relieveSpawnOverlaps trims single-box colliders sideways, lifts a sunk prop, never trims compounds', () => {
  const world = createPhysicsWorld();
  const dyn = (x, y, w, h) => { const body = new CANNON.Body({ mass: .1, position: new CANNON.Vec3(x, y, 0),
    shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, .05)) }); body.allowSleep = true; world.addBody(body); return body; };
  const a = dyn(0, 1, .1, .1), b = dyn(.092, 1, .1, .1);          // 8 mm side overlap
  const table = addStaticBox(world, [2, .1, 2], [0, 0, 0]);
  const sunk = dyn(1, .1 - .004, .1, .1);                          // 4 mm into the table top (y = .05)
  const heightBefore = sunk.shapes[0].halfExtents.y;
  relieveSpawnOverlaps(world, [a, b, sunk, table]);
  a.updateAABB(); b.updateAABB();
  assert.ok(a.aabb.upperBound.x <= b.aabb.lowerBound.x + 1e-6, 'neighbours separated');
  assert.ok(sunk.position.y >= .1 - 1e-4, 'the sunk prop was lifted onto the table');
  assert.equal(sunk.shapes[0].halfExtents.y, heightBefore, 'its collider kept its height');
});
