import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {
  PHYSICS_STEP, addDynamicBox, addStaticBox, createPhysicsWorld
} from '../src/physics-world.mjs';
import {
  applyScenePropProfile, applyStaticSceneProfiles, createSceneProfileRuntime
} from '../src/date/scene-profile-runtime.js';
import { impactSampleBanks } from '../src/interaction/sample-library.mjs';
import { cannonMaterialPair, interactableProfile } from '../src/interaction/profiles.mjs';

const GROUND_Y = -.05;
const GROUND_THICKNESS = .1;
const GROUND_TOP = GROUND_Y + GROUND_THICKNESS / 2;

/**
 * Builds the park's invisible lawn exactly like `venue.js` does: a static box
 * centred below zero and tagged with the grass surface, then the shared
 * static-profile pass. The real runtime helper must keep the grass tag.
 */
function parkGround() {
  const world = createPhysicsWorld();
  const runtime = createSceneProfileRuntime(CANNON, world);
  const ground = addStaticBox(world, [60, GROUND_THICKNESS, 60], [0, GROUND_Y, -2]);
  ground.userData = { soundMaterial: 'grass' };
  applyStaticSceneProfiles(world, runtime);
  return { world, runtime, ground };
}

function dropProp(world, runtime, profileId, {
  size = [.1, .1, .1], startHeight = .5, x = 0
} = {}) {
  const restY = GROUND_TOP + size[1] / 2;
  const body = addDynamicBox(world, {
    size, mass: 1, position: [x, restY + startHeight, 0]
  });
  // The gameplay path keeps the authored sleep policy; disable sleep here so
  // a 2 mm bounce is measured instead of the body settling immediately.
  const profile = interactableProfile(profileId);
  const prop = { id: profileId, body, size, material: profile.modules.PhysicsBody.material };
  applyScenePropProfile(prop, profile, runtime, { CANNON_NS: CANNON });
  body.allowSleep = false;
  body.angularVelocity.setZero();
  return { body, restY, startY: restY + startHeight, startHeight };
}

function restitutionAfterDrop(world, prop) {
  const { body, restY, startY, startHeight } = prop;
  let touched = false;
  let apex = restY;
  for (let step = 0; step < 720; step++) {
    world.step(PHYSICS_STEP);
    if (!touched) {
      if (body.position.y <= restY + .003) {
        touched = true;
        apex = body.position.y;
      }
      continue;
    }
    apex = Math.max(apex, body.position.y);
    // Once the bounce has turned over and the body is settled, stop.
    if (step > 30 && Math.abs(body.velocity.y) < 1e-4) break;
  }
  const rebound = Math.max(0, apex - restY);
  return Math.sqrt(rebound / Math.max(1e-9, startY - restY));
}

test('park lawn resolves to the grass profile and kills prop bounce', () => {
  const { world, runtime, ground } = parkGround();
  assert.equal(ground.userData.profileId, 'park-ground-grass');
  assert.equal(ground.userData.soundMaterial, 'grass');
  assert.equal(ground.material.name, 'grass');

  // The max-combine bug would let plastic (.35) and wood (.18) bounce; the
  // absorbing grass contact rule must cap every pair at grass restitution.
  assert.ok(cannonMaterialPair('plastic', 'grass').restitution <= .05);
  assert.ok(cannonMaterialPair('wood', 'grass').restitution <= .05);

  const drops = [['wde_57', 'plastic', -0.6], ['basket-block-1', 'wood', 0.6]];
  for (const [profileId, material, x] of drops) {
    const prop = dropProp(world, runtime, profileId, { x });
    assert.equal(prop.body.material.name, material);
    const restitution = restitutionAfterDrop(world, prop);
    assert.ok(restitution <= .05,
      `${material} prop on grass rebounds with e=${restitution.toFixed(3)}`);
  }
});

test('non-park static bodies keep their previous venue profiles', () => {
  const world = createPhysicsWorld();
  const runtime = createSceneProfileRuntime(CANNON, world);
  const floor = addStaticBox(world, [4, .1, 4], [0, GROUND_Y, 0]);
  floor.userData = { soundMaterial: 'tile' };
  const wall = addStaticBox(world, [.1, 2, 4], [0, 1, -2]);
  wall.userData = { soundMaterial: 'wood' };
  const chair = addStaticBox(world, [.5, .5, .5], [1, .25, 0]);
  chair.userData = { sceneProfileId: 'venue-chair', soundMaterial: 'wood' };
  applyStaticSceneProfiles(world, runtime);

  assert.equal(floor.userData.profileId, 'venue-structure');
  assert.equal(floor.userData.soundMaterial, 'tile');
  assert.equal(floor.material.name, 'tile');
  assert.equal(wall.userData.profileId, 'venue-furniture-wood');
  assert.equal(wall.userData.soundMaterial, 'wood');
  assert.equal(chair.userData.profileId, 'venue-chair');
});

test('grass surface uses the measured cloth bank as the soft fallback', () => {
  const [bank] = impactSampleBanks({
    play: true, material: 'grass', layers: { soft: 1, medium: 0, hard: 0 }
  });
  assert.equal(bank?.bank, 'impact.cloth.soft');
});
