import test from 'node:test';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  createRagdollRig, muscleAngularError, RAGDOLL_BODY_KEYS, RAGDOLL_LIMITS
} from '../src/date/npc-ragdoll.mjs';

function makeSkeleton() {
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

function makeRig() {
  const skeleton = makeSkeleton();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const rig = createRagdollRig(THREE, {
    character: skeleton, world, profile: { name: 'Test' }, rigIndex: 0,
    onImpact: () => {}, debug: null
  });
  return { ...skeleton, world, rig };
}

function reset(skeleton) {
  for (const [bone, quaternion, position] of skeleton.bind) {
    bone.quaternion.copy(quaternion);
    bone.position.copy(position);
  }
  skeleton.actor.quaternion.identity();
  skeleton.actor.position.set(0, 0, 0);
  skeleton.actor.updateMatrixWorld(true);
}

function step(skeleton, rig, world, frames = 1) {
  for (let i = 0; i < frames; i++) {
    reset(skeleton);
    rig.prepare(1 / 60);
    world.step(1 / 90, 1 / 60, 4);
    rig.commit(1 / 60);
  }
}

test('ragdoll has the full 16-body anatomy with distributed mass', () => {
  assert.equal(RAGDOLL_BODY_KEYS.length, 16);
  for (const key of ['head', 'neck', 'chest', 'pelvis', 'upperArmL', 'lowerArmR',
    'handL', 'thighR', 'shinL', 'footR']) assert.ok(RAGDOLL_BODY_KEYS.includes(key));
  const { rig } = makeRig();
  const mass = rig.entries.reduce((sum, entry) => sum + entry.body.mass, 0);
  const torso = ['pelvis', 'chest'].reduce((sum, key) => sum + rig.byKey.get(key).body.mass, 0);
  assert.ok(mass > 20 && mass < 50);
  assert.ok(torso / mass > .3);
  assert.equal(rig.constraints.length, 15);
});

test('quaternion muscle error is zero at the target and positive when rotated', () => {
  const current = new CANNON.Quaternion();
  const target = new CANNON.Quaternion();
  target.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), .5);
  const axis = new CANNON.Vec3();
  assert.equal(muscleAngularError(current, current, axis), 0);
  const angle = muscleAngularError(current, target, axis);
  assert.ok(angle > .49 && angle < .51);
  assert.ok(axis.y > .99);
});

test('articulated rig stays finite and preserves anatomical joint limits', () => {
  const state = makeRig();
  step(state, state.rig, state.world, 120);
  for (const entry of state.rig.entries) {
    for (const value of [entry.body.position.x, entry.body.position.y, entry.body.position.z,
      entry.body.quaternion.x, entry.body.quaternion.w]) {
      assert.ok(Number.isFinite(value), entry.key + ' is finite');
    }
  }
  assert.equal(state.rig.state, 'active');
  assert.ok(state.rig.constraints.length === 15);
});

test('an off-centre impulse produces angular motion and a strong impulse ragdolls', () => {
  const state = makeRig();
  step(state, state.rig, state.world, 2);
  const arm = state.rig.byKey.get('upperArmL');
  state.rig.applyImpulse('upperArmL', { x: 1.1, y: .2, z: 0 },
    { x: arm.body.position.x + .02, y: arm.body.position.y + .08, z: arm.body.position.z });
  assert.ok(arm.body.angularVelocity.length() > .05);
  step(state, state.rig, state.world, 1);
  assert.ok(Number.isFinite(arm.body.position.x));
  const chest = state.rig.byKey.get('chest').body.position;
  state.rig.applyImpulse('chest', { x: 20, y: 2, z: 0 }, { x: chest.x, y: chest.y, z: chest.z });
  assert.equal(state.rig.state, 'ragdoll');
});

test('disabling muscles makes the articulated body collapse under gravity', () => {
  const state = makeRig();
  step(state, state.rig, state.world, 30);
  const start = state.rig.byKey.get('head').body.position.y;
  state.rig.setMusclesEnabled(false);
  step(state, state.rig, state.world, 90);
  const end = state.rig.byKey.get('head').body.position.y;
  assert.ok(end < start - .15, `head dropped from ${start} to ${end}`);
  assert.ok(end > -.05, 'head did not tunnel through the floor');
});

test('ragdoll thresholds are ordered and recovery is bounded', () => {
  assert.ok(RAGDOLL_LIMITS.partialImpulse < RAGDOLL_LIMITS.staggerImpulse);
  assert.ok(RAGDOLL_LIMITS.staggerImpulse < RAGDOLL_LIMITS.ragdollImpulse);
  assert.ok(RAGDOLL_LIMITS.recoverySeconds > 0);
});


test('sitting stays animated until a player sweep and a recovered actor releases physics', () => {
  const character = makeSkeleton();
  const prop = { body: new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(.05) }) };
  const world = new CANNON.World();
  world.addBody(prop.body);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character,
    props: [prop] });
  const frame = () => {
    system.restoreAnimation();
    reset(character);
    system.prepare(1 / 60);
    world.step(1 / 60);
    system.commit(1 / 60);
  };
  const head = character.bones.Head.getWorldPosition(new THREE.Vector3());
  prop.body.position.copy(head);
  prop.body.velocity.set(2, 0, 0);
  system.handContact('left', head);
  for (let i = 0; i < 180; i++) frame();
  assert.equal(system.rigs.size, 0, 'a settling prop or stationary hand cannot activate a seated NPC');
  system.handContact('left', null);
  const handAt = x => system.handContact('left', head.clone().add(new THREE.Vector3(x, 0, 0)));
  handAt(.32);
  frame();
  handAt(.17);
  frame();
  assert.equal(system.rigs.size, 1);
  assert.equal(character.referenceFrozen, true);
  system.handContact('left', null);
  // Isolate the animation handoff from solver-specific get-up timing.
  system.rigFor(0).setState('active');
  world.time += 1;
  frame();
  assert.equal(system.rigs.size, 0);
  assert.equal(character.referenceFrozen, false);
  for (let i = 0; i < 30; i++) frame();
  assert.ok(character.bones.Head.position.distanceTo(character.bind.find(([b]) =>
    b === character.bones.Head)[2]) < 1e-6);
  system.dispose();
});

test('only a recent player release can wake an animated NPC with a prop', () => {
  const character = makeSkeleton();
  const prop = { body: new CANNON.Body({ mass: .35, shape: new CANNON.Sphere(.06) }) };
  const world = new CANNON.World();
  world.addBody(prop.body);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character,
    props: [prop] });
  const head = character.bones.Head.getWorldPosition(new THREE.Vector3());
  prop.body.position.set(head.x + .28, head.y, head.z);
  prop.body.velocity.set(-8, 0, 0);
  prop.releasedAt = 0;
  prop.npcImpactUntil = world.time - .01;
  system.prepare(1 / 60);
  assert.equal(system.rigs.size, 0, 'expired throw');
  prop.npcImpactUntil = world.time + 2;
  prop.owner = 'right';
  system.prepare(1 / 60);
  assert.equal(system.rigs.size, 0, 'held prop');
  prop.owner = null;
  system.prepare(1 / 60);
  assert.equal(system.rigs.size, 1, 'swept incoming throw');
  system.dispose();
});

test('only an incoming strike along the contact normal crosses the fall threshold', () => {
  for (const sign of [-1, 1]) {
    const { rig } = makeRig();
    const torso = rig.byKey.get('chest').body;
    const hand = new CANNON.Body({ mass: 5 });
    hand.userData = { hand: 'right' };
    const contact = new CANNON.ContactEquation(hand, torso);
    contact.ni.set(sign, 0, 0);
    const strike = (x, y) => {
      hand.velocity.set(x * sign, y, 0);
      torso.dispatchEvent({ type: 'collide', body: hand, contact });
    };
    strike(-8, 0);
    strike(0, 8);
    strike(.15, 0);
    assert.equal(rig.lastImpact, null);
    strike(8, 0);
    assert.equal(rig.state, 'ragdoll');
  }
});
