import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import { createSeatPose } from '../src/date/seat-ik.js';
import { createHitReactions, REACTION_TIMING } from '../src/date/hit-reactions.mjs';
import { RAGDOLL_LIMITS } from '../src/date/npc-ragdoll.mjs';

// QA run 2, D1: a ragdoll-class hit on the floor-seated park date must be a
// real knockdown. The body goes down and stays down for the machine's fixed
// hold, re-hits never move the deadline, the machine (not the rig) releases
// the body at the get-up, and once the get-up has blended out the date sits
// in exactly the cross-legged seat it started from. The old wiring
// (setState → diagnostic rig, self-recovery) left it 12–14 cm low.

const STEP = 1 / 72;
const DT = 1 / 60;

function makeFloorSeatedDate() {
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
  actor.userData.activity = 'seated-floor';
  const bones = {};
  actor.traverse(o => { if (o.isBone) bones[o.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = o; });
  const bind = [];
  actor.traverse(o => { if (o.isBone) bind.push([o, o.quaternion.clone(), o.position.clone()]); });
  const seat = createSeatPose(THREE, actor, bones, { seatTop: .02, floorSeat: true });
  // The venue's base layer: the root is placed at floor height, the clip is
  // sampled (here: the bind pose) and the floor-sit IK lowers it onto the seat.
  const animate = () => {
    for (const [b, q, p] of bind) { b.quaternion.copy(q); b.position.copy(p); }
    actor.quaternion.identity();
    actor.position.set(0, 0, 0);
    actor.updateMatrixWorld(true);
    seat.apply(1);
    actor.updateMatrixWorld(true);
  };
  return { actor, bones, animate };
}

function makeDate() {
  const character = makeFloorSeatedDate();
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = 16;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const system = createNpcPhysicalSystem(THREE, { world, actors: [character], date: character, props: [] });
  let t = 0;
  const log = [];
  // Wired exactly as venue.js wires the park date.
  const machine = createHitReactions({
    now: () => t,
    ragdollState: () => {
      const rig = system.rigFor(character);
      return rig ? rig.downed ? 'downed' : rig.state : null;
    },
    onRagdoll: () => system.knockDown(character),
    onRelease: () => { log.push(['release', t]); system.releaseKnockdown(character); },
    onGetUp: clip => log.push(['getUp', t, clip]),
    onDowned: () => log.push(['downed', t])
  });
  // venue.tick order: restoreAnimation → base layer → prepare → step → commit → machine.
  const frame = () => {
    system.restoreAnimation();
    character.animate();
    system.prepare(DT);
    world.step(STEP, DT, 3);
    system.commit(DT);
    machine.update();
    t += DT;
  };
  const hips = () => character.bones.Hips.getWorldPosition(new THREE.Vector3());
  return { character, world, system, machine, frame, hips, log, time: () => t };
}

function knockOut(date) {
  // A hard hand slap to the head: the rig wakes and takes the impulse, the
  // impact event classifies as a ragdoll (head, severity .8).
  date.system.knockDown(date.character);
  date.system.rigFor(date.character).applyImpulse('head', { x: 0, y: 0, z: -6 });
  date.machine.impact({ region: 'head', severity: .8, source: 'hand', point: [0, 1, 0] });
}

test('a strong head hit on the seated date is a held knockdown that ends in the exact seat', () => {
  const date = makeDate();
  for (let i = 0; i < 30; i++) date.frame();
  const seated = date.hips();
  knockOut(date);
  const rig = date.system.rigFor(date.character);
  assert.equal(rig.diagnostic, undefined, 'the knockdown is not a diagnostic rig');

  const seen = new Set();
  let downedAt = null;
  let lowest = Infinity;
  for (let i = 0; i < 60 * 20 && date.machine.state !== 'animated'; i++) {
    date.frame();
    const current = date.system.rigFor(date.character);
    if (current) seen.add(current.state);
    if (downedAt == null && date.machine.state === 'downed') downedAt = date.time();
    if (date.machine.state === 'downed') {
      assert.ok(current && current.state === 'ragdoll' && current.held,
        'while the machine says downed, the body is held on the floor');
      lowest = Math.min(lowest, date.hips().y);
    }
  }
  assert.ok(!seen.has('recovery') && !seen.has('seated'), `no self-recovery (saw ${[...seen]})`);
  assert.ok(downedAt != null && downedAt <= RAGDOLL_LIMITS.knockdownSeconds + .6,
    `the body settles down within the knockdown window (downed at ${downedAt})`);
  const getUp = date.log.find(([kind]) => kind === 'getUp');
  const release = date.log.find(([kind]) => kind === 'release');
  assert.ok(getUp, 'the get-up clip is requested');
  assert.match(getUp[2], /^GetUp_From_(Back|Front)$/);
  assert.ok(release && release[1] === getUp[1], 'the machine releases the body as the get-up starts');
  assert.ok(Math.abs(getUp[1] - downedAt - REACTION_TIMING.getUpDelay) < 2 * DT,
    'the body stays down for the fixed hold');
  assert.equal(date.machine.state, 'animated');
  // Let the 0.4 s pose blend finish.
  for (let i = 0; i < 40; i++) date.frame();
  assert.equal(date.system.rigs.size, 0, 'the rig handed the pose back');
  const after = date.hips();
  assert.ok(after.distanceTo(seated) < 1e-3,
    `the date sits exactly where it sat (moved ${(after.distanceTo(seated) * 100).toFixed(2)} cm)`);
  date.system.dispose();
});

test('a re-hit while the date is down moves the body but never the deadline or the hold', () => {
  const date = makeDate();
  for (let i = 0; i < 30; i++) date.frame();
  knockOut(date);
  for (let i = 0; i < 60 * 6 && date.machine.state !== 'downed'; i++) date.frame();
  assert.equal(date.machine.state, 'downed');
  const deadline = date.machine.snapshot().getUpAt;
  const rig = date.system.rigFor(date.character);
  const before = rig.byKey.get('chest').body.position.clone();
  // Re-hit through the physics path (wakes the body) and the machine path.
  rig.applyImpulse('chest', { x: 9, y: 2, z: 0 });
  date.machine.impact({ region: 'head', severity: .9, source: 'hand', point: [0, .3, 0] });
  for (let i = 0; i < 20; i++) date.frame();
  const moved = rig.byKey.get('chest').body.position.vsub(before).length();
  assert.ok(moved > .01, `the re-hit still moves the body (${moved.toFixed(3)} m)`);
  assert.equal(date.machine.snapshot().getUpAt, deadline, 'the deadline never moves');
  assert.equal(date.machine.state, 'downed');
  assert.equal(rig.state, 'ragdoll', 'a re-hit never lets the rig self-recover');
  assert.equal(rig.held, true);
  date.system.dispose();
});
