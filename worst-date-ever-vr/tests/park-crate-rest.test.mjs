// VISUAL-QA §10 / F7: a thrown crate must not rest below the grass.
// Builds the real park lawn + park-crate body/profile path from venue.js.
//
// Before the fix the crate's 5 mm base slab was reused as the hollow-box
// dimensions, producing negative-height walls; an upside-down/side drop came
// to rest with body.y = -0.049 m and visual bottom -0.104 m. After the fix the
// crate's outer collision shell matches its 0.28165 × 0.11 × 0.28406 m visual
// box, so the resting visual bottom sits at 0.000 m (within ±5 mm) in every
// tested orientation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import layout from '../content/shared/park-layout.json' with { type: 'json' };
import { PHYSICS_STEP, addStaticBox, createPhysicsWorld } from '../src/physics-world.mjs';
import { hollowBoxShapes } from '../src/interaction/containers.mjs';
import {
  applyScenePropProfile, applyStaticSceneProfiles, createSceneProfileRuntime
} from '../src/date/scene-profile-runtime.js';

const crate = layout.props.find(prop => prop.id === 'park-crate');

function buildCrateWorld() {
  const world = createPhysicsWorld();
  const runtime = createSceneProfileRuntime(CANNON, world);
  // Same invisible grass lawn as venue.js: box [60,.1,60] at [0,-.05,-2],
  // grass profile applied by the shared static pass. Top is y = 0.
  const ground = addStaticBox(world, [60, .1, 60], [0, -.05, -2]);
  ground.userData = { soundMaterial: 'grass' };
  applyStaticSceneProfiles(world, runtime);
  const body = new CANNON.Body({
    mass: crate.mass,
    position: new CANNON.Vec3(6, .6, 0),
    linearDamping: .35, angularDamping: .4
  });
  for (const shape of crate.shapes)
    body.addShape(
      new CANNON.Box(new CANNON.Vec3(...shape.size.map(value => value / 2))),
      new CANNON.Vec3(...shape.position));
  const prop = {
    id: crate.id, body, size: crate.size, material: crate.material, shapes: crate.shapes
  };
  const profile = runtime.resolve('park-crate');
  assert.equal(applyScenePropProfile(prop, profile, runtime, { CANNON_NS: CANNON }), true);
  world.addBody(body);
  body.allowSleep = false;
  return { world, body };
}

function settle(world, body, quaternion, velocity = [0, 0, 0]) {
  body.quaternion.set(...quaternion);
  body.velocity.set(...velocity);
  body.aabbNeedsUpdate = true;
  for (let step = 0; step < 1440; step++) {
    world.step(PHYSICS_STEP);
    if (step > 180 && body.velocity.length() < 1e-4 && body.angularVelocity.length() < 1e-4)
      break;
  }
}

function visualBottom(body) {
  const [hw, hh, hd] = crate.size.map(value => value / 2);
  let minimum = Infinity;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const point = body.quaternion.vmult(new CANNON.Vec3(sx * hw, sy * hh, sz * hd));
    minimum = Math.min(minimum, body.position.y + point.y);
  }
  return minimum;
}

test('park-crate uses a full-size hollow compound collider matching its visual box', () => {
  const { body } = buildCrateWorld();
  assert.equal(body.shapes.length, 5, 'floor + four walls');
  for (const [index, shape] of body.shapes.entries()) {
    assert.ok(shape.halfExtents.x > 0 && shape.halfExtents.y > 0 &&
      shape.halfExtents.z > 0, `shape ${index} has positive extents`);
  }
  body.aabbNeedsUpdate = true;
  body.updateAABB();
  const height = body.aabb.upperBound.y - body.aabb.lowerBound.y;
  assert.ok(Math.abs(height - crate.size[1]) < 1e-4,
    `collider height ${height} matches visual ${crate.size[1]}`);
});

test('before/after: the legacy base-slab shell sank, the fixed collider sits flush', () => {
  // Reproduce the pre-fix compound: the 5 mm base slab was passed to
  // hollowBoxShapes (walls height .005 - .006 = -0.001 m), offset by the
  // authored slab centre [0, -.0525, 0].
  const world = createPhysicsWorld();
  const ground = addStaticBox(world, [60, .1, 60], [0, -.05, -2]);
  ground.userData = { soundMaterial: 'grass' };
  const legacy = new CANNON.Body({
    mass: crate.mass, position: new CANNON.Vec3(6, .6, 0),
    linearDamping: .35, angularDamping: .4
  });
  const slab = crate.shapes[0];
  const thickness = Math.max(.006, Math.min(...slab.size) * .075);
  const center = new CANNON.Vec3(...slab.position);
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const shape of hollowBoxShapes(slab.size, thickness, [0, -slab.size[1] / 2, 0])) {
      const offset = new CANNON.Vec3(...shape.position);
      offset.vadd(center, offset);
      legacy.addShape(new CANNON.Box(new CANNON.Vec3(...shape.size.map(value => value / 2))), offset);
    }
    world.addBody(legacy);
    legacy.allowSleep = false;
    legacy.quaternion.set(1, 0, 0, 0);
    for (let step = 0; step < 1440; step++) {
      world.step(PHYSICS_STEP);
      if (step > 180 && legacy.velocity.length() < 1e-4 && legacy.angularVelocity.length() < 1e-4)
        break;
    }
  } finally { console.warn = warn; }
  const legacyBottom = visualBottom(legacy);
  const { world: fixedWorld, body: fixed } = buildCrateWorld();
  settle(fixedWorld, fixed, [1, 0, 0, 0]);
  const fixedBottom = visualBottom(fixed);
  // Pre-fix reading: body centre -0.049 m, visual bottom -0.104 m. After:
  // body centre +0.055 m, visual bottom 0.000 m.
  assert.ok(Math.abs(legacy.position.y - (-.049)) < .002,
    `legacy body centre ${legacy.position.y}`);
  assert.ok(legacyBottom < -.05, `legacy visual bottom ${legacyBottom}`);
  assert.ok(Math.abs(fixedBottom) <= .005, `fixed visual bottom ${fixedBottom}`);
  assert.ok(fixedBottom - legacyBottom > .05, 'at least 50 mm of clipping removed');
});

test('a resting crate visual bottom sits within ±5 mm of the grass top in every orientation', () => {
  const cases = [
    ['upright', [0, 0, 0, 1], [0, 0, 0]],
    ['upside-down', [1, 0, 0, 0], [0, 0, 0]],
    ['on its side', [Math.SQRT1_2, 0, 0, Math.SQRT1_2], [0, 0, 0]],
    ['tilted', [.3, .2, .1, .9], [0, 0, 0]],
    ['thrown', [0, 0, 0, 1], [0, 1, -2]]
  ];
  const results = [];
  for (const [label, quaternion, velocity] of cases) {
    const { world, body } = buildCrateWorld();
    settle(world, body, quaternion.map(value => value / Math.hypot(...quaternion)), velocity);
    const bottom = visualBottom(body);
    results.push({ label, bottom, restY: body.position.y });
    assert.ok(Math.abs(bottom) <= .005,
      `${label}: visual bottom ${bottom.toFixed(4)} m vs grass top 0`);
  }
  // Regression numbers for the evidence README.
  assert.ok(results.every(entry => Number.isFinite(entry.restY)));
});
