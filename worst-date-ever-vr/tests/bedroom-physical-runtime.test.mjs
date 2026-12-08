import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import scene from '../public/assets/bedroom/scene.json' with { type: 'json' };
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { createSolidContact } from '../src/bedroom-solid-contact.js';
import { createPhysicsWorld, addStaticBox } from '../src/physics-world.mjs';
import { advanceGripLoad, angularDelta, driveBody, holdDriveOptions } from '../src/interaction/body-drive.mjs';
import { hollowBoxShapes, plateShapes, wakeContainerContents } from '../src/interaction/containers.mjs';
import { createInteractionEvents, hapticPulse, observeImpacts } from '../src/interaction/events.mjs';
import { closestCatchTime, createThrowHistory, bufferedGrip, grabPointScore, trackPoseVelocity } from '../src/interaction/grab-motion.mjs';
import { createPhysicalHands } from '../src/interaction/physical-hands.mjs';
import { cannonMaterialPair, interactableProfile } from '../src/interaction/profiles.mjs';
import { createRuntimeProfiles, sceneProfileIds } from '../src/interaction/runtime-profiles.mjs';
import { physicalProbe } from '../src/xr-input.js';

const dt = 1 / 120;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cv = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);
const rotation = new THREE.Quaternion();
const axisZ = vec(0, 0, 1);
const spin = angle => new THREE.Quaternion().setFromAxisAngle(axisZ, angle);
const shape = (size, position = [0, 0, 0]) => ({ size, position, rotation: [0, 0, 0, 1] });

function makeBody(world, runtime, id, position, shapes) {
  const profile = runtime.resolve(id);
  const body = new CANNON.Body({ mass: profile.modules.PhysicsBody.mass, position: cv(...position), allowSleep: true });
  for (const part of shapes) {
    body.addShape(new CANNON.Box(cv(...part.size.map(length => length / 2))),
      cv(...part.position), new CANNON.Quaternion(...part.rotation));
  }
  runtime.apply(body, profile);
  world.addBody(body);
  return body;
}

test('all exported bodies resolve and Cannon uses the Phase 1 material-pair coefficients', () => {
  const world = createPhysicsWorld();
  const runtime = createRuntimeProfiles(CANNON, world, { strict: true });
  for (const id of sceneProfileIds(scene)) assert.ok(runtime.resolve(id));
  assert.throws(() => runtime.resolve('unregistered-prop'), /Missing interaction profile: unregistered-prop/);
  const contact = world.getContactMaterial(runtime.materials.wood, runtime.materials.ceramic);
  const pair = cannonMaterialPair('wood', 'ceramic');
  assert.equal(contact.friction, pair.friction);
  assert.equal(contact.restitution, pair.restitution);
  assert.equal(runtime.materials.wood.friction, -1);
  const block = makeBody(world, runtime, 'basket-block-1', [0, 1, 0], [shape([.1, .1, .1])]);
  assert.equal(block.userData.profileId, 'basket-block-1');
  assert.equal(block.mass, .085);
});

test('PD force and torque follow the shortest arc and respect strength limits', () => {
  const body = new CANNON.Body({ mass: 4, shape: new CANNON.Box(cv(.2, .1, .2)) });
  const force = driveBody(body, vec(20, 0, 0), spin(5), { maxForce: 22, maxTorque: .35 });
  assert.ok(force > 22);
  assert.ok(Math.abs(body.force.length() - 22) < 1e-6 && body.force.x > 0);
  assert.ok(Math.abs(body.torque.length() - .35) < 1e-6 && body.torque.z < 0);
  assert.ok(Math.abs(angularDelta(rotation, spin(5)).z - (5 - 2 * Math.PI)) < 1e-6);
});

test('grab scoring weighs distance, approach and priority; catch prediction respects the input window', () => {
  assert.ok(grabPointScore(.01, .9) < grabPointScore(.01, .1));
  assert.ok(grabPointScore(.008, .8, .005) < grabPointScore(.005, .8));
  assert.equal(closestCatchTime(vec(.2, 0, 0), vec(9, 0, 0)), 0);
  assert.equal(closestCatchTime(vec(.2, 0, 0), vec(-10, 0, 0)), .02);
  assert.ok(bufferedGrip(true, 1.15, 1));
  assert.ok(!bufferedGrip(true, 1.16, 1));
  assert.ok(!bufferedGrip(false, 1.1, 1));
});

test('throw sampling averages the peak neighborhood with spin, rejecting discontinuous poses', () => {
  const history = createThrowHistory();
  history.push(cv(99), cv());
  for (const speed of [0, 0, 0, 1, 3, 7, 5, 0, 0, 0]) history.push(cv(speed), cv(0, speed * 2));
  const normal = history.estimate({ mass: .2, capacityKg: 4 });
  assert.equal(normal.linear.x, 5);
  assert.equal(normal.angular.y, 10);
  assert.ok(history.estimate({ mass: 8, capacityKg: 4 }).linear.x < normal.linear.x);
  assert.equal(history.estimate({ scale: 0 }).linear.length(), 0);
  const last = { position: vec(), rotation };
  assert.equal(trackPoseVelocity(last, vec(1), rotation, .01), null);
  assert.ok(Math.abs(trackPoseVelocity(last, vec(.035), rotation, .01).linear.x - 3.5) < 1e-9);
});

test('two hands clear the heavy timer and higher strength lifts the same monitor one-handed', () => {
  const heavy = interactableProfile('desk-monitor');
  const strong = interactableProfile('desk-monitor', { strength: 2 });
  const normal = advanceGripLoad(1.98, .01, 1, heavy);
  assert.ok(!normal.drop && normal.strain > .98);
  assert.ok(advanceGripLoad(normal.seconds, .01, 1, heavy).drop);
  assert.deepEqual(advanceGripLoad(normal.seconds, dt, 2, heavy), { seconds: 0, strain: 0, drop: false });
  assert.equal(advanceGripLoad(0, dt, 1, heavy).seconds, dt);
  assert.equal(advanceGripLoad(3, dt, 1, strong).drop, false);
  const one = holdDriveOptions(heavy, 4.5, cv(0, -9.81), 1, .5);
  const two = holdDriveOptions(heavy, 4.5, cv(0, -9.81), 2, .5);
  assert.ok(two.maxForce > one.maxForce && two.maxSpeed > one.maxSpeed);
});

test('the physical wrist stays on its side of an oblique corner for 60 seconds and recovers on a clear path', () => {
  const world = createPhysicsWorld();
  addStaticBox(world, [.022, 3, 3], [0, 1.5, 0]);
  addStaticBox(world, [3, 3, .04], [-1.5, 1.5, -.4]);
  const hands = createPhysicalHands(world, createSolidContact(world));
  const start = vec(-.4, 1.2, .25);
  const proxy = hands.setPose('right', start, rotation, 0, start);
  assert.equal(proxy.body.type, CANNON.Body.DYNAMIC);
  for (let i = 1; i <= 60 / dt; i++) {
    hands.setPose('right', vec(.42, 1.2, -.54), spin(i % 240 / 240), i * dt, start);
    hands.step(dt, () => null);
    world.step(dt);
    assert.ok(proxy.body.position.x < 0 && proxy.body.position.z > -.39, proxy.body.position.toString());
  }
  hands.setPose('right', start, rotation, 61, start);
  for (let i = 0; i < 20; i++) { hands.step(dt, () => null); world.step(dt); }
  assert.ok(start.distanceTo(proxy.body.position) < .035, proxy.body.position.toString());
  assert.ok(physicalProbe(THREE, proxy, start).distanceTo(proxy.body.position) < 1e-9);
  hands.step(.3, () => null);
  assert.equal(hands.get('right'), null);
});

test('open physical hands transfer a real impulse and emit one event per contact pair', () => {
  const world = createPhysicsWorld();
  const runtime = createRuntimeProfiles(CANNON, world, { strict: true });
  const events = createInteractionEvents();
  const watch = observeImpacts(world, events);
  const impacts = [];
  const off = events.on('impact', hit => impacts.push(hit));
  const prop = makeBody(world, runtime, 'basket-block-1', [0, 1.2, -.04], [shape([.05, .05, .05])]);
  watch(prop);
  const hands = createPhysicalHands(world, createSolidContact(world), {
    prepareBody(body) { runtime.apply(body, runtime.resolve('player-hand')); watch(body); }
  });
  const start = vec(-.25, 1.2, 0);
  hands.setPose('right', start, rotation, 0, start);
  world.gravity.setZero();
  for (let i = 1; i <= 60; i++) {
    const target = start.clone().add(vec(Math.min(.44, i * .026)));
    hands.setPose('right', target, rotation, i * dt, start);
    hands.step(dt, () => null);
    world.step(dt);
  }
  assert.ok(prop.position.x > .1);
  assert.equal(impacts.length, 1);
  const hit = impacts[0];
  assert.deepEqual(hit.materials.slice().sort(), ['cloth', 'wood']);
  assert.ok(hit.point && hit.normalSpeed > .75 && hit.impulse > 0, JSON.stringify({speed: hit.normalSpeed, impulse: hit.impulse}));
  off();
  events.emit('impact', {});
  assert.equal(impacts.length, 1);
  assert.ok(hapticPulse(prop.userData.profile, 'impact', 1).amount > hapticPulse(prop.userData.profile, 'impact', .4).amount);
});

function bedroom(propId, { wall = false, position = [0, 1, -.24], strength } = {}) {
  const root = new THREE.Group(), door = new THREE.Group(), prop = new THREE.Group();
  door.position.set(5, 1, 5);
  prop.position.set(...position);
  root.add(door, prop);
  const size = propId === 'desk-monitor' ? [.46, .15, .12] : [.052, .052, .052];
  const physics = createBedroomPhysics(THREE, root, {
    colliders: wall ? [{ position: [0, 1, -.12], rotation: [0, 0, 0, 1], shape: shape([3, 2, .018]) }] : [],
    props: [{ id: propId, shapes: [shape(size)] }],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) }, drawers: [], pulls: [], soft: []
  }, id => id === propId ? prop : door, () => {}, undefined, { strict: true, strength });
  return { physics, prop: physics.props.get(propId) };
}

test('nearby catch anticipates an incoming prop and rejects a prop behind a wall', () => {
  for (const wall of [false, true]) {
    const { physics, prop } = bedroom('wde_57', { wall, position: [0, 1, -.185] });
    const wrist = vec(0, 1, .09);
    physics.physicalHands.setPose('right', wrist, rotation, 0, wrist);
    assert.equal(physics.catchTarget('right', vec(0, 1, 0)) ?? null, null);
    prop.body.velocity.z = 4;
    assert.equal(physics.catchTarget('right', vec(0, 1, 0)) ?? null, wall ? null : prop);
    if (wall) assert.ok(!physics.grab('right', vec(0, 1, 0), rotation, prop));
  }
});

test('heavy bedroom grab drops at the strength budget and stays dynamic', () => {
  const { physics, prop } = bedroom('desk-monitor');
  const wrist = vec(0, 1.15, .03);
  const palm = vec(0, 1.075, -.14);
  const origin = vec(.25, 1.5, .05);
  const events = [];
  physics.events.on('drop', hit => events.push(hit));
  physics.physicalHands.setPose('right', wrist, rotation, 0, origin);
  assert.ok(physics.grab('right', palm, rotation, prop, { wrist, from: wrist }));
  assert.equal(prop.body.type, CANNON.Body.DYNAMIC);
  for (let i = 1; i <= 239; i++) {
    physics.physicalHands.setPose('right', wrist, rotation, i * dt, origin);
    physics.tick(dt);
  }
  assert.equal(prop.held, 'right');
  physics.tick(dt);
  assert.equal(prop.held, false);
  assert.equal(events[0].reason, 'overload');
});

test('a second physical hand cancels the heavy countdown and inherits ownership', () => {
  const { physics, prop } = bedroom('desk-monitor');
  const left = vec(-.25, 1.08, -.10);
  const right = vec(.25, 1.08, -.10);
  const center = vec(0, 1.45, .10);
  const gripEvents = [];
  physics.events.on('grab', event => gripEvents.push([event.hand, event.hands]));
  physics.events.on('release', event => gripEvents.push([event.hand, event.hands]));
  function step(frame) {
    for (const [id, wrist] of [['left', left], ['right', right]]) {
      physics.physicalHands.setPose(id, wrist, rotation, frame * dt, center);
      physics.updateGrab(id, wrist, rotation);
    }
    physics.tick(dt);
  }
  physics.physicalHands.setPose('right', right, rotation, 0, center);
  assert.ok(physics.grab('right', right, rotation, prop));
  for (let i = 1; i <= 100; i++) step(i);
  assert.ok(physics.grab('left', left, rotation, prop));
  for (let i = 101; i <= 350; i++) step(i);
  assert.equal(prop.held, 'right');
  assert.ok(physics.release('right', false));
  for (let i = 351; i <= 588; i++) step(i);
  assert.equal(prop.held, 'left');
  step(589);
  step(590);
  assert.equal(prop.held, false);
  assert.deepEqual(gripEvents, [['right', 1], ['left', 2], ['right', 1], ['left', 0]]);
});

test('holding a loose body against a thin wall keeps it on the wrist side', () => {
  const { physics, prop } = bedroom('basket-block-1', { wall: true, position: [0, 1, -.068] });
  const wrist = vec(0, 1, .12);
  const grip = vec(0, 1, -.036);
  physics.physicalHands.setPose('right', wrist, rotation, 0, wrist);
  assert.ok(physics.grab('right', grip, rotation, prop, { wrist, from: wrist }));
  for (let i = 1; i <= 120; i++) {
    const offset = vec(0, 0, -Math.min(.22, i * .01));
    physics.physicalHands.setPose('right', wrist.clone().add(offset), rotation, i * dt, wrist);
    physics.updateGrab('right', grip.clone().add(offset), rotation);
    physics.tick(dt);
    assert.ok(prop.body.position.z > -.115, prop.body.position.toString());
  }
  assert.equal(prop.held, 'right');
  assert.equal(prop.body.type, CANNON.Body.DYNAMIC);
});

function carry(plate) {
  const world = createPhysicsWorld();
  world.solver.iterations = 18;
  const runtime = createRuntimeProfiles(CANNON, world, { strict: true });
  const id = plate ? 'wde_106' : 'laundry-basket';
  const profile = runtime.resolve(id);
  const positions = profile.modules.Container.contents.map((_, i) => [
    (i % 3 - 1) * (plate ? .047 : .074), plate ? 1.031 : 1.065,
    plate ? (i % 2 - .5) * .048 : (Math.floor(i / 3) - .5) * .07
  ]);
  const container = makeBody(world, runtime, id, [0, 1, 0], plate
    ? plateShapes(shape([.202, .028, .202]))
    : hollowBoxShapes([.364, .285, .325], .033));
  const contents = positions.map((position, index) => makeBody(world, runtime,
    profile.modules.Container.contents[index], position, [shape(plate ? [.035, .017, .03] : [.045, .044, .048])]));
  for (const item of contents) item.sleep();
  wakeContainerContents(container, world.bodies);
  assert.ok(contents.every(item => item.sleepState === CANNON.Body.AWAKE));
  assert.ok(contents.every(item => container.mass / item.mass < 10));
  function walk(target, angular = rotation) {
    driveBody(container, target, angular, holdDriveOptions(profile, container.mass, world.gravity, 1, .8));
    world.step(dt);
  }
  const duration = 6;
  for (let time = 0; time <= duration; time += dt) {
    const progress = time / duration;
    const eased = .5 - Math.cos(Math.PI * progress) * .5;
    walk(vec(3 * eased, 1, .12 * Math.sin(eased * Math.PI)));
    for (const item of contents) {
      const local = container.pointToLocalFrame(item.position);
      assert.ok(local.y > -.01 && Math.abs(local.x) < (plate ? .10 : .182) &&
        Math.abs(local.z) < (plate ? .10 : .163), local.toString());
    }
  }
  for (let i = 0; i < 360; i++) walk(vec(3, 1, 0), spin(Math.min(Math.PI, i * .012)));
  assert.ok(contents.every(item => item.position.y < .4));
}

test('a compound plate moves three loose items 3 m, then spills when inverted', () => carry(true));
test('a hollow basket moves six loose items 3 m, then spills when inverted', () => carry(false));

test('a tracked 18 cm fingertip and its rendered bone stay in front of a 22 mm wall', async () => {
  const { createXrHands } = await import('../src/xr-hands.mjs');
  const { HAND_JOINTS, INDEX_TIP_INDEX } = await import('../src/hand-pose.mjs');
  const world = createPhysicsWorld();
  world.gravity.setZero();
  addStaticBox(world, [4, 4, .022], [0, 0, 0]);
  const hands = createPhysicalHands(world, createSolidContact(world));
  const wrist = vec(0, 0, .155);
  const target = vec(0, 0, .11);
  const tip = target.clone().add(vec(0, 0, -.18));
  let hand;
  for (let i = 0; i < 60; i++) {
    hand = hands.setPose('left', target, rotation, i * dt, wrist);
    hands.step(dt, () => null);
    world.step(dt);
  }
  assert.ok(hand.body.position.z >= .14);
  assert.ok(physicalProbe(THREE, hand, tip).z >= .011, 'touch probe crossed the wall');
  const rig = new THREE.Group();
  const skeleton = createXrHands(THREE, { async loadAsync() {
    const scene = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = HAND_JOINTS[INDEX_TIP_INDEX];
    scene.add(bone);
    return { scene };
  } }, rig, '', { enabled: true });
  await skeleton.ready;
  const jointMatrices = [];
  jointMatrices[INDEX_TIP_INDEX] = new THREE.Matrix4().makeTranslation(...tip.toArray());
  skeleton.update('left', { active: true, jointMatrices }, true, {
    fromPosition: target, fromRotation: rotation,
    position: new THREE.Vector3().copy(hand.body.position), rotation,
    clipProbes: hand.clipProbes
  });
  assert.ok(skeleton.hands.left.bones.get(INDEX_TIP_INDEX).position.z >= .011, 'rendered bone crossed the wall');
});
