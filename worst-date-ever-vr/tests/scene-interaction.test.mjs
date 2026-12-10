import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { addDynamicBox, addStaticBox, createPhysicsWorld } from '../src/physics-world.mjs';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { createVenueImpacts } from '../src/date/venue-impacts.js';
import {
  applyScenePropProfile, createSceneProfileRuntime
} from '../src/date/scene-profile-runtime.js';
import { createLiquidVolume, createSlosh } from '../src/interaction/liquid.mjs';
import { sceneProfile } from '../src/interaction/scene-coverage.mjs';

function attach(prop, id, world) {
  const profile = sceneProfile(id);
  const runtime = createSceneProfileRuntime(CANNON, world);
  applyScenePropProfile(prop, profile, runtime, { CANNON_NS: CANNON });
  return { profile, runtime };
}

test('a venue plate keeps a carried food body on its support surface', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [4, .10, 4], [0, -.95, 0]).userData = { soundMaterial: 'tile' };

  const plate = addDynamicBox(world, { size: [.24, .04, .24], position: [0, 1, 0], mass: .23 });
  plate.userData.soundMaterial = 'ceramic';
  const plateMesh = new THREE.Group();
  const plateProp = { id: 'plate', mesh: plateMesh, body: plate, size: [.24, .04, .24], material: 'ceramic' };
  const { profile } = attach(plateProp, 'plate', world);
  assert.ok(plate.shapes.length > 4, 'plate uses the compound support collider');
  assert.equal(plateProp.profileId, 'plate');
  assert.equal(plateProp.breakSpeed, profile.modules.DamageProfile.breakSpeed);

  // A held plate is driven kinematically, exactly like the venue grab path.
  plate.type = CANNON.Body.KINEMATIC;
  plate.mass = 0;
  plate.allowSleep = false;
  plate.updateMassProperties();

  const food = addDynamicBox(world, { size: [.045, .02, .045], position: [0, 1.09, 0], mass: .008 });
  food.userData.soundMaterial = 'cloth';
  const foodProp = { id: 'park-strawberry-00', mesh: new THREE.Group(), body: food,
    size: [.045, .02, .045], material: 'cloth' };
  attach(foodProp, 'park-strawberry-00', world);

  // Carry it sideways for a second, then let it settle on the plate.
  plate.velocity.set(.32, 0, 0);
  for (let i = 0; i < 72; i++) world.step(1 / 72);
  plate.velocity.setZero();
  for (let i = 0; i < 72; i++) world.step(1 / 72);

  assert.ok(Number.isFinite(food.position.x) && Number.isFinite(food.position.y));
  assert.ok(food.position.x > .03, `food travels with the plate (x=${food.position.x})`);
  assert.ok(food.position.y > plate.position.y + .004,
    `food stays above the plate (food y=${food.position.y}, plate y=${plate.position.y})`);
});

test('a glass over the profile threshold shatters into pieces and publishes events', () => {
  const world = createPhysicsWorld();
  const floor = addStaticBox(world, [4, .10, 4], [0, -.05, 0]);
  floor.userData = { soundMaterial: 'tile' };
  const parent = new THREE.Group();
  const events = createInteractionEvents();
  const seen = [];
  events.on('damage', payload => seen.push({ type: 'damage', ...payload }));
  events.on('break', payload => seen.push({ type: 'break', ...payload }));
  const legacySounds = [];
  const impacts = createVenueImpacts(THREE, { world, parent, defaultSurface: 'tile',
    sound: cue => legacySounds.push(cue), broken() {}, events });

  const size = [.089, .204, .092];
  const body = addDynamicBox(world, { size, position: [0, 1.35, 0], mass: .16 });
  const mesh = new THREE.Group();
  parent.add(mesh);
  const piece = new THREE.Mesh(new THREE.BoxGeometry(.03, .05, .03));
  const prop = { id: 'wine-glass', audioId: 'wine-glass', mesh, body, size, material: 'glass',
    shards: () => [-.04, 0, .04].map(x => {
      const copy = piece.clone();
      copy.position.x = x;
      return copy;
    }) };
  attach(prop, 'wine-glass', world);
  impacts.watch(prop);

  for (let i = 0; i < 100; i++) {
    world.step(1 / 72);
    impacts.update(1 / 72);
  }

  assert.equal(prop.broken, true);
  assert.ok(!world.bodies.includes(body), 'the intact body leaves the world');
  assert.ok(parent.children.length >= 4, 'intact mesh hidden plus three fracture pieces');
  assert.ok(seen.some(event => event.type === 'break' && event.objectId === 'wine-glass' &&
    event.material === 'glass'), 'shared break event');
  assert.ok(seen.some(event => event.type === 'damage' && event.stage === 2), 'damage event');
  assert.deepEqual(legacySounds, [], 'the shared bus replaces legacy prop playback');
  impacts.dispose();
});

test('every scene vessel has a stable liquid volume and slosh', () => {
  for (const id of ['cup', 'wine-glass', 'water-glass', 'bar-bottle', 'coffee-cup', 'sake-cup',
    'sake-flask', 'cantina-lemonade-jug', 'cantina-lemonade-glass-1', 'cantina-wine-bottle',
    'picnic_kombucha', 'park-cup-0']) {
    const liquid = sceneProfile(id).modules.LiquidContainer;
    const volume = createLiquidVolume(liquid);
    const section = volume.section([0, 1, 0]);
    const offset = section.offsetFor(liquid.fillL * .5);
    assert.ok(Number.isFinite(offset), `${id} offset finite`);
    const low = Math.min(...liquid.interior.map(([y]) => y));
    const high = Math.max(...liquid.interior.map(([y]) => y));
    assert.ok(offset >= low - 1e-6 && offset <= high + 1e-6, `${id} offset inside interior`);
    assert.ok(Math.abs(section.volumeAt(offset) - liquid.fillL * .5) < 1e-3,
      `${id} volume round-trip`);

    const slosh = createSlosh();
    const agitation = slosh.step([3, -1, 2], 1 / 60);
    assert.ok(Number.isFinite(agitation) && agitation >= 0 && agitation <= 1, `${id} slosh`);
  }
});

test('a hollow bucket retains a centered or bottom-origin authored box', async () => {
  const { applyContainerShapes } = await import('../src/date/scene-profile-runtime.js');
  const size = [.146, .157, .142];
  for (const y of [0, size[1] / 2]) {
    const body = new CANNON.Body({ mass: .31 });
    body.addShape(new CANNON.Box(new CANNON.Vec3(...size.map(value => value / 2))),
      new CANNON.Vec3(.02, y, -.01));
    body.updateAABB();
    const before = body.aabb.clone();
    assert.equal(applyContainerShapes(CANNON, body, size, { enabled: true, kind: 'bucket' }), true);
    body.updateAABB();
    assert.ok(body.aabb.lowerBound.distanceTo(before.lowerBound) < 1e-8, body.aabb.lowerBound.toString());
    assert.ok(body.aabb.upperBound.distanceTo(before.upperBound) < 1e-8, body.aabb.upperBound.toString());
  }
});

test('loose sushi dishes spawn flush with the tabletop and clear of the authored tableware', async () => {
  const { tabletopPlacement } = await import('../src/date/scene-profile-runtime.js');
  const { default: layout } = await import('../content/shared/sushi-layout.json', { with: { type: 'json' } });
  const table = layout.colliders.find(collider => collider.profile === 'venue-table' && collider.position[0] === 0);
  const props = [...layout.props];
  const size = [.19, .12, .19];
  const position = tabletopPlacement([-.34, 0, -.49], size, table, props);
  assert.ok(position);
  assert.ok(Math.abs(position[1] - size[1] / 2 - layout.tableHeight) < 1e-9);
  assert.ok(Math.abs(position[0] - table.position[0]) + size[0] / 2 <= table.size[0] / 2 + 1e-9);
  assert.ok(Math.abs(position[2] - table.position[2]) + size[2] / 2 <= table.size[2] / 2 + 1e-9);
  for (const prop of props) {
    const [x, y, z] = prop.position;
    const [w, h, d] = prop.size;
    const overlaps = Math.abs(position[0] - x) < (size[0] + w) / 2 &&
      Math.abs(position[1] - y) < (size[1] + h) / 2 &&
      Math.abs(position[2] - z) < (size[2] + d) / 2;
    assert.ok(!overlaps, prop.id);
  }
  props.push({ position, size });
  assert.ok(tabletopPlacement([-.32, 0, -.30], [.08, .069, .038], table, props), 'room for the onigiri');
});

test('Cantina counter and cruet tray support heights follow the exported geometry', async () => {
  const { fitCantinaSupports } = await import('../src/date/scene-profile-runtime.js');
  const { loadGlb } = await import('../tools/liquid-audit/_glb.mjs');
  const { default: layout } = await import('../content/shared/cantina-layout.json', { with: { type: 'json' } });
  const { scene: room } = await loadGlb(new URL('../public/assets/cantina/cantina-room.glb', import.meta.url).pathname);
  room.position.z = layout.transform.z;
  room.updateMatrixWorld(true);
  const supports = fitCantinaSupports(THREE, { room, layout });
  const world = createPhysicsWorld();
  const cases = [
    ['bar', ['cantina-bar-glass', 'cantina-tiramisu']],
    ['cruet-tray', ['cantina-olive-oil', 'cantina-vinegar']]
  ];
  for (const [type, ids] of cases) {
    const { size, position } = supports.find(collider => collider.type === type);
    const platform = addStaticBox(world, size, position);
    for (const id of ids) {
      const prop = layout.props.find(entry => entry.id === id);
      const [x, y, z] = prop.position;
      const ray = new THREE.Raycaster(new THREE.Vector3(x, y + .03, z), new THREE.Vector3(0, -1, 0), 0, .06);
      const meshTop = ray.intersectObject(room, true)[0].point.y;
      const top = platform.position.y + size[1] / 2;
      assert.ok(Math.abs(top - meshTop) < .0003, id);
    }
  }
});
