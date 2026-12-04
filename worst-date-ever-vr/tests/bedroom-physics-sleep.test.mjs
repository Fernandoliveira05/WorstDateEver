import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import scene from '../public/assets/bedroom/scene.json' with { type: 'json' };
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { createPhysicsWorld } from '../src/physics-world.mjs';
import { createSliderMechanism } from '../src/interaction/mechanism-runtime.mjs';

const rotation = [0, 0, 0, 1];
const shape = (size, position = [0, 0, 0]) => ({ size, position, rotation });
const SLEEPING = CANNON.Body.SLEEPING;

function room(props, objects, { colliders = [], soft = [] } = {}) {
  const root = new THREE.Group(), door = new THREE.Group();
  door.position.set(5, 1, 5);
  root.add(door, ...objects.values());
  return createBedroomPhysics(THREE, root, {
    colliders, props, soft,
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: []
  }, id => objects.get(id) ?? door, () => {}, undefined, { strict: true });
}

test('the 20 bedroom rubber balls come to rest and sleep within 3 s', () => {
  // The scene's own ball definitions (0.035 kg, bounce .77) in a 34 cm box.
  const balls = scene.props.filter(prop => prop.name === 'Bolinha de borracha');
  assert.equal(balls.length, 20);
  const objects = new Map(balls.map((def, i) => {
    const object = new THREE.Group();
    object.position.set((i % 5 - 2) * .055, .03 + Math.floor(i / 5) * .056, ((i * 7) % 4 - 1.5) * .055);
    return [def.id, object];
  }));
  const half = .17;
  const colliders = [[[0, -.05, 0], [1, .1, 1]], [[-half, .1, 0], [.02, .2, 2 * half]],
    [[half, .1, 0], [.02, .2, 2 * half]], [[0, .1, -half], [2 * half, .2, .02]], [[0, .1, half], [2 * half, .2, .02]]]
    .map(([position, size]) => ({ position, rotation, shape: shape(size) }));
  const physics = room(balls, objects, { colliders });
  const bodies = balls.map(ball => physics.props.get(ball.id).body);
  // Toss them so they bounce, roll and knock into each other.
  for (const body of bodies) { body.wakeUp(); body.velocity.set(.2, -.5, .1); }
  for (let i = 0; i < 72 * 3; i++) physics.tick(1 / 72);
  const awake = bodies.filter(body => body.sleepState !== SLEEPING);
  assert.equal(awake.length, 0, `${awake.length} balls still awake, fastest ` +
    `${Math.max(...awake.map(body => body.velocity.length())).toFixed(3)} m/s`);
});

test('a dropped soft garment settles and sleeps', () => {
  const objects = new Map(Object.entries({ shirt: [0, .3, 0], 'shirt-l': [-.13, 0, 0], 'shirt-r': [.13, 0, 0] })
    .map(([id, position]) => {
      const object = new THREE.Group();
      object.position.fromArray(position);
      return [id, object];
    }));
  objects.get('shirt').add(objects.get('shirt-l'), objects.get('shirt-r'));
  objects.delete('shirt-l');
  objects.delete('shirt-r');
  const nodes = new Map([...objects, ['shirt-l', objects.get('shirt').children[0]], ['shirt-r', objects.get('shirt').children[1]]]);
  const garment = shape([.09, .02, .19]);
  const props = ['shirt', 'shirt-l', 'shirt-r'].map(id => ({ id, mass: id === 'shirt' ? .039 : .042, shapes: [garment] }));
  const root = new THREE.Group(), door = new THREE.Group();
  door.position.set(5, 1, 5);
  root.add(door, objects.get('shirt'));
  const physics = createBedroomPhysics(THREE, root, {
    props, colliders: [{ position: [0, -.05, 0], rotation, shape: shape([2, .1, 2]) }],
    soft: [{ core: 'shirt', ends: ['shirt-l', 'shirt-r'], limit: 45, spring: .013, material: 'Cotton Jersey', outfit: -1 }],
    phone: { id: 'wde_51' }, door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) }, drawers: [], pulls: []
  }, id => nodes.get(id) ?? door, () => {});
  const parts = ['shirt', 'shirt-l', 'shirt-r'].map(id => physics.props.get(id).body);
  for (const body of parts) { body.wakeUp(); body.angularVelocity.set(0, 3, 1); }
  let sleptAt = null;
  for (let i = 1; i <= 72 * 5 && sleptAt == null; i++) {
    physics.tick(1 / 72);
    if (parts.every(body => body.sleepState === SLEEPING)) sleptAt = i / 72;
  }
  assert.ok(sleptAt != null, `garment still moving: ${parts.map(body => body.velocity.length().toFixed(3)).join(', ')} m/s`);
});

test('a resting drawer tray stays on its rail inside the solver step', () => {
  // A tray is dynamic (an open hand can bump it) but the slider rewrites its
  // pose every step. Gravity and its contents must not move it off the rail
  // during the solve, or the rewrite snaps it back up under the contents.
  const world = createPhysicsWorld();
  world.addBody(new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(1, .05, 1)), position: new CANNON.Vec3(0, -.5, 0) }));
  const tray = new CANNON.Body({ mass: 1.1, position: new CANNON.Vec3(0, .3, 0) });
  tray.addShape(new CANNON.Box(new CANNON.Vec3(.3, .008, .12)), new CANNON.Vec3(0, -.008, 0));
  tray.allowSleep = false;
  world.addBody(tray);
  const ball = new CANNON.Body({ mass: .035, shape: new CANNON.Sphere(.0258), position: new CANNON.Vec3(0, .3 + .0258, 0) });
  ball.sleepSpeedLimit = .14;
  ball.sleepTimeLimit = .45;
  world.addBody(ball);
  const mechanism = createSliderMechanism(world, {
    body: tray, objectId: 'tray', axis: [0, 0, 1],
    joint: { type: 'slider', role: 'drawer', axis: [0, 0, 1], limitsM: [0, .3], latch: 'friction', damping: .3, friction: .9 }
  });
  let offRail = 0;
  for (let i = 0; i < 360; i++) {
    mechanism.step(1 / 120);
    world.step(1 / 120);
    offRail = Math.max(offRail, Math.hypot(tray.velocity.x, tray.velocity.y));
  }
  assert.ok(offRail < 1e-6, `tray left its rail at ${offRail.toFixed(3)} m/s during the solve`);
  assert.equal(ball.sleepState, SLEEPING, `ball in the tray still moving at ${ball.velocity.length().toFixed(3)} m/s`);
});

test('a slow frame runs at most four physics substeps and drops the backlog', () => {
  const object = new THREE.Group();
  object.position.set(0, 1, 0);
  const physics = room([{ id: 'desk-water-bottle', shapes: [shape([.07, .2, .07])] }], new Map([['desk-water-bottle', object]]));
  let steps = 0;
  const step = physics.world.step.bind(physics.world);
  physics.world.step = (...args) => { steps++; return step(...args); };
  physics.tick(.1); // a 100 ms hitch
  assert.equal(steps, 4, `a hitch ran ${steps} substeps`);
  steps = 0;
  physics.tick(1 / 72);
  assert.ok(steps <= 2, `the frame after a hitch ran ${steps} catch-up substeps`);
  steps = 0;
  // A 30 fps frame (slow headset frame) still simulates its full 33 ms, so
  // held props and hand proxies stay in real time with the controllers.
  for (let i = 0; i < 30; i++) physics.tick(1 / 30);
  assert.ok(steps >= 119 && steps <= 121, `30 fps frames ran ${steps} substeps per second`);
  steps = 0;
  steps = 0;
  for (let i = 0; i < 72; i++) physics.tick(1 / 72);
  // One second of 72 Hz frames simulates one second at 120 Hz.
  assert.ok(steps >= 119 && steps <= 121, `72 Hz frames ran ${steps} substeps per second`);
});

test('resting mechanism leaves sleep and wake when driven again', () => {
  const object = new THREE.Group();
  object.position.set(0, 1, 0);
  const physics = room([{ id: 'desk-water-bottle', shapes: [shape([.07, .2, .07])] }],
    new Map([['desk-water-bottle', object]]));
  const mechanism = physics.doorMechanism;
  assert.equal(mechanism.body.allowSleep, true, 'a resting door leaf is allowed to sleep');
  for (let i = 0; i < 72 * 3; i++) physics.tick(1 / 72);
  assert.equal(mechanism.body.sleepState, SLEEPING, 'the undisturbed door leaf slept');
  mechanism.step(1 / 72, { target: .4 });
  assert.notEqual(mechanism.body.sleepState, SLEEPING, 'driving the leaf wakes it');
});

test('a sleeping prop freezes its matrices; waking it unfreezes and moves it', () => {
  const def = scene.props.find(prop => prop.name === 'Bolinha de borracha');
  const object = new THREE.Group();
  object.position.set(0, .1, 0);
  object.matrixAutoUpdate = true;
  const physics = room([def], new Map([[def.id, object]]), {
    colliders: [[[0, -.05, 0], [1, .1, 1]]].map(([position, size]) => ({ position, rotation, shape: shape(size) }))
  });
  const prop = physics.props.get(def.id);
  // Put the body to sleep: the tick's sync loop freezes the whole subtree.
  prop.body.sleep();
  physics.tick(1 / 72);
  assert.equal(object.matrixAutoUpdate, false, 'a resting prop freezes its matrices');
  const before = object.position.y;
  // Wake it and toss it up: the sync loop unfreezes the subtree and setPose
  // follows the body again.
  prop.body.wakeUp();
  prop.body.velocity.set(0, 2, 0);
  for (let i = 0; i < 12; i++) physics.tick(1 / 72);
  assert.equal(object.matrixAutoUpdate, true, 'a woken prop unfreezes its matrices');
  assert.ok(object.position.y > before, 'the woken prop moves again');
});
