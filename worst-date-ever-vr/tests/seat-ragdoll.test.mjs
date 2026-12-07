import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import { createSeatPose, cushionTop } from '../src/date/seat-ik.js';

// Regression: seated characters must never ragdoll from their own chair.
//
// A seated actor's ragdoll bodies (thighs/pelvis) sit just inside the seat pad.
// The muscle controller pulls them to the seated reference while the pad's
// collider pushes them back out; that fight used to trip the instability →
// ragdoll threshold on the sit transition. The broadphase filter now skips the
// actor↔chair pair while it is seated and settled, and re-enables it the
// moment the actor ragdolls so a knocked-over body still lands on the chair.

function makeSeatedSkeleton() {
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
  createSeatPose(THREE, actor, bones, { seatTop: cushionTop }).apply(1);
  actor.updateMatrixWorld(true);
  return { actor, bones };
}

function chairPad(world) {
  const pad = new CANNON.Body({
    mass: 0, type: CANNON.Body.STATIC,
    position: new CANNON.Vec3(0, cushionTop - .025, 0),
    shape: new CANNON.Box(new CANNON.Vec3(.245, .025, .235))
  });
  pad.userData = { soundMaterial: 'wood', sceneProfileId: 'venue-chair', seatCollider: true };
  world.addBody(pad);
  return pad;
}

function setup() {
  const character = makeSeatedSkeleton();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const pad = chairPad(world);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [] });
  const rig = system.diagnosticRig(0);
  return { character, world, pad, system, rig };
}

test('a seated actor ignores its own chair collider while settled, and re-collides on ragdoll', () => {
  const { world, pad, system, rig } = setup();
  assert.ok(rig, 'a seated rig is created');
  assert.equal(rig.seated, true);
  const thigh = rig.byKey.get('thighL').body;
  // Settled and seated: the thigh passes through the chair instead of fighting it.
  assert.equal(world.broadphase.needBroadphaseCollision(thigh, pad), false);
  // Knocked over: collision resumes so the body can land on the chair.
  rig.setState('ragdoll');
  assert.equal(world.broadphase.needBroadphaseCollision(thigh, pad), true);
  system.dispose();
});

test('a seated character never ragdolls from its chair contact alone', () => {
  const { world, system, rig } = setup();
  const states = new Set();
  for (let i = 0; i < 600; i++) {
    system.prepare(1 / 60);
    world.step(1 / 90, 1 / 60, 4);
    system.commit(1 / 60);
    states.add(rig.state);
    if (rig.state === 'ragdoll') break;
  }
  assert.ok(!states.has('ragdoll'), 'seated rig never entered ragdoll: ' + [...states].join(','));
  assert.ok(states.has('active') || states.has('seated'), 'rig stayed settled: ' + [...states].join(','));
  for (const entry of rig.entries) {
    assert.ok(Number.isFinite(entry.body.position.y), entry.key + ' stayed finite');
  }
  system.dispose();
});

test('a thrown chair still collides with a seated actor (it is a weapon, not a seat)', () => {
  const character = makeSeatedSkeleton();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const pad = chairPad(world);
  const prop = { id: 'chair-thrown', kind: 'chair', releasedAt: 0, owner: null, broken: false, cloth: false };
  pad.userData = { ...pad.userData, prop };
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [{ body: pad, ...prop }] });
  const rig = system.diagnosticRig(0);
  const thigh = rig.byKey.get('thighL').body;
  // A released chair keeps its collider even against a seated, settled actor.
  assert.equal(world.broadphase.needBroadphaseCollision(thigh, pad), true);
  system.dispose();
});
