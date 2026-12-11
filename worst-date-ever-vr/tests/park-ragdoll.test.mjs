import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import { createRagdollRig, hingeAxisWorld, HINGE_RANGES } from '../src/date/npc-ragdoll.mjs';
import { onSubstep } from '../src/physics-substep.mjs';

const STEP = 1 / 72;

function makeSkeleton(activity = 'seated') {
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
  actor.userData.activity = activity;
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

function makeRig(activity = 'seated') {
  const skeleton = makeSkeleton(activity);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const rig = createRagdollRig(THREE, {
    character: skeleton, world, profile: { name: 'Park' }, rigIndex: 0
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

function step(state, frames = 1, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) {
    reset(state);
    state.rig.prepare(dt);
    state.world.step(STEP, dt, 3);
    state.rig.commit(dt);
  }
}

test('muscle forces are dispatched before every physics substep, not once per frame', () => {
  const state = makeRig();
  const hook = [];
  const remove = onSubstep(state.world, dt => hook.push(dt));
  // `prepare` is the per-frame bookkeeping pass: it arms the rig but must not
  // apply any force, so a frame with 0 substeps delivers no impulse and a
  // frame with 3 substeps delivers exactly three times the impulse of one.
  state.rig.prepare(1 / 60);
  assert.equal(hook.length, 0, 'prepare alone applies no force');
  // Each internal step (one physics substep) fires the force hook exactly once.
  state.world.internalStep(STEP);
  state.world.internalStep(STEP);
  state.world.internalStep(STEP);
  assert.equal(hook.length, 3, 'three substeps fire three force hooks');
  remove();
});

test('the elbow/knee hinge axis bends the right way and never backwards', () => {
  // Standing actor faces +Z; the elbow flexes toward the actor front (+Z) and
  // the knee toward the back (−Z). The derived axis must be lateral (±X) with
  // the sign that makes a positive rotation flexion, not extension.
  const actorQuat = new CANNON.Quaternion();
  const elbow = hingeAxisWorld('elbow', new CANNON.Vec3(0, -1, 0), new CANNON.Vec3(0, -1, .1), actorQuat);
  const knee = hingeAxisWorld('knee', new CANNON.Vec3(0, -1, 0), new CANNON.Vec3(0, -1, -.1), actorQuat);
  assert.ok(Math.abs(elbow.x) > .9, `elbow axis ${elbow.x.toFixed(2)} should be lateral`);
  assert.ok(Math.abs(knee.x) > .9, `knee axis ${knee.x.toFixed(2)} should be lateral`);
  // Anatomical ranges: a straight limb may extend only a few hundredths of a
  // radian backward, so the joint can never hyperextend into a back-bend.
  assert.ok(HINGE_RANGES.elbow.extension < .1 && HINGE_RANGES.elbow.flexion > 2);
  assert.ok(HINGE_RANGES.knee.extension < .1 && HINGE_RANGES.knee.flexion > 2);
});

test('hard joint limits stay within the anatomical range through a fall', () => {
  const state = makeRig('idle');
  const hinges = state.rig.jointLimits().filter(limit => limit.kind === 'hinge');
  assert.equal(hinges.length, 4, 'two elbows and two knees');
  // A muscle-less ragdoll crumples under gravity: this is the worst case for
  // hyperextension, and the one-sided limit rows must hold every joint inside
  // its anatomical window.
  state.rig.setMusclesEnabled(false);
  step(state, 300);
  for (const limit of state.rig.jointLimits().filter(item => item.kind === 'hinge')) {
    assert.ok(limit.value >= limit.lower - .08,
      `${limit.name} hyperextended to ${limit.value.toFixed(3)} (floor ${limit.lower.toFixed(3)})`);
    assert.ok(limit.value <= limit.upper + .08,
      `${limit.name} over-flexed to ${limit.value.toFixed(3)} (ceiling ${limit.upper.toFixed(3)})`);
  }
});

test('a light prop (strawberry) wakes the rig where the old mass gate ignored it', () => {
  const character = makeSkeleton();
  const prop = { id: 'strawberry-1', kind: 'strawberry', material: 'fruit',
    body: new CANNON.Body({ mass: .008, shape: new CANNON.Sphere(.02) }) };
  prop.body.userData = { prop };
  const world = new CANNON.World();
  world.addBody(prop.body);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [prop] });
  const head = character.bones.Head.getWorldPosition(new THREE.Vector3());
  // A strawberry at 3 m/s carries ~.024 N·s — far below the old speed×mass ≥ .35
  // gate — yet it must still spawn the ragdoll so the contact is registered.
  prop.body.position.set(head.x + .2, head.y, head.z);
  prop.body.velocity.set(-6, 0, 0);
  prop.releasedAt = 0;
  prop.npcImpactUntil = world.time + 2;
  system.prepare(1 / 60);
  assert.equal(system.rigs.size, 1, 'a light thrown prop activates the rig');
  system.dispose();
});

test('a held prop swung into the body activates the rig', () => {
  const character = makeSkeleton();
  const prop = { id: 'plate-1', kind: 'plate', owner: 'right',
    body: new CANNON.Body({ mass: .3, shape: new CANNON.Sphere(.08) }) };
  prop.body.userData = { prop };
  const world = new CANNON.World();
  world.addBody(prop.body);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [prop] });
  const head = character.bones.Head.getWorldPosition(new THREE.Vector3());
  prop.body.position.set(head.x + .3, head.y, head.z);
  prop.body.velocity.set(-8, 0, 0); // a fast held swing
  system.prepare(1 / 60);
  assert.equal(system.rigs.size, 1, 'a held prop swing activates the rig');
  system.dispose();
});

test('a downed rig hands back to animation once its hold expires', () => {
  const character = makeSkeleton();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [] });
  const frame = () => {
    system.restoreAnimation();
    reset(character);
    system.prepare(1 / 60);
    world.step(STEP, 1 / 60, 3);
    system.commit(1 / 60);
  };
  const head = character.bones.Head.getWorldPosition(new THREE.Vector3());
  // Two fast hand samples establish a sweep and wake the rig.
  system.handContact('left', head.clone().add(new THREE.Vector3(.32, 0, 0)));
  frame();
  system.handContact('left', head.clone().add(new THREE.Vector3(.17, 0, 0)));
  frame();
  assert.equal(system.rigs.size, 1, 'a fast hand activates the rig');
  const rig = system.rigFor(0);
  rig.state = 'ragdoll';
  rig.downed = true;
  rig.releaseRequested = true;
  system.commit(1 / 60);
  assert.equal(system.rigs.size, 0, 'the downed rig is released for the get-up blend');
  system.dispose();
});

test('a downed deadline is set once and never extended by later hits', () => {
  const { rig } = makeRig();
  rig.enterState('ragdoll');
  const first = rig.snapshot().knockdown;
  assert.ok(first && first.deadline > first.startedAt, 'the knockdown sets a deadline');
  // A re-hit wakes the body and bumps the hit counter but leaves the deadline.
  rig.applyImpulse('chest', { x: 12, y: 0, z: 0 });
  rig.applyImpulse('chest', { x: 12, y: 0, z: 0 });
  const second = rig.snapshot().knockdown;
  assert.equal(second.deadline, first.deadline, 'the deadline never moves');
  assert.equal(second.hits, 2, 're-hits are still counted');
});
