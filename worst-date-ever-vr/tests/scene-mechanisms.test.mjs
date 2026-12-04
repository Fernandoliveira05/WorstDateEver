import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { createSceneMechanismSystem } from '../src/interaction/scene-mechanisms.mjs';
import { buildChairBody, createChairRig } from '../src/interaction/chair-runtime.mjs';

const dt = 1 / 120;
const V = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);

function world({ gravity = [0, 0, 0] } = {}) {
  const w = new CANNON.World({ gravity: V(...gravity) });
  w.solver.iterations = 14;
  return w;
}

function staticBox(w, size, position) {
  const body = new CANNON.Body({ mass: 0, position: V(...position) });
  body.addShape(new CANNON.Box(V(size[0] / 2, size[1] / 2, size[2] / 2)));
  w.addBody(body);
  return body;
}

function venueDoor({ locked = false } = {}) {
  const pivot = new THREE.Group();
  pivot.position.set(0, 0, 0);
  const leaf = new THREE.Group();
  leaf.position.set(.47, 1.075, 0);
  pivot.add(leaf);
  const handle = new THREE.Group();
  handle.position.set(.83, 1.04, .062);
  pivot.add(handle);
  const sim = world();
  const events = createInteractionEvents();
  const moments = [];
  const joints = [];
  events.on('joint', event => {
    if (event.moment) moments.push(event.moment);
    joints.push(event);
  });
  const mechanisms = createSceneMechanismSystem({ world: sim, events });
  const door = mechanisms.addHinge({
    object: pivot,
    objectId: 'venue-door-restroom',
    joint: {
      type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-108, 5],
      damping: .22, friction: .08, spring: .06, latch: 'knob'
    },
    size: [.94, 2.15, .10],
    centre: [.47, 1.075, 0],
    mass: 14,
    locked,
    handle: {
      object: handle,
      joint: {
        type: 'knob', role: 'door-latch', axis: [0, 0, 1], limitsDeg: [-28, 4],
        unlatchDeg: -24, relatchDeg: -3, latch: 'knob', damping: .4, spring: .8
      }
    }
  });
  const step = (count, push = null) => {
    for (let i = 0; i < count; i++) {
      if (push) door.push(push.point, push.previous);
      mechanisms.step(dt);
      sim.step(dt);
    }
  };
  return { world: sim, events, door, mechanisms, pivot, handle, moments, joints, step };
}

const pushOpen = {
  point: new THREE.Vector3(.83, 1.0, 0),
  previous: new THREE.Vector3(.83, 1.0, -.05)
};

test('venue bathroom door stays latched until the handle turns, then a push opens it', () => {
  const { door, moments, joints, step } = venueDoor();
  assert.equal(door.latched, true);

  // A push against the closed bolt must not open the leaf.
  step(40, pushOpen);
  assert.equal(door.latched, true);
  assert.ok(Math.abs(door.value) < .04, `latched door moved to ${door.value}`);

  // The handle turn releases the bolt and produces the latch moment.
  door.unlatch();
  assert.equal(door.latched, false);
  assert.ok(moments.includes('unlatch'));

  // The same push now swings the leaf and it keeps momentum.
  step(8, pushOpen);
  const opened = door.value;
  assert.ok(opened < -.02, `door opened to ${opened}`);
  step(30);
  assert.ok(door.value < opened, 'door kept swinging after the push');
  assert.ok(door.handleValue < -0.15, `handle turned to ${door.handleValue}`);
  assert.ok(joints.some(event => event.kind === 'hinge' && Math.abs(event.value) > 0));
});

test('bathroom QTE drives the same hinge and leaves it physical afterwards', () => {
  const { door, mechanisms, step } = venueDoor();

  // The scripted event is a motor target, not a direct rotation.
  assert.equal(door.drive(-.95, { force: true }), true);
  step(90);
  assert.ok(door.value < -.55, `QTE drove the door to ${door.value}`);
  assert.equal(door.latched, false);

  // The event ends; the door is still a physical mechanism.
  door.releaseDrive();
  step(20);
  const beforePush = door.value;
  step(1, pushOpen);
  assert.notEqual(door.value, beforePush, 'door still responds to an open-hand push');
  assert.equal(mechanisms.doors.get('venue-door-restroom'), door);
});

test('a locked corridor door rejects pushes and handle turns', () => {
  const { door, moments, step } = venueDoor({ locked: true });
  assert.equal(door.unlatch(), false);
  assert.equal(door.drive(-1, { force: true }), false);
  step(30, pushOpen);
  assert.ok(Math.abs(door.value) < 1e-6, `locked door moved to ${door.value}`);
  assert.equal(door.latched, true);
  assert.equal(moments.length, 0);
});

test('a free chair slides on the floor, slows with friction and cannot tunnel through a wall', () => {
  const w = world({ gravity: [0, -9.81, 0] });
  const floor = staticBox(w, [6, .1, 6], [0, -.05, 0]);
  floor.material = new CANNON.Material('wood');
  const wall = staticBox(w, [.1, 1.2, 3], [1.0, .6, 0]);
  wall.material = floor.material;
  w.addContactMaterial(new CANNON.ContactMaterial(floor.material, floor.material, {
    friction: .55, restitution: 0
  }));

  const seat = { position: [0, 0, 0], yaw: 0 };
  const body = buildChairBody(CANNON, w, { position: [0, 0, 0], yaw: 0, padTop: .5075 });
  const rig = createChairRig({ body, seat, seatId: 'spare_1', mass: 7.5, CANNON });
  assert.equal(rig.occupied, false);

  // One push is not enough to lift a heavy chair: `canLift` needs two hands.
  assert.equal(rig.canLift(1), false);
  assert.equal(rig.canLift(2), true);

  for (let i = 0; i < 120; i++) {
    rig.push({ x: .2, y: .4, z: 0 }, { x: .14, y: .4, z: 0 }, { strength: 1 });
    w.step(dt);
  }
  assert.ok(body.position.x > .05, `chair did not slide: ${body.position.x}`);
  const speed = Math.hypot(body.velocity.x, body.velocity.z);
  assert.ok(speed < 1.5, `chair gained unrealistic speed: ${speed}`);

  // Keep pushing against the wall: the compound body must stop before it.
  for (let i = 0; i < 360; i++) {
    rig.push({ x: body.position.x + .16, y: body.position.y + .4, z: body.position.z },
      { x: body.position.x, y: body.position.y + .4, z: body.position.z }, { strength: 1 });
    w.step(dt);
  }
  assert.ok(body.position.x < .9, `chair tunnelled through the wall: ${body.position.x}`);
  assert.ok(body.position.x > -.2, `chair escaped backwards: ${body.position.x}`);
  assert.ok(body.position.y > -.2, `chair fell through the floor: ${body.position.y}`);

  rig.syncSeat();
  assert.ok(Math.abs(seat.position[0] - body.position.x) < 1e-9, 'seat anchor follows the chair');
  assert.ok(Number.isFinite(seat.yaw));

  // Friction brings a released chair to rest.
  for (let i = 0; i < 300; i++) w.step(dt);
  assert.ok(Math.hypot(body.velocity.x, body.velocity.z) < .12,
    `chair never stopped: ${Math.hypot(body.velocity.x, body.velocity.z)}`);
});

test('occupancy locks an occupied chair and returns it to dynamic when free', () => {
  const w = world({ gravity: [0, -9.81, 0] });
  staticBox(w, [6, .1, 6], [0, -.05, 0]);
  const seat = { position: [0, 0, 0], yaw: 0 };
  const body = buildChairBody(CANNON, w, { position: [0, 0, 0], yaw: 0 });
  const rig = createChairRig({ body, seat, seatId: 'date_seat', mass: 7.5, CANNON });

  rig.setOccupied(true);
  assert.equal(rig.occupied, true);
  assert.equal(rig.push({ x: .2, y: .4, z: 0 }, { x: .1, y: .4, z: 0 }), false);
  for (let i = 0; i < 90; i++) w.step(dt);
  assert.ok(Math.abs(body.position.x) < 1e-6, 'occupied chair stayed put');

  rig.setOccupied(false);
  assert.equal(rig.occupied, false);
  assert.ok(rig.push({ x: .2, y: .4, z: 0 }, { x: .14, y: .4, z: 0 }), 'free chair accepts a push');
  for (let i = 0; i < 20; i++) w.step(dt);
  rig.push({ x: .2, y: .4, z: 0 }, { x: .14, y: .4, z: 0 });
  for (let i = 0; i < 20; i++) w.step(dt);
  assert.ok(body.position.x > .001, 'free chair moved again');
});

test('venue handle requires wrist twist and holds the bolt clear until the wrist returns', () => {
  const { door, step } = venueDoor();
  const point = door.handlePoint();
  const rest = new THREE.Quaternion();
  const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -.52);
  assert.ok(door.beginHandleGrab(point, rest));
  door.moveHandleGrab(point.clone().add(new THREE.Vector3(0, -.024, 0)), rest);
  step(80);
  assert.equal(door.latched, true);
  door.moveHandleGrab(point, twist);
  step(80);
  assert.equal(door.latched, false);
  assert.ok(Math.abs(door.value) < .02);
  door.moveHandleGrab(point.clone().add(new THREE.Vector3(0, 0, .35)), twist);
  step(80);
  assert.ok(door.value < -.2);
  door.moveHandleGrab(point, twist);
  step(80);
  assert.equal(door.latched, false);
  door.endHandleGrab();
  step(360);
  assert.equal(door.latched, true);
});

test('an unlatched venue leaf ignores strokes well away from its surface', () => {
  const { door, step } = venueDoor();
  door.unlatch();
  assert.equal(door.push(new THREE.Vector3(.83, 1, .6), new THREE.Vector3(.83, 1, .55)), false);
  step(10);
  assert.ok(Math.abs(door.value) < .002);
});

test('a free chair stays still when a hand moves well away from its colliders', () => {
  const w = world({ gravity: [0, -9.81, 0] });
  staticBox(w, [6, .1, 6], [0, -.05, 0]);
  const body = buildChairBody(CANNON, w);
  const rig = createChairRig({ body, seatId: 'spare_2', CANNON });
  assert.equal(rig.push({ x: 2.2, y: .4, z: 0 }, { x: 2.1, y: .4, z: 0 }), false);
  w.step(dt);
  assert.ok(Math.abs(body.position.x) < .001);
});
