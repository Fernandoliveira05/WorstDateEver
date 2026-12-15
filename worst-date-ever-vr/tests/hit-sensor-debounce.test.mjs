import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import { createSeatPose } from '../src/date/seat-ik.js';

const STEP = 1 / 72;
const DT = 1 / 60;

// Roxo-like proportions: the Head bone sits at the neck while Head_end is
// ~0.494 m above it, so the articulated head collider centre is 0.55 along
// Head -> Head_end, far above the raw bone origin.
function makeSeatedDate() {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const hips = bone('Hips', actor, 0, .95, 0);
  const chest = bone('Chest', hips, 0, .305, 0);
  const neck = bone('Neck', chest, 0, .077, 0);
  const head = bone('Head', neck, 0, .106, 0);
  bone('Head_end', head, 0, .494, 0);
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = bone('Shoulder.' + side, chest, sign * .13, .17, 0);
    const upper = bone('UpperArm.' + side, shoulder, sign * .07, 0, 0);
    const lower = bone('LowerArm.' + side, upper, 0, -.26, 0);
    const wrist = bone('Wrist.' + side, lower, 0, -.24, 0);
    bone('Middle2.' + side, wrist, 0, -.07, 0);
    const thigh = bone('UpperLeg.' + side, hips, sign * .09, -.06, 0);
    const shin = bone('LowerLeg.' + side, thigh, 0, -.40, 0);
    const foot = bone('Foot.' + side, shin, 0, -.38, 0);
    bone('Foot.' + side + '_end', foot, 0, .02, .10);
  }
  actor.updateMatrixWorld(true);
  actor.userData.activity = 'seated-floor';
  const bones = {};
  actor.traverse(o => { if (o.isBone) bones[o.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = o; });
  const bind = [];
  actor.traverse(o => { if (o.isBone) bind.push([o, o.quaternion.clone(), o.position.clone()]); });
  const seat = createSeatPose(THREE, actor, bones, { seatTop: .16, floorSeat: true });
  const animate = (raise = 0) => {
    for (const [b, q, p] of bind) { b.quaternion.copy(q); b.position.copy(p); }
    actor.quaternion.identity();
    actor.position.set(0, raise, 0);
    actor.updateMatrixWorld(true);
    seat.apply(1);
    actor.updateMatrixWorld(true);
  };
  return { actor, bones, animate };
}

function makeProp(id, kind, mass, halfExtents, material = 'fruit') {
  const body = new CANNON.Body({
    mass,
    shape: new CANNON.Box(new CANNON.Vec3(...halfExtents)),
    position: new CANNON.Vec3(0, -20, 0)
  });
  body.allowSleep = true;
  body.sleepSpeedLimit = .1;
  body.sleepTimeLimit = .85;
  return { id, kind, material, body };
}

function makeScene(prop) {
  const character = makeSeatedDate();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  world.addBody(prop.body);
  const props = [prop];
  const system = createNpcPhysicalSystem(THREE, {
    world, actors: [character], date: character, props
  });
  let time = 0;
  const frame = () => {
    system.restoreAnimation();
    character.animate();
    system.prepare(DT);
    world.step(STEP, DT, 3);
    system.commit(DT);
    time += DT;
  };
  return { character, world, system, prop, frame, time: () => time };
}

function launch(scene, { id, speed, bone = 'Head', aim = [0, 0, 0], dist = .35, compensate = true }) {
  const { prop, character } = scene;
  const target = character.bones[bone].getWorldPosition(new THREE.Vector3())
    .add(new THREE.Vector3(...aim));
  if (compensate) target.y += .5 * 9.81 * (dist / speed) ** 2;
  const dir = new THREE.Vector3(0, 0, -1);
  const start = target.clone().addScaledVector(dir, -dist);
  prop.body.position.set(start.x, start.y, start.z);
  prop.body.velocity.set(0, 0, -speed);
  prop.body.angularVelocity.set(0, 0, 0);
  prop.body.quaternion.set(0, 0, 0, 1);
  prop.owner = null;
  prop.releasedAt = scene.time();
  prop.npcImpactUntil = scene.world.time + 2;
  prop.body.wakeUp();
  return target;
}

test('seated head sensor follows the live head collider centre, not the neck bone', () => {
  const prop = makeProp('park-strawberry-00', 'strawberry', .008, [.0215, .01, .0234]);
  const scene = makeScene(prop);
  for (let i = 0; i < 12; i++) scene.frame();
  const head = scene.character.bones.Head.getWorldPosition(new THREE.Vector3());
  const headEnd = scene.character.bones.Headend.getWorldPosition(new THREE.Vector3());
  const liveHeadCentre = head.clone().lerp(headEnd, .55);
  const sensor = scene.system.debugSensors()[0].colliders.find(c => c.key === 'head');
  const centre = new THREE.Vector3(...sensor.centre);
  assert.ok(centre.distanceTo(liveHeadCentre) < .03,
    `sensor at ${centre.toArray()} vs live head ${liveHeadCentre.toArray()}`);
  assert.ok(centre.y > head.y + .15,
    'the sensor is on the head collider, not down at the neck bone origin');
  assert.ok(sensor.radius >= .115, 'sensor radius covers the head collider');

  // Standing / raised pose: the sensor follows the live bone world positions.
  scene.character.actor.position.y += .25;
  scene.character.actor.updateMatrixWorld(true);
  const raised = new THREE.Vector3(...scene.system.debugSensors()[0].colliders
    .find(c => c.key === 'head').centre);
  assert.ok(Math.abs(raised.y - centre.y - .25) < .03,
    `sensor follows pose change (moved ${(raised.y - centre.y).toFixed(3)} m)`);
  scene.system.dispose();
});

test('a light strawberry grazing the seated head registers an ImpactEvent', () => {
  const prop = makeProp('park-strawberry-00', 'strawberry', .008, [.0215, .01, .0234]);
  const scene = makeScene(prop);
  for (let i = 0; i < 12; i++) scene.frame();
  // Same construction as the QA hit matrix: aim 0.15 m above the Head bone.
  launch(scene, { id: prop.id, speed: 6, bone: 'Head', aim: [0, .15, 0], dist: .35 });
  for (let i = 0; i < 90; i++) scene.frame();
  const impacts = scene.system.impacts;
  assert.equal(impacts.length, 1, `expected one hit, got ${impacts.length}`);
  assert.equal(impacts[0].region, 'head');
  assert.equal(impacts[0].objectId, 'park-strawberry-00');
  scene.system.dispose();
});

test('high-speed misses are swept: papaya head 8 and strawberry chest 14 register once', () => {
  for (const entry of [
    { prop: makeProp('park-papaya', 'papaya', .16, [.047, .020755, .047]), speed: 8,
      bone: 'Head', aim: [0, .17, 0], dist: .35, region: 'head' },
    { prop: makeProp('park-strawberry-00', 'strawberry', .008, [.0215, .01, .0234]), speed: 14,
      bone: 'Chest', aim: [0, 0, 0], dist: .35, region: 'torso' }
  ]) {
    const scene = makeScene(entry.prop);
    for (let i = 0; i < 12; i++) scene.frame();
    launch(scene, entry);
    for (let i = 0; i < 90; i++) scene.frame();
    const impacts = scene.system.impacts;
    assert.equal(impacts.length, 1,
      `${entry.prop.id} at ${entry.speed} m/s: expected 1 hit, got ${impacts.length}`);
    assert.equal(impacts[0].region, entry.region);
    scene.system.dispose();
  }
});

test('one ImpactEvent per throw while the prop rests on the body, re-throw registers again', () => {
  const prop = makeProp('poop', 'poop', .05, [.045, .035, .045], 'cloth');
  const scene = makeScene(prop);
  for (let i = 0; i < 12; i++) scene.frame();
  launch(scene, { id: prop.id, speed: 4, bone: 'Chest', aim: [0, 0, 0], dist: .35 });
  for (let i = 0; i < 90; i++) scene.frame();
  assert.equal(scene.system.impacts.length, 1, 'the throw emits exactly one hit');
  assert.equal(scene.system.impacts[0].objectKind, 'poop');

  // Keep the prop pressed/resting on the chest for two seconds: repeated
  // physical contacts may continue but must not emit new ImpactEvents.
  const chest = scene.character.bones.Chest.getWorldPosition(new THREE.Vector3());
  for (let i = 0; i < 120; i++) {
    if (i % 20 === 0) {
      prop.body.position.set(chest.x, chest.y + .12, chest.z);
      prop.body.velocity.set(0, -1.2, 0);
      prop.body.wakeUp();
    }
    scene.frame();
  }
  assert.equal(scene.system.impacts.length, 1, 'resting/bouncing on the body does not duplicate');

  // A genuine new throw (a new release stamp) registers again.
  launch(scene, { id: prop.id, speed: 4, bone: 'Chest', aim: [0, 0, 0], dist: .35 });
  for (let i = 0; i < 90; i++) scene.frame();
  assert.equal(scene.system.impacts.length, 2, 're-throw emits a new event');
  assert.ok(scene.system.impacts[1].t > scene.system.impacts[0].t);
  scene.system.dispose();
});
