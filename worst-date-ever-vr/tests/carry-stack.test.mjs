// Carry/stack regressions (fix/carry-stack):
// - containers with walls (basket, storage box) follow like any prop; only a
//   flat support surface keeps a friction-level acceleration cap;
// - the weight resting on a held body is a static load, never an
//   acceleration multiplier (a heavy rider on a light base stays stable);
// - bodies riding on a held body are found from contacts and kept awake, so a
//   sleeping box on top of the held box no longer pins it (infinite mass);
// - the hand's own yield toward a lagging prop is not read back as an
//   obstruction, so a light basket keeps up with the hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import {
  driveBody, FLAT_SUPPORT_ACCELERATION, flatSupport, holdDriveOptions
} from '../src/interaction/body-drive.mjs';
import { collectRiders } from '../src/interaction/containers.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';

const dt = 1 / 120;
const cv = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const gravity = cv(0, -9.81, 0);
const shape = (size, position = [0, 0, 0]) => ({ size, position, rotation: [0, 0, 0, 1] });

function box(world, mass, half, position, options = {}) {
  const body = new CANNON.Body({ mass, position: cv(...position), shape: new CANNON.Box(cv(...half)), ...options });
  world.addBody(body);
  return body;
}

function floorWorld() {
  const world = new CANNON.World({ gravity: cv(0, -9.81, 0) });
  world.allowSleep = true;
  world.solver.iterations = 12;
  box(world, 0, [2, .05, 2], [0, -.05, 0]);
  return world;
}

test('walled and closed containers follow like a plain prop; only a flat plate keeps a cap', () => {
  const plain = holdDriveOptions(interactableProfile('shelf-book-4'), .68, gravity, 1, .8);
  for (const id of ['laundry-basket', 'wardrobe-storage-box-1']) {
    const profile = interactableProfile(id);
    assert.equal(flatSupport(profile), false, id);
    const drive = holdDriveOptions(profile, profile.modules.PhysicsBody.mass, gravity, 1, .8);
    assert.equal(drive.acceleration, Infinity, `${id} acceleration cap`);
    assert.ok(drive.maxSpeed >= 7.5, `${id} speed cap ${drive.maxSpeed}`);
    assert.equal(drive.maxSpin, plain.maxSpin, `${id} spin cap`);
    assert.equal(drive.gain, plain.gain, `${id} follow gain`);
  }
  const plate = interactableProfile('wde_106');
  assert.equal(flatSupport(plate), true);
  const drive = holdDriveOptions(plate, .23, gravity, 1, .8);
  assert.equal(drive.acceleration, FLAT_SUPPORT_ACCELERATION);
  assert.ok(drive.maxSpeed >= 7.5, 'a plate has no speed cap; speed never spills contents');
});

test('a light stack stays light; only a stack past the hand budget gets the heavy drive', () => {
  const profile = interactableProfile('shelf-book-4');
  const one = holdDriveOptions(profile, .215, gravity, 1, .8);
  const two = holdDriveOptions(profile, .215 + .19, gravity, 1, .8);
  assert.deepEqual({ ...two, gravity: null }, { ...one, gravity: null }, 'book on book drives like one book');
  const pile = holdDriveOptions(profile, 6, gravity, 1, .8);
  assert.ok(pile.gain < one.gain && pile.maxSpeed < one.maxSpeed, 'a 6 kg pile is heavy');
  // Genuinely heavy props keep their deliberate weight.
  const chair = interactableProfile('desk-chair');
  const seat = holdDriveOptions(chair, chair.modules.PhysicsBody.mass, gravity, 1, .8);
  assert.ok(seat.gain < one.gain && seat.maxForce < chair.modules.PhysicsBody.mass * 9.81 * 1.5);
});

// (A rider 50x the base's mass, e.g. 0.42 kg on 8 g, sinks through in cannon
// even with no drive at all; 4x is the realistic heavy-on-light case.)
test('a carried load is compensated statically and a heavy rider on a light base stays stable', () => {
  for (const [baseMass, riderMass] of [[.35, .35], [.1, .42]]) {
    const world = new CANNON.World({ gravity: cv(0, -9.81, 0) });
    world.solver.iterations = 12;
    const base = box(world, baseMass, [.1, .02, .1], [0, 1, 0]);
    const rider = box(world, riderMass, [.08, .03, .08], [0, 1.0505, 0]);
    let worst = 0;
    for (let i = 0; i < 360; i++) {
      driveBody(base, cv(0, 1, 0), new CANNON.Quaternion(), {
        ...holdDriveOptions(null, baseMass + riderMass, world.gravity, 1, .8), load: riderMass });
      world.step(dt);
      assert.ok([base.position.y, rider.position.y].every(Number.isFinite), 'NaN');
      if (i > 60) worst = Math.max(worst, Math.abs(base.position.y - 1), base.velocity.length());
    }
    assert.ok(worst < .01, `${baseMass} kg base under a ${riderMass} kg rider: ${worst.toFixed(4)}`);
    assert.ok(rider.position.y > base.position.y, 'rider stays on top');
  }
});

test('riders: stacked bodies carry load, side neighbours only wake, hands never count', () => {
  const world = floorWorld();
  const base = box(world, .3, [.1, .02, .1], [0, .02, 0]);
  const top = box(world, .2, [.08, .02, .08], [0, .0605, 0]);
  const third = box(world, .1, [.05, .02, .05], [0, .101, 0]);
  const side = box(world, .4, [.05, .05, .05], [.1495, .05, 0]);
  const hand = box(world, .38, [.03, .02, .04], [-.1295, .02, 0]);
  hand.userData = { hand: 'right' };
  for (let i = 0; i < 3; i++) world.step(dt);
  const riders = collectRiders(new Set([base]), world.contacts).get(base);
  assert.ok(riders.bodies.has(top) && riders.bodies.has(third) && riders.bodies.has(side));
  assert.ok(!riders.bodies.has(hand));
  assert.ok(Math.abs(riders.load - (top.mass + third.mass)) < 1e-9, `load ${riders.load}`);
  assert.equal(collectRiders(new Set(), world.contacts).size, 0);
  assert.equal(collectRiders(new Set([base]), world.contacts, { limit: 1 }).get(base).bodies.size, 1);
});

test('a sleeping body on the held body pins it unless the riders are woken', () => {
  for (const wake of [false, true]) {
    const world = floorWorld();
    const base = box(world, .35, [.13, .1, .16], [0, .1, 0]);
    const top = box(world, .35, [.13, .1, .16], [0, .3005, 0]);
    for (let i = 0; i < 360; i++) world.step(dt);
    base.sleep();
    top.sleep();
    const start = base.position.y;
    for (let i = 0; i < 90; i++) {
      if (wake) for (const body of collectRiders(new Set([base]), world.contacts).get(base).bodies) body.wakeUp();
      driveBody(base, cv(0, start + Math.min(.3, i * .005), 0), new CANNON.Quaternion(), {
        ...holdDriveOptions(null, .7, world.gravity, 1, .8), load: wake ? .35 : 0 });
      world.step(dt);
    }
    const rise = base.position.y - start;
    if (wake) {
      assert.ok(rise > .25, `with riders awake the base rises (${rise.toFixed(3)} m)`);
      assert.ok(top.position.y > base.position.y + .15 && Math.abs(top.position.x) < .05, 'top box rides along');
    } else assert.ok(rise < .05, `a sleeping rider is solved as static and pins the base (${rise.toFixed(3)} m)`);
  }
});

// createBedroomPhysics scene: a floor, `props` placed at their node positions.
function scene(props, options = {}) {
  const root = new THREE.Group();
  const door = new THREE.Group();
  door.position.set(5, 1, 5);
  root.add(door);
  const nodes = {};
  for (const { id, position } of props) {
    nodes[id] = new THREE.Group();
    nodes[id].position.set(...position);
    root.add(nodes[id]);
  }
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [{ profileId: 'room-structure', position: [0, -.05, 0], rotation: [0, 0, 0, 1],
      shape: { ...shape([4, .1, 4]), friction: .6, bounce: .03 } }],
    props: props.map(({ id, size }) => ({ id, shapes: [shape(size)] })),
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: [], soft: [], garments: []
  }, id => nodes[id] ?? door, () => {}, undefined, { strict: true, ...options });
  return physics;
}

function holdTarget(held) {
  const offset = held.seat?.offset ?? held.gripOffset ?? held.offset;
  return offset.clone().applyQuaternion(held.orientation).add(held.point);
}

/** The authored wrist pose for grabbing `prop` at `contact` from `from`: a
 * dry grab (no physical hand) resolves the grip zone, then is released. A
 * player's hand lined up with the zone arrives in this pose, so the grab
 * seat does not drag the prop across to a mismatched wrist. */
function authoredWrist(physics, prop, contact, from) {
  const rotation = new THREE.Quaternion();
  assert.ok(physics.grab('right', contact, rotation, prop, { contact, from, wrist: from }), 'dry grab');
  const { grip } = physics.hand.get('right');
  const turn = new THREE.Quaternion().copy(prop.body.quaternion);
  const pose = { wrist: grip.position.clone().applyQuaternion(turn).add(prop.body.position),
    rotation: turn.multiply(grip.orientation) };
  physics.release('right', false, 'input');
  prop.body.velocity.setZero();
  prop.body.angularVelocity.setZero();
  return pose;
}

/** Physical right hand in the authored pose: grab at `contact`, then follow
 * `path(t)` (a wrist offset). */
function carry(physics, prop, contact, from, seconds, path, sample = () => {}, beforeGrab = () => {}) {
  const { wrist, rotation } = authoredWrist(physics, prop, contact, from);
  beforeGrab();
  let time = 0;
  assert.ok(physics.physicalHands.setPose('right', wrist, rotation, time, wrist.clone().add(vec(0, .2, .2))));
  assert.ok(physics.grab('right', contact, rotation, prop, { contact, from: wrist, wrist }), 'grab');
  for (; time < seconds; time += dt) {
    const offset = path(time);
    physics.physicalHands.setPose('right', wrist.clone().add(offset), rotation, time + dt, wrist);
    physics.updateGrab('right', contact.clone().add(offset), rotation);
    physics.tick(dt);
    sample(time, physics.hand.get('right'));
  }
}

test('a box asleep on the held box is carried instead of pinning it', () => {
  const size = [.26, .2, .32];
  const physics = scene([
    { id: 'wardrobe-storage-box-1', size, position: [0, .1, 0] },
    { id: 'wardrobe-storage-box-2', size, position: [0, .302, 0] }
  ]);
  const bottom = physics.props.get('wardrobe-storage-box-1');
  const top = physics.props.get('wardrobe-storage-box-2');
  for (let i = 0; i < 480; i++) physics.tick(dt);
  assert.equal(top.body.sleepState, CANNON.Body.SLEEPING, 'the top box rests asleep before the grab');
  const face = vec(bottom.body.position.x, bottom.body.position.y, bottom.body.position.z + .16);
  const start = bottom.body.position.y;
  let topSlept = false, worstLag = 0;
  const lift = t => vec(0, .3 * (.5 - Math.cos(Math.PI * Math.min(1, t / .75)) * .5), 0);
  carry(physics, bottom, face, face.clone().add(vec(0, 0, .15)), 3, lift, (time, held) => {
    if (time > 1) topSlept ||= top.body.sleepState === CANNON.Body.SLEEPING;
    if (time > 1.2) worstLag = Math.max(worstLag, holdTarget(held).distanceTo(bottom.body.position));
  }, () => {
    // The dry grab woke the stack; put it back to rest as the player finds it.
    bottom.body.sleep();
    top.body.sleep();
  });
  assert.ok(bottom.body.position.y > start + .25, `bottom box rose ${(bottom.body.position.y - start).toFixed(3)} m`);
  assert.ok(worstLag < .01, `held still, the bottom box sits ${(worstLag * 100).toFixed(2)} cm off its target`);
  assert.ok(!topSlept, 'a box riding on a still hand must not fall asleep (it would pin the held box)');
  assert.ok(top.body.position.y > bottom.body.position.y + .15 &&
    Math.hypot(top.body.position.x - bottom.body.position.x, top.body.position.z - bottom.body.position.z) < .06,
  'the top box rides on the bottom one');
});

test('a light loaded basket reaches the hand promptly and follows a 0.5 m/s hand', () => {
  const physics = scene([{ id: 'laundry-basket', size: [.364, .285, .325], position: [0, .19, 0] }], { seedContents: true });
  const basket = physics.props.get('laundry-basket');
  const contents = basket.profile.modules.Container.contents.map(id => physics.props.get(id));
  for (let i = 0; i < 180; i++) physics.tick(dt);
  const body = basket.body;
  const contact = vec(body.position.x, body.position.y + .14, body.position.z);
  const wrist = contact.clone().add(vec(0, .2, 0));
  // Lift 0.3 m in 0.5 s, hold, then carry 0.6 m sideways at 0.5 m/s.
  const ease = t => .5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) * .5;
  const path = t => vec(t < 1.5 ? 0 : Math.min(.6, (t - 1.5) * .5), .3 * ease(t / .5), 0);
  let settledAt = null, cruiseLag = 0, maxGap = 0;
  carry(physics, basket, contact, wrist, 3.2, path, (time, held) => {
    const error = holdTarget(held).distanceTo(body.position);
    if (time > .5 && time < 1.5 && error < .01 && settledAt === null) settledAt = time;
    if (time > 1.7 && time < 2.7) cruiseLag = Math.max(cruiseLag, error);
    const hand = physics.physicalHands.get('right');
    maxGap = Math.max(maxGap, hand.body.position.distanceTo(hand.position));
  });
  assert.ok(settledAt !== null && settledAt < .8, `basket within 1 cm of the hand at ${settledAt} s`);
  assert.ok(cruiseLag < .025, `basket lags a 0.5 m/s hand by ${(cruiseLag * 100).toFixed(2)} cm`);
  assert.ok(maxGap < .06, `the hand is pulled ${(maxGap * 100).toFixed(2)} cm off the controller`);
  for (const item of contents) {
    const local = body.pointToLocalFrame(item.body.position);
    assert.ok(local.y > -.01 && Math.abs(local.x) < .182 && Math.abs(local.z) < .163, `${item.def.id} left the basket`);
  }
});
