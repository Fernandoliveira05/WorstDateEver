import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';

// Production GLB skeletons roll every limb bone about its own long axis
// (Blender bone roll). The roll does not move anything, but it gives each
// bone, and so each rigid body, a different local frame. cannon-es derives a
// cone-twist joint's twist reference from `axis.tangents()` in each body's
// local frame, so with unrelated frames the bind pose itself read as a twist
// violation and the first solver step spun the limbs at ~100 rad/s: the
// twitch a player saw every time a hand brought a rig to life.
function rolledSkeleton(roll) {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, z, spin = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    // Children sit on the local Y axis, so a Y roll changes only the frame.
    b.rotateY(spin);
    parent?.add(b);
    return b;
  };
  const hips = bone('Hips', actor, 0, .95, 0);
  const chest = bone('Chest', hips, 0, .28, 0);
  const neck = bone('Neck', chest, 0, .22, 0, roll * .7);
  const head = bone('Head', neck, 0, .13, 0);
  bone('Head_end', head, 0, .15, 0);
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = bone('Shoulder.' + side, chest, sign * .13, .17, 0);
    const upper = bone('UpperArm.' + side, shoulder, sign * .07, 0, 0, sign * roll);
    const lower = bone('LowerArm.' + side, upper, 0, -.26, 0, -sign * roll * .8);
    const wrist = bone('Wrist.' + side, lower, 0, -.24, 0, sign * roll * .5);
    bone('Middle2.' + side, wrist, 0, -.07, 0);
    const thigh = bone('UpperLeg.' + side, hips, sign * .09, -.06, 0, sign * roll * 1.2);
    const shin = bone('LowerLeg.' + side, thigh, 0, -.40, 0, -sign * roll);
    const foot = bone('Foot.' + side, shin, 0, -.38, 0);
    bone('Foot.' + side + '_end', foot, 0, .02, .10);
  }
  actor.updateMatrixWorld(true);
  actor.userData.activity = 'standing';
  const bones = {};
  actor.traverse(object => {
    if (object.isBone) bones[object.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = object;
  });
  return { actor, bones };
}

function createRig(roll) {
  const character = rolledSkeleton(roll);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character });
  return system.diagnosticRig(0);
}

function firstStepSpin(roll) {
  const character = rolledSkeleton(roll);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  // The production path: the NPC system installs the self-collision filter.
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character });
  const rig = system.diagnosticRig(0);
  system.prepare(1 / 72);
  world.step(1 / 72);
  system.commit(1 / 72);
  const spins = Object.fromEntries(rig.entries.map(entry => [entry.key, entry.body.angularVelocity.length()]));
  return { rig, spins, spin: Math.max(...Object.values(spins)) };
}

test('a rig created in its bind pose does not move on the first step, whatever the bone roll', () => {
  for (const roll of [0, .9, 1.6, 2.6]) {
    const { spin, spins } = firstStepSpin(roll);
    assert.ok(spin < 1.5, `roll ${roll}: first-step angular speed ${spin.toFixed(1)} rad/s ` +
      JSON.stringify(spins, (key, value) => typeof value === 'number' ? +value.toFixed(1) : value));
  }
});

test('collision shapes still follow their bones when bodies share the actor frame', () => {
  const rig = createRig(1.6);
  for (const entry of rig.entries) {
    if (entry.spec.kind !== 'cylinder') continue;
    // The cylinder's long axis (shape Y) must lie along the bone.
    const shapeAxis = entry.body.quaternion.mult(entry.body.shapeOrientations[0]).vmult(new CANNON.Vec3(0, 1, 0));
    const start = entry.bone.getWorldPosition(new THREE.Vector3());
    const end = entry.childBone.getWorldPosition(new THREE.Vector3());
    const along = end.sub(start).normalize();
    const dot = shapeAxis.x * along.x + shapeAxis.y * along.y + shapeAxis.z * along.z;
    assert.ok(Math.abs(dot) > .99, entry.key + " " + dot.toFixed(3));
  }
});

test('taking over a pose leaves every bone where the animation had it', () => {
  // Rig creation must be invisible: the solver starts from the animated pose,
  // so after one undisturbed step each physics-driven bone is still on its
  // animated joint. The skeleton sync used to drop cannon-es's return value
  // and park each bone at its body's centre (head +20 cm on a real rig).
  for (const roll of [0, 1.6]) {
    const character = rolledSkeleton(roll);
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    world.solver.iterations = 16;
    const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    world.addBody(ground);
    const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character });
    const animated = new Map();
    character.actor.traverse(node => {
      if (node.isBone) animated.set(node, [node.getWorldPosition(new THREE.Vector3()),
        node.getWorldQuaternion(new THREE.Quaternion())]);
    });
    const rig = system.diagnosticRig(0);
    system.prepare(1 / 72);
    world.step(1 / 72);
    system.commit(1 / 72);
    character.actor.updateMatrixWorld(true);
    for (const entry of rig.entries) {
      const [position, rotation] = animated.get(entry.bone);
      const now = entry.bone.getWorldPosition(new THREE.Vector3());
      const turn = entry.bone.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation);
      assert.ok(now.distanceTo(position) < .01, `roll ${roll} ${entry.key} moved ${now.distanceTo(position).toFixed(3)} m`);
      assert.ok(turn < .05, `roll ${roll} ${entry.key} turned ${turn.toFixed(3)} rad`);
    }
  }
});
