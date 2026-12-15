import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOORS } from '../src/corridor-layout.js';
import { candies } from '../src/candies.mjs';
import { hasInteractable } from '../src/interaction/profiles.mjs';
import {
  SCENE_OBJECT_IDS, profileIdForSceneObject, sceneCoverageProblems, sceneProfile
} from '../src/interaction/scene-coverage.mjs';

const root = new URL('../', import.meta.url);
const readJson = path => JSON.parse(readFileSync(new URL(path, root)));

const venue = readJson('content/shared/venue-layout.json');
const cantina = readJson('content/shared/cantina-layout.json');
const park = readJson('content/shared/park-layout.json');

test('every venue, cantina, park and corridor object resolves a valid profile', () => {
  const problems = sceneCoverageProblems();
  assert.deepEqual(problems, []);

  for (const scene of Object.values(SCENE_OBJECT_IDS))
    for (const id of scene) {
      const profileId = profileIdForSceneObject(id);
      assert.ok(profileId, `${id} maps to a profile id`);
      assert.ok(hasInteractable(profileId), `${id} -> ${profileId} exists`);
      assert.ok(sceneProfile(id), `${id} resolves`);
    }
});

test('generated side tableware ids resolve through their family aliases', () => {
  assert.equal(profileIdForSceneObject('side-plate -2.9/1.2/1'), 'venue-side-plate');
  assert.equal(profileIdForSceneObject('side-mug -2.9/1.2'), 'venue-side-mug');
  assert.equal(profileIdForSceneObject('side-mug'), 'venue-side-mug');
  assert.ok(sceneProfile('side-plate -2.9/1.2/1').modules.PhysicsBody);
  assert.equal(profileIdForSceneObject('venue-candle--2.9/-2.25'), 'venue-candle');
  assert.ok(sceneProfile('venue-candle-2.35/-4.9').modules.DamageProfile);
});

test('venue layout mass and material are the catalog single source', () => {
  for (const prop of venue.props) {
    const profile = sceneProfile(prop.id);
    assert.ok(profile, `${prop.id} profile`);
    assert.equal(profile.modules.MaterialProfile.material, profile.modules.PhysicsBody.material);
    assert.ok(profile.modules.GrabProfile, `${prop.id} remains grabbable`);
  }
  for (const id of ['sushi-platter', 'sake-flask', 'shoyu-dish', 'sushi-nigiri', 'sushi-onigiri',
    'sushi-ramen', 'sake-cup', 'chopsticks', 'cake-slice', 'coffee-cup', 'bistro-towel',
    'bistro-sauce', 'wine-glass', 'water-glass', 'bar-bottle', 'beer-mug', 'petiscos-bowl',
    'hot-sauce', 'bistro-mustard', 'beer-bucket', 'flower-vase', 'picnic-produce']) {
    assert.ok(sceneProfile(id), `${id} venue food profile`);
  }
});

test('cantina and park mass/material/break speed mirror the authored layout', () => {
  for (const prop of [...cantina.props, ...park.props]) {
    const profile = sceneProfile(prop.id);
    assert.ok(profile, `${prop.id} profile`);
    assert.equal(profile.modules.PhysicsBody.material, prop.material, `${prop.id} material`);
    assert.ok(Math.abs(profile.modules.PhysicsBody.mass - prop.mass) < 1e-6,
      `${prop.id} mass ${profile.modules.PhysicsBody.mass} vs ${prop.mass}`);
    const damage = profile.modules.DamageProfile;
    if (prop.breakSpeed == null) assert.equal(damage, null, `${prop.id} must not inherit a break rule`);
    else {
      assert.ok(damage, `${prop.id} is breakable`);
      assert.ok(Math.abs(damage.breakSpeed - prop.breakSpeed) < 1e-6,
        `${prop.id} break speed ${damage.breakSpeed} vs ${prop.breakSpeed}`);
    }
  }
});

test('containers, liquids and cutlery compose the right optional modules', () => {
  for (const id of ['plate', 'sushi-platter', 'sushi-ramen', 'petiscos-bowl', 'beer-bucket',
    'cantina-spaghetti', 'cantina-bread-basket', 'park-bowl', 'park-crate', 'park-cheese-plate']) {
    const container = sceneProfile(id).modules.Container;
    assert.ok(container?.enabled, `${id} container`);
    assert.equal(container.supportSurface, true, `${id} support surface`);
  }
  for (const id of ['cup', 'wine-glass', 'water-glass', 'bar-bottle', 'coffee-cup', 'sake-cup',
    'sake-flask', 'cantina-lemonade-jug', 'cantina-lemonade-glass-1', 'cantina-wine-bottle',
    'picnic_kombucha', 'park-cup-0']) {
    const liquid = sceneProfile(id).modules.LiquidContainer;
    assert.ok(liquid?.enabled, `${id} liquid`);
    assert.ok(liquid.interior.length >= 2, `${id} interior rings`);
    assert.ok(liquid.fillL > 0 && liquid.fillL <= liquid.capacityL, `${id} fill within capacity`);
  }
  for (const id of ['cantina-fork-1', 'cantina-knife-2', 'cantina-spoon-1', 'chopsticks']) {
    assert.equal(sceneProfile(id).modules.GrabProfile.gripType, 'pinch', `${id} pinch grip`);
  }
  for (const id of ['cantina-napkin-1', 'bistro-towel']) {
    assert.equal(sceneProfile(id).modules.MaterialProfile.material, 'cloth', `${id} cloth`);
  }
  const picnicSurface = sceneProfile('park-picnic-surface').modules;
  assert.equal(picnicSurface.MaterialProfile.material, 'cloth');
  assert.equal(picnicSurface.PhysicsBody.mass, 0);
  assert.equal(picnicSurface.GrabProfile, null);
});

test('corridor machine, locked doors and candy props are covered', () => {
  for (const id of ['corridor-machine', 'corridor-structure', 'corridor-door',
    'corridor-door-handle', 'corridor-lamp']) {
    assert.ok(sceneProfile(id), `${id} profile`);
  }
  for (const door of DOORS) assert.ok(Number.isFinite(door.x));
  assert.equal(DOORS.length, 6);
  for (const id of Object.keys(candies)) assert.ok(sceneProfile('candy-' + id), `candy-${id}`);
  const door = sceneProfile('corridor-door');
  assert.equal(door.modules.MechanicalJoint?.type, 'hinge');
  const handle = sceneProfile('corridor-door-handle');
  assert.equal(handle.modules.MechanicalJoint?.type, 'knob');
});
