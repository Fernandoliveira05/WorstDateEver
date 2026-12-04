import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addDynamicBox, addStaticBox, createPhysicsWorld } from '../src/physics-world.mjs';
import { createVenueImpacts } from '../src/date/venue-impacts.js';
import { snapshotCrockery, fitCrockery } from '../src/date/crockery.js';

test('crockery fragments use the bedroom geometry and its relative transforms', () => {
  const bedroom = new THREE.Group();
  const plate = new THREE.Group(), cup = new THREE.Group();
  bedroom.add(plate, cup);
  const mat = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry(.2, .04, .18);
  const ceramic = id => {
    const intact = new THREE.Mesh(geometry, mat);
    intact.name = 'Cerâmica inteira';
    const shard = new THREE.Group();
    shard.name = id;
    shard.position.set(.16, 0, .1);
    shard.add(new THREE.Mesh(geometry, mat), new THREE.Mesh(geometry, mat));
    return [intact, shard];
  };
  plate.add(...ceramic('plate-shard'));
  cup.add(...ceramic('cup-shard'));
  plate.position.set(-3, 1, .7);
  plate.rotateY(.9);
  const nodes = new Map([
    ['wde_78', cup], ['wde_106', plate], ['plate-shard', plate.children[1]], ['cup-shard', cup.children[1]]
  ]);
  const definitions = ['wde_78', 'wde_106'].map((id, i) => ({
    id, breakSpeed: 3.1, fractures: [[{ id: i ? 'plate-shard' : 'cup-shard' }]]
  }));
  const catalog = snapshotCrockery(THREE, definitions, id => nodes.get(id));
  bedroom.attach(plate.children[1]);
  const fitted = fitCrockery(THREE, catalog.plate, [.2, .04, .18], () => {});
  const fragment = fitted.shards(0)[0].children[0];
  assert.equal(fitted.shards(0)[0].children.length, 2);
  assert.equal(fragment.geometry, geometry);
  assert.equal(fragment.material, mat);
  assert.ok(fragment.position.distanceTo(new THREE.Vector3(.16, 0, .1)) < 1e-6);
});

test('a thrown plate fractures on tile and a steel bucket keeps its body and sound profile', () => {
  const world = createPhysicsWorld();
  const floor = addStaticBox(world, [5, .10, 5], [0, -.05, 0]);
  floor.userData = { soundMaterial: 'tile' };
  const parent = new THREE.Group();
  const events = [];
  const piece = new THREE.Mesh(new THREE.BoxGeometry(.07, .025, .09));
  const impacts = createVenueImpacts(THREE, { world, parent, defaultSurface: 'wood', broken() {},
    sound: (type, point, data) => events.push({ type, y: point.y, ...data }) });
  const dropped = (x, material, breakSpeed) => {
    const position = [x, 1.24, 0], size = [.24,.04,.24];
    const body = addDynamicBox(world, { size, position, mass: .24 });
    const mesh = new THREE.Group();
    parent.add(mesh);
    const prop = { id: material, mesh, body, size, material, breakSpeed,
      shards: () => [-.05, .05].map(x => {
        const copy = piece.clone();
        copy.position.x = x;
        return copy;
      }) };
    impacts.watch(prop);
    return prop;
  };
  const plate = dropped(-.65, 'ceramic', 3.1);
  const bucket = dropped(.65, 'metal');
  for (let i = 0; i < 72; i++) {
    world.step(1 / 72);
    impacts.update(1 / 72);
  }
  assert.equal(plate.broken, true);
  assert.equal(plate.mesh.visible, false);
  assert.ok(!world.bodies.includes(plate.body));
  assert.equal(bucket.mesh.visible, true);
  assert.ok(world.bodies.includes(bucket.body));
  assert.equal(parent.children.length, 4);
  assert.equal(parent.children[2].children[0].geometry, piece.geometry);
  assert.ok(events.some(e => e.type === 'prop_break' && e.material === 'ceramic' && e.surface === 'tile'));
  assert.ok(events.some(e => e.type === 'prop_impact' && e.material === 'metal' && e.surface === 'tile'));
  impacts.dispose();
  assert.equal(parent.children.length, 2);
});

test('a glass prop moving in a hand cannot shatter while it is still held', () => {
  const world = createPhysicsWorld();
  const floor = addStaticBox(world, [5, .10, 5], [0, -.05, 0]);
  floor.userData = { soundMaterial: 'tile' };
  const parent = new THREE.Group();
  const impacts = createVenueImpacts(THREE, { world, parent, defaultSurface: 'wood',
    broken() {}, sound() {} });
  const size = [.07, .26, .07];
  const body = addDynamicBox(world, { size, position: [0, .35, 0], mass: .31 });
  const prop = { id: 'held-bottle', mesh: new THREE.Group(), body, size, material: 'glass',
    breakSpeed: 3.0, owner: 'right' };
  parent.add(prop.mesh);
  impacts.watch(prop);
  body.velocity.set(0, -5.2, 0); // faster than the break speed, like a hand lift
  for (let i = 0; i < 40; i++) {
    world.step(1 / 72);
    impacts.update(1 / 72);
  }
  assert.notEqual(prop.broken, true);
  assert.ok(world.bodies.includes(body), 'the held prop keeps its body');

  // Once released, the same impact is a real one.
  prop.owner = null;
  body.position.set(0, .5, 0);
  body.velocity.set(0, -5.2, 0);
  body.wakeUp();
  body.aabbNeedsUpdate = true;
  for (let i = 0; i < 40; i++) {
    world.step(1 / 72);
    impacts.update(1 / 72);
  }
  assert.equal(prop.broken, true);
  impacts.dispose();
});
