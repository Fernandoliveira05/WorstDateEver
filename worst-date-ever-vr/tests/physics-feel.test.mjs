import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { createPhysicsWorld } from '../src/physics-world.mjs';
import { driveBody, holdDriveOptions } from '../src/interaction/body-drive.mjs';
import { createThrowHistory } from '../src/interaction/grab-motion.mjs';
import { createBreakables } from '../src/interaction/breakables.mjs';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';

const dt = 1 / 120;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cv = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);
const rotation = new THREE.Quaternion();
const shape = (size, position = [0, 0, 0]) => ({ size, position, rotation: [0, 0, 0, 1] });

const PROP_SIZES = {
  'desk-water-bottle': [.07, .20, .07],
  'picture-1': [.28, .20, .03],
  'desk-monitor': [.46, .15, .12],
  'desk-chair': [.42, .90, .42],
  'shoyu-dish': [.08, .04, .08],
  'coffee-cup': [.08, .10, .08]
};

function bedroomProp(propId, { position = [0, 1, -.24], colliders = [], strength } = {}) {
  const root = new THREE.Group(), door = new THREE.Group(), prop = new THREE.Group();
  door.position.set(5, 1, 5);
  prop.position.set(...position);
  root.add(door, prop);
  const physics = createBedroomPhysics(THREE, root, {
    colliders,
    props: [{ id: propId, shapes: [shape(PROP_SIZES[propId] ?? [.052, .052, .052])] }],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: [], soft: []
  }, id => id === propId ? prop : door, () => {}, undefined, { strict: true, strength });
  return { physics, prop: physics.props.get(propId) };
}

test('hold drive gains are mass-normalised and only heavy props see a tighter budget', () => {
  const gravity = cv(0, -9.81, 0);
  const light = interactableProfile('desk-water-bottle');
  const heavy = interactableProfile('desk-monitor');
  const a = holdDriveOptions(light, .3, gravity, 1, 1);
  const b = holdDriveOptions(light, 1, gravity, 1, 1);
  assert.equal(a.gain, b.gain, 'light and medium props share the same gain');
  assert.equal(a.damping, b.damping);
  const c = holdDriveOptions(heavy, 4.5, gravity, 1, 1);
  assert.ok(c.gain < a.gain && c.maxSpeed < a.maxSpeed, 'heavy props lower the gains');
  // A light prop may move as fast as a real overhand swing (~8 m/s).
  assert.ok(a.maxSpeed >= 7.5, `light prop speed cap ${a.maxSpeed} m/s`);
  // Force limits only bind for heavy objects: the light budget is ~18x its
  // weight while the heavy one-hand budget barely clears gravity.
  assert.ok(a.maxForce > 12 * .3 * 9.81, 'light force budget never binds');
  assert.ok(c.maxForce > 4.5 * 9.81 && c.maxForce < 1.5 * 4.5 * 9.81, 'heavy budget sags');
});

/** Grabs a prop with a tracked hand, then swings the hand along x with a
 * smooth (1 - cos) profile peaking at `speed`; returns the worst drift (m) of
 * the prop from its held offset. A body pose after a step represents the end
 * of that step, so it is compared with the hand one fixed step ahead. */
function swingError(propId, speed, { amp = .3, steps = 180 } = {}) {
  const { physics, prop } = bedroomProp(propId, { position: [0, 1.2, 0] });
  let wrist = vec(0, 1.3, 0), t = 0;
  const move = () => {
    physics.physicalHands.setPose('right', wrist, rotation, t, wrist);
    physics.updateGrab('right', wrist.clone().setY(1.2), rotation);
    physics.tick(dt);
  };
  physics.physicalHands.setPose('right', wrist, rotation, t, wrist);
  assert.ok(physics.grab('right', vec(0, 1.2, 0), rotation, prop, { wrist, from: wrist }));
  for (let i = 0; i < 60; i++) { t += dt; move(); }
  const rel = vec().copy(prop.body.position).sub(wrist);
  const x0 = wrist.x, w = speed / amp;
  let error = 0;
  for (let i = 1; i <= steps; i++) {
    t += dt;
    wrist = vec(x0 + amp * (1 - Math.cos(w * i * dt)), wrist.y, wrist.z);
    move();
    const ahead = vec(x0 + amp * (1 - Math.cos(w * (i + 1) * dt)), wrist.y, wrist.z);
    error = Math.max(error, vec().copy(prop.body.position).sub(ahead).distanceTo(rel));
  }
  physics.release('right', false);
  return { error, mass: prop.body.mass };
}

test('a held light/medium prop follows the tracked hand 1:1 (<1 cm normal, <3 cm fast swing)', () => {
  for (const propId of ['desk-water-bottle', 'picture-1']) {
    for (const [speed, limit] of [[.6, .01], [2.5, .03]]) {
      const { error, mass } = swingError(propId, speed);
      assert.ok(error < limit, `${propId} (${mass} kg) @ ${speed} m/s drifts ${(error * 1000).toFixed(1)} mm`);
    }
  }
});

test('a heavy prop trails a moving hand while a light one keeps up', () => {
  const world = createPhysicsWorld();
  const run = (profileId, mass, size) => {
    const body = new CANNON.Body({ mass, shape: new CANNON.Box(cv(size, size, size)), position: cv(0, 1, 0) });
    world.addBody(body);
    const drive = holdDriveOptions(interactableProfile(profileId), mass, world.gravity, 1, 1);
    const w = 1.5 / .3;
    let error = 0;
    for (let i = 1; i <= 120; i++) {
      // A brisk 1.5 m/s hand swing with the hand velocity as feedforward.
      const x = .3 * (1 - Math.cos(w * i * dt)), speed = 1.5 * Math.sin(w * i * dt);
      driveBody(body, new THREE.Vector3(x, 1, 0), rotation, { ...drive, velocity: cv(speed, 0, 0) });
      world.step(dt);
      error = Math.max(error, Math.hypot(body.position.x - .3 * (1 - Math.cos(w * (i + 1) * dt)), body.position.y - 1));
    }
    world.removeBody(body);
    return error;
  };
  const light = run('desk-water-bottle', .3, .03);
  const heavy = run('desk-monitor', 6, .06);
  assert.ok(light < .01, `light prop drifts ${(light * 1000).toFixed(1)} mm`);
  assert.ok(heavy > 3 * light && heavy > .03, `heavy prop drifts ${(heavy * 1000).toFixed(1)} mm (light ${(light * 1000).toFixed(1)} mm)`);
});

test('a grabbed prop with an authored grip settles into the authored pose in ~120 ms', () => {
  const { physics, prop } = bedroomProp('desk-water-bottle', { position: [0, 1, -.2] });
  const wrist = vec(0, 1.15, .05);
  physics.physicalHands.setPose('right', wrist, rotation, 0, wrist);
  const palm = vec(0, 1.08, -.06);
  assert.ok(physics.grab('right', palm, rotation, prop, { wrist, from: wrist }));
  const held = physics.hand.get('right');
  assert.ok(held.seat, 'an authored grip seats the prop into the authored pose');
  const targetRotation = held.seat.rotation.clone();
  const targetOffset = held.seat.offset.clone();
  for (let i = 0; i < 15; i++) { physics.updateGrab('right', palm, rotation); physics.tick(dt); }
  const angle = held.rotation.angleTo(targetRotation);
  const offsetError = held.offset.distanceTo(targetOffset);
  assert.ok(angle < .1, `rotation error ${(angle * 180 / Math.PI).toFixed(1)} deg after 125 ms`);
  assert.ok(offsetError < .04, `position error ${(offsetError * 1000).toFixed(1)} mm after 125 ms`);
  physics.release('right', false);
});

test('throw sampling keeps full speed for light and medium objects and rolls off for heavy ones', () => {
  const history = createThrowHistory();
  history.push(cv(99), cv());
  for (const speed of [0, 0, 0, 3, 6, 8, 8, 8, 8, 8]) history.push(cv(speed), cv(0, speed * 2));
  const light = history.estimate({ mass: .3, capacityKg: 4, scale: 1 });
  assert.ok(light.linear.length() >= 7.5, `light throw ${light.linear.length()} should keep the 8 m/s peak`);
  assert.ok(light.linear.length() <= 9, `light throw capped at 9 m/s, got ${light.linear.length()}`);
  const medium = history.estimate({ mass: 3, capacityKg: 4, scale: 1 });
  assert.equal(medium.linear.length(), light.linear.length(), 'a 3 kg prop throws at full speed too');
  const heavy = history.estimate({ mass: 8, capacityKg: 4, scale: 1 });
  assert.ok(heavy.linear.length() < light.linear.length() * .6, `heavy throw ${heavy.linear.length()} must be slower`);
});

test('a scripted overhand throw of a 0.3 kg prop leaves at a 5-8 m speed', () => {
  const { physics, prop } = bedroomProp('desk-water-bottle', { position: [0, 1.2, 0] });
  const wrist = vec(0, 1.35, 0);
  physics.physicalHands.setPose('right', wrist, rotation, 0, wrist);
  assert.ok(physics.grab('right', vec(0, 1.2, 0), rotation, prop, { wrist, from: wrist }));
  for (let i = 0; i < 24; i++) { physics.physicalHands.setPose('right', wrist, rotation, i * dt, wrist); physics.tick(dt); }
  // Overhand: ramp forward and up to ~8.5 m/s at ~29 degrees.
  const dir = new THREE.Vector3(Math.cos(.5), Math.sin(.5), 0);
  let pos = wrist.clone();
  for (let i = 1; i <= 22; i++) {
    const speed = Math.min(8.5, i * .85);
    pos = pos.clone().addScaledVector(dir, speed * dt);
    physics.physicalHands.setPose('right', pos, rotation, (24 + i) * dt, wrist);
    physics.updateGrab('right', pos, rotation);
    physics.tick(dt);
  }
  physics.release('right', true);
  const v0 = prop.body.velocity.length();
  assert.ok(v0 >= 6.5, `release velocity ${v0.toFixed(2)} too slow to reach 5 m`);
  assert.ok(v0 <= 9, `release velocity ${v0.toFixed(2)} above the cap`);
});

test('fresh debris spawns slowly, flagged, and cannot break a neighbour', () => {
  const { physics, prop } = bedroomProp('shoyu-dish', {
    position: [0, .02, 0],
    colliders: [{ position: [0, -.05, 0], rotation: [0, 0, 0, 1], shape: shape([4, .1, 4]) }]
  });
  const broken = [];
  physics.events.on('break', detail => broken.push(detail.objectId));
  // Shatter the dish with a strong impact at its own position.
  physics.events.emit('impact', {
    bodyA: prop.body, bodyB: new CANNON.Body({ mass: 0 }),
    point: cv(prop.body.position.x, prop.body.position.y, prop.body.position.z),
    normal: cv(0, 1, 0), normalSpeed: 8, impulse: 12
  });
  physics.tick(dt);
  assert.ok(physics.fragments.length >= 2, 'the break spawned debris');
  for (const fragment of physics.fragments) {
    assert.ok(fragment.body.velocity.length() < 1.5, `spawn speed ${fragment.body.velocity.length()}`);
    assert.ok(fragment.body.userData.fragment === true, 'debris is marked as a fragment');
    assert.ok(fragment.body.userData.noDamage === true, 'debris starts in its no-damage window');
  }
  // Step through the no-damage window: velocity stays capped, no cascade break.
  let peakSpeed = 0;
  for (let i = 0; i < Math.ceil(.45 / dt); i++) { physics.tick(dt); }
  for (const fragment of physics.fragments) {
    peakSpeed = Math.max(peakSpeed, fragment.body.velocity.length());
    assert.ok(fragment.body.userData.noDamage === false, 'no-damage window closes');
  }
  assert.ok(peakSpeed < 2.6, `debris never exceeded ${peakSpeed.toFixed(2)} m/s while settling`);
  assert.deepEqual(broken.filter(id => id !== 'shoyu-dish'), [], 'debris never cascaded a break');
});

test('a fragment inside its no-damage window cannot damage a breakable', () => {
  const events = createInteractionEvents();
  const breakables = createBreakables(events);
  const mug = new CANNON.Body({ mass: .5 });
  mug.material = new CANNON.Material('ceramic');
  mug.userData = { interactionId: 'mug' };
  const fragment = new CANNON.Body({ mass: .5 });
  fragment.material = new CANNON.Material('ceramic');
  fragment.userData = { fragment: true, noDamage: true };
  const broken = [];
  events.on('break', detail => broken.push(detail.objectId));
  breakables.register(mug, { profile: { health: 1, components: [{ id: 'body', threshold: 3 }] },
    onStage: () => {} });
  const hit = () => ({ bodyA: mug, bodyB: fragment, point: new CANNON.Vec3(),
    normal: new CANNON.Vec3(0, 1, 0), normalSpeed: 10, impulse: 10 });
  events.emit('impact', hit());
  breakables.flush();
  assert.equal(broken.length, 0, 'a no-damage fragment does not break the mug');
  fragment.userData.noDamage = false;
  events.emit('impact', hit());
  breakables.flush();
  assert.deepEqual(broken, ['mug'], 'once the window closes a hard hit breaks the mug');
});

test('debris spawns clear of the desk and does not launch an intact neighbour', () => {
  const root = new THREE.Group(), door = new THREE.Group(), dish = new THREE.Group(), cup = new THREE.Group();
  door.position.set(5, 1, 5);
  dish.position.set(0, .02, 0);
  cup.position.set(.075, .05, 0);
  root.add(door, dish, cup);
  const objects = { 'shoyu-dish': dish, 'coffee-cup': cup };
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [{ position: [0, -.05, 0], rotation: [0, 0, 0, 1], shape: shape([4, .1, 4]) }],
    props: [{ id: 'shoyu-dish', shapes: [shape(PROP_SIZES['shoyu-dish'])] },
      { id: 'coffee-cup', shapes: [shape(PROP_SIZES['coffee-cup'])] }],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: [], soft: []
  }, id => objects[id] ?? door, () => {}, undefined, { strict: true });
  const dishProp = physics.props.get('shoyu-dish'), cupProp = physics.props.get('coffee-cup');
  for (let i = 0; i < 60; i++) physics.tick(dt);
  const broken = [];
  physics.events.on('break', detail => broken.push(detail.objectId));
  const at = dishProp.body.position;
  // A hard hit from above near the cup side.
  physics.events.emit('impact', {
    bodyA: dishProp.body, bodyB: new CANNON.Body({ mass: 0 }),
    point: cv(at.x + .03, at.y + .02, at.z), normal: cv(0, 1, 0), normalSpeed: 9, impulse: 14
  });
  physics.tick(dt);
  assert.ok(physics.fragments.length >= 2, 'the break spawned debris');
  let cupSpeed = 0, debrisSpeed = 0;
  for (let i = 0; i < 90; i++) {
    physics.tick(dt);
    cupSpeed = Math.max(cupSpeed, cupProp.body.velocity.length());
    for (const fragment of physics.fragments) debrisSpeed = Math.max(debrisSpeed, fragment.body.velocity.length());
  }
  for (const fragment of physics.fragments) {
    assert.ok(fragment.body.position.y > -.005, `debris sank into the desk (y ${fragment.body.position.y.toFixed(3)})`);
  }
  assert.ok(debrisSpeed < 2.6, `debris peaked at ${debrisSpeed.toFixed(2)} m/s`);
  assert.ok(cupSpeed < .8, `the intact cup was launched at ${cupSpeed.toFixed(2)} m/s`);
  assert.deepEqual(broken.filter(id => id !== 'shoyu-dish'), [], 'no cascade break');
});

test('a tracked hand pressed into a wall rests without jitter, empty or holding a prop', () => {
  const root = new THREE.Group(), door = new THREE.Group(), bottle = new THREE.Group();
  door.position.set(5, 1, 5);
  bottle.position.set(-2, 1.2, 0);
  root.add(door, bottle);
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [{ position: [.3, 1, 0], rotation: [0, 0, 0, 1], shape: shape([.2, 3, 3]) }],
    props: [{ id: 'desk-water-bottle', shapes: [shape(PROP_SIZES['desk-water-bottle'])] }],
    phone: { id: 'wde_51' },
    door: { id: 'wde_187', shapes: [shape([1, 2, .05])] },
    station: { position: [10, 10, 10], shape: shape([1, 1, 1]) },
    drawers: [], pulls: [], soft: []
  }, id => id === 'desk-water-bottle' ? bottle : door, () => {}, undefined, { strict: true });
  const prop = physics.props.get('desk-water-bottle');
  const frame = 1 / 72; // headset frame: alternating one and two physics substeps
  let t = 0;
  for (const holding of [false, true]) {
    let wrist = vec(holding ? -2 : 0, 1.3, 0);
    const pose = () => {
      t += frame;
      physics.physicalHands.setPose('right', wrist, rotation, t, wrist);
      if (holding) physics.updateGrab('right', wrist.clone().setY(1.2), rotation);
      physics.tick(frame);
    };
    for (let i = 0; i < 30; i++) pose();
    if (holding) {
      assert.ok(physics.grab('right', vec(-2, 1.2, 0), rotation, prop, { wrist, from: wrist }));
      for (let i = 0; i < 30; i++) pose();
    }
    const body = holding ? prop.body : physics.physicalHands.get('right').body;
    const trail = [];
    // Push through the wall face (x = .2) at 1.5 m/s and keep pushing.
    for (let i = 0; i < 220; i++) {
      wrist = vec(Math.min(.3, wrist.x + 1.5 * frame), wrist.y, wrist.z);
      pose();
      if (i > 160) trail.push(body.position.x);
    }
    const jitter = Math.max(...trail.slice(2).map((x, k) => Math.abs(x - 2 * trail[k + 1] + trail[k])));
    const drift = Math.max(...trail) - Math.min(...trail);
    const label = holding ? 'held prop' : 'empty hand';
    assert.ok(jitter < .0005, `${label} jitters ${(jitter * 1000).toFixed(2)} mm frame to frame`);
    assert.ok(drift < .003, `${label} drifts ${(drift * 1000).toFixed(1)} mm while pressed`);
    if (holding) physics.release('right', false);
  }
});
