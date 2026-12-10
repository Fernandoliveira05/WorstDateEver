import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem, handDriveLimit, handNearSensor } from '../src/date/npc-physical.mjs';
import { impactSpeed } from '../src/date/npc-ragdoll.mjs';

function seatedSkeleton() {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const hips = bone('Hips', actor, 0, .95, 0);
  const chest = bone('Chest', hips, 0, .28, 0);
  const neck = bone('Neck', chest, 0, .22, 0);
  const head = bone('Head', neck, 0, .13, 0);
  bone('Head_end', head, 0, .15, 0);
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
  actor.userData.activity = 'seated';
  const bones = {};
  actor.traverse(object => {
    if (object.isBone) bones[object.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = object;
  });
  const bind = [];
  actor.traverse(object => {
    if (object.isBone) bind.push([object, object.quaternion.clone(), object.position.clone()]);
  });
  return { actor, bones, bind };
}

test('a hand proxy is driven no faster than the tracked hand moves', () => {
  assert.equal(handDriveLimit(0), .8);
  assert.equal(handDriveLimit(.07), .8);
  assert.ok(Math.abs(handDriveLimit(4) - 6.4) < 1e-9);
  assert.equal(handDriveLimit(20), 9);
  assert.equal(handDriveLimit(NaN), .8);
});

test('a hand strike is never classified faster than the real hand', () => {
  // Proxy pushed out of a limb and snapping back: 3 m/s relative, hand still.
  assert.equal(impactSpeed(3, { hand: 'right', trackedSpeed: .07 }), .07);
  assert.equal(impactSpeed(3, { hand: 'right', trackedSpeed: 5 }), 3);
  // Props and untracked bodies keep the solver's closing speed.
  assert.equal(impactSpeed(3, { prop: {} }), 3);
  assert.equal(impactSpeed(3, { hand: 'right' }), 3);
});

test('the keep-alive zone is wider than the activation contact', () => {
  const centre = new THREE.Vector3();
  assert.ok(handNearSensor(new THREE.Vector3(.2 + .068 + .08, 0, 0), centre, .2));
  assert.ok(!handNearSensor(new THREE.Vector3(.2 + .068 + .1, 0, 0), centre, .2));
});

function holdHand(offsetFrom, offset) {
  const character = seatedSkeleton();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const social = [];
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character,
    onSocial: kind => social.push(kind) });
  const rest = character.bones[offsetFrom].getWorldPosition(new THREE.Vector3()).add(offset);
  let seed = 3;
  const tremor = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - .5) * .002;
  let creates = 0, rigged = false;
  for (let frame = 0; frame < 72 * 5; frame++) {
    system.restoreAnimation();
    for (const [bone, quaternion, position] of character.bind) {
      bone.quaternion.copy(quaternion);
      bone.position.copy(position);
    }
    character.actor.position.set(0, 0, 0);
    character.actor.quaternion.identity();
    character.actor.updateMatrixWorld(true);
    system.handContact('right', rest.clone().add(new THREE.Vector3(tremor(), tremor(), tremor())), 1 / 72);
    system.prepare(1 / 72);
    world.step(1 / 72, 1 / 72, 3);
    system.commit(1 / 72);
    if (!rigged && system.rigs.size) creates++;
    rigged = system.rigs.size > 0;
  }
  const strikes = system.events.filter(event => event.kind !== 'tap');
  system.handContact('right', null);
  system.dispose();
  return { creates, strikes, social };
}

test('a hand hovering at the edge of the contact zone keeps one rig instead of churning', () => {
  // Inside the chest sensor's reach but clear of the chest body: the rig was
  // created, released 0.35 s later for lack of contact, and created again,
  // about three times a second.
  const { creates, strikes } = holdHand('Chest', new THREE.Vector3(0, .05, .22));
  assert.ok(creates <= 1, `rig created ${creates} times in 5 s`);
  assert.equal(strikes.length, 0);
});

test('a hand resting on a shoulder registers no strikes', () => {
  const { creates, strikes, social } = holdHand('UpperArmL', new THREE.Vector3(.1, .04, 0));
  assert.ok(creates <= 1, `rig created ${creates} times in 5 s`);
  assert.equal(strikes.length, 0, `still hand registered ${strikes.map(event => event.kind)}`);
  assert.ok(!social.includes('impact_hard'));
});
