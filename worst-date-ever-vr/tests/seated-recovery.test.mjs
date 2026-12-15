import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createNpcPhysicalSystem } from '../src/date/npc-physical.mjs';
import { createSeatPose } from '../src/date/seat-ik.js';
import {
  createHitReactions, REACTION_TIMING, FLINCH_PLAN, flinchEnvelope, flinchGain
} from '../src/date/hit-reactions.mjs';
import {
  createSeatedRecovery, recoverySeconds, recoveryWeights, SEATED_RECOVERY
} from '../src/date/seated-recovery.mjs';

// VISUAL-QA §1/§8: the floor-seated date got up through standing GetUp clips.
// Front/side falls swept his head ~0.3 m from the player's eyes, a back fall
// sank the hips 12 cm into the grass, and both snapped into the seat in one
// frame with the X eyes still on. §9: flinches did not read at 1.38 m.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STEP = 1 / 72;
const DT = 1 / 60;
// The player sits 1.38 m in front of the date's head, eyes at the rig height.
const PLAYER = new THREE.Vector3(0, .96, 1.38);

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
  const abdomen = bone('Abdomen', hips, 0, .12, 0);
  const chest = bone('Chest', abdomen, 0, .16, 0);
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
  // The venue's base layer: root at floor height facing the player (+Z), the
  // clip (here the bind pose) sampled, the floor-sit IK lowering it.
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
  const xEyes = [];
  const recovery = createSeatedRecovery(THREE, { actor: character.actor, bones: character.bones,
    playerHead: () => PLAYER, physicsOwned: () => Boolean(system.rigFor(character)) });
  // Wired as venue.js wires the park date (seated posture).
  const machine = createHitReactions({
    now: () => t,
    ragdollState: () => {
      const rig = system.rigFor(character);
      return rig ? rig.downed ? 'downed' : rig.state : null;
    },
    posture: () => 'seated',
    onRagdoll: () => system.knockDown(character),
    onRelease: () => system.releaseKnockdown(character),
    onX: on => xEyes.push([t, on]),
    onGetUp: clip => {
      log.push(['getUp', t, clip]);
      recovery.start(system.rigFor(character)?.entries?.map(entry => entry.bone));
    }
  });
  // venue.tick order.
  const frame = () => {
    system.restoreAnimation();
    recovery.restore();
    character.animate();
    system.prepare(DT);
    world.step(STEP, DT, 3);
    recovery.sampleTarget();
    system.commit(DT);
    machine.update();
    recovery.apply(DT);
    character.actor.updateMatrixWorld(true);
    t += DT;
  };
  return { character, world, system, machine, recovery, frame, log, xEyes, time: () => t };
}

// Knock out through the machine, then push the limp rig the named way for a
// few frames (the crossed legs resist a forward fall: one impulse lands him
// on his back whatever its direction).
function knockOut(date, pushes) {
  date.system.knockDown(date.character);
  date.machine.impact({ region: 'head', severity: .9, source: 'hand', point: [0, 1, 0] });
  for (const [frames, parts] of pushes) {
    for (let i = 0; i < frames; i++) {
      const rig = date.system.rigFor(date.character);
      for (const [key, impulse] of parts) rig.applyImpulse(key, impulse);
      date.frame();
    }
  }
}

const FALLS = {
  back: [[1, [['chest', { x: 0, y: 0, z: -9 }]]]],
  front: [[20, [['head', { x: 0, y: -1, z: 3 }], ['chest', { x: 0, y: -1, z: 2 }]]]],
  side: [[1, [['chest', { x: 24, y: 4, z: 0 }], ['head', { x: 12, y: 0, z: 0 }]]]]
};

for (const [fall, impulse] of Object.entries(FALLS)) {
  test(`a ${fall} fall recovers to the cushion: above ground, clear of the player, no snaps`, () => {
    const date = makeDate();
    const { bones, actor } = date.character;
    for (let i = 0; i < 30; i++) date.frame();
    const seatedHips = bones.Hips.getWorldPosition(new THREE.Vector3());
    const seatedHead = bones.Head.getWorldPosition(new THREE.Vector3());
    knockOut(date, impulse);
    for (let i = 0; i < 60 * 8 && date.machine.state !== 'downed'; i++) date.frame();
    assert.equal(date.machine.state, 'downed', 'the body goes down');
    // The fall really went the named way (the player sits at +Z).
    const fell = bones.Head.getWorldPosition(new THREE.Vector3()).sub(seatedHead);
    if (fall === 'back') assert.ok(fell.z < -.1, `fell back (head dz ${fell.z.toFixed(2)})`);
    if (fall === 'front') assert.ok(fell.z > .1, `fell toward the player (head dz ${fell.z.toFixed(2)})`);
    if (fall === 'side') assert.ok(Math.abs(fell.x) > .1, `fell sideways (head dx ${fell.x.toFixed(2)})`);
    const deadline = date.machine.snapshot().getUpAt;
    // A re-hit while down never moves the deadline.
    date.machine.impact({ region: 'head', severity: .9, source: 'hand', point: [0, .3, 0] });
    while (date.machine.state === 'downed') date.frame();
    assert.equal(date.machine.state, 'getUp');
    assert.ok(Math.abs(date.log[0][1] - deadline) < 2 * DT, 'the get-up starts at the fixed deadline');

    const tracked = Object.entries(bones).filter(([name]) => !/end$/i.test(name) && name !== 'Middle2L' && name !== 'Middle2R');
    const previous = new Map();
    const prevRoot = new THREE.Vector3();
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    let frames = 0, lowest = Infinity, lowestHips = Infinity, nearest = Infinity, maxStep = 0, maxTurn = 0;
    while ((date.machine.state === 'getUp' || date.recovery.active) && frames < 60 * 6) {
      date.frame();
      frames++;
      for (const [name, bone] of tracked) {
        bone.getWorldPosition(p);
        bone.getWorldQuaternion(q);
        lowest = Math.min(lowest, p.y);
        const last = previous.get(name);
        if (last && frames > 1) maxTurn = Math.max(maxTurn, q.angleTo(last) * 180 / Math.PI);
        previous.set(name, q.clone());
      }
      lowestHips = Math.min(lowestHips, bones.Hips.getWorldPosition(p).y);
      nearest = Math.min(nearest, bones.Head.getWorldPosition(p).distanceTo(PLAYER));
      actor.getWorldPosition(p);
      if (frames > 1) maxStep = Math.max(maxStep, p.distanceTo(prevRoot));
      prevRoot.copy(p);
    }
    assert.ok(lowest >= 0, `no bone below the ground during the get-up (lowest ${lowest.toFixed(3)} m)`);
    assert.ok(lowestHips >= .05, `the hips never sink (lowest ${lowestHips.toFixed(3)} m)`);
    assert.ok(nearest >= SEATED_RECOVERY.clearance, `head stays ≥0.6 m from the player (${nearest.toFixed(3)} m)`);
    assert.ok(maxStep <= SEATED_RECOVERY.maxRootStep + 1e-4, `root moves ≤2 cm per tick (${(maxStep * 100).toFixed(2)} cm)`);
    assert.ok(maxTurn <= 10, `no bone turns more than 10° per tick (${maxTurn.toFixed(1)}°)`);
    assert.equal(date.recovery.active, false, 'the recovery converged and handed back');
    assert.equal(date.recovery.stats.finished, 1);
    assert.equal(date.machine.snapshot().getUpAt, deadline, 'the deadline never moved');
    // X eyes: on at the knockout, off once he is back up.
    assert.ok(date.xEyes.some(([, on]) => on), 'X eyes while knocked out');
    const off = date.xEyes.findLast(([, on]) => !on);
    assert.ok(off && off[0] >= deadline + REACTION_TIMING.getUpDuration - 2 * DT, 'X eyes clear when the recovery ends');
    assert.equal(date.xEyes.at(-1)[1], false, 'X eyes are off after the recovery');
    for (let i = 0; i < 30; i++) date.frame();
    const after = bones.Hips.getWorldPosition(new THREE.Vector3());
    assert.ok(after.distanceTo(seatedHips) < 2e-3, `back on the cushion (${(after.distanceTo(seatedHips) * 100).toFixed(2)} cm off)`);
    date.system.dispose();
  });
}

test('the player clearance clamp holds even when the straight blend would pass through the player', () => {
  // A synthetic downed pose lying face down toward a player sitting low and
  // close: without the clamp the head path passes within 0.6 m.
  const run = clearance => {
    const date = makeFloorSeatedDate();
    const player = new THREE.Vector3(0, .25, 1.15);
    const recovery = createSeatedRecovery(THREE, { actor: date.actor, bones: date.bones,
      playerHead: () => player, config: { clearance } });
    date.animate();
    // Downed: pitched forward 80° about the root, slid 0.2 m toward the player.
    const downed = () => {
      date.actor.position.set(0, .1, .2);
      date.actor.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.4);
      date.actor.updateMatrixWorld(true);
    };
    recovery.start();
    let nearest = Infinity;
    for (let i = 0; i < 60 * 4 && (recovery.active || i < 2); i++) {
      recovery.restore();
      date.animate();
      recovery.sampleTarget();
      if (i === 0) downed();   // the rig's last commit: the body is still lying there
      recovery.apply(DT);
      date.actor.updateMatrixWorld(true);
      nearest = Math.min(nearest, date.bones.Head.getWorldPosition(new THREE.Vector3()).distanceTo(player));
    }
    return { nearest, pushed: recovery.stats.pushed };
  };
  const free = run(0);
  const clamped = run(.6);
  assert.ok(free.nearest < .6, `fixture really passes near the player (${free.nearest.toFixed(3)} m)`);
  assert.ok(clamped.nearest >= .6 - 1e-3, `clamped path keeps 0.6 m (${clamped.nearest.toFixed(3)} m)`);
  assert.ok(clamped.pushed > 0);
});

test('the recovery fits inside the get-up window and its weights run 0 → 1', () => {
  assert.ok(recoverySeconds() < REACTION_TIMING.getUpDuration, 'recovered before the machine leaves getUp');
  const start = recoveryWeights(0), end = recoveryWeights(recoverySeconds());
  for (const key of Object.keys(start)) {
    assert.equal(start[key], 0, key);
    assert.equal(end[key], 1, key);
  }
  // The legs turn with the root: lagging legs would swing through the grass.
  for (let t = 0; t <= recoverySeconds(); t += .05)
    assert.ok(Math.abs(recoveryWeights(t).legs - recoveryWeights(t).root) < .05, `legs follow the root at ${t.toFixed(2)} s`);
});

test('a physics rig taking the body back (re-hit during the get-up) cancels the recovery', () => {
  const date = makeFloorSeatedDate();
  let owned = false;
  const recovery = createSeatedRecovery(THREE, { actor: date.actor, bones: date.bones, physicsOwned: () => owned });
  date.animate();
  recovery.start();
  owned = true;                // the knockdown rig still exists on the start frame
  recovery.sampleTarget();
  assert.equal(recovery.apply(DT), false);
  assert.equal(recovery.active, true, 'the start frame waits for the rig to detach');
  owned = false;
  recovery.sampleTarget();
  assert.equal(recovery.apply(DT), true);
  owned = true;                // a new rig: re-hit
  assert.equal(recovery.apply(DT), false);
  assert.equal(recovery.active, false);
  assert.equal(recovery.stats.cancelled, 1);
});

test('stopping the machine clears the X eyes', () => {
  let x = null;
  let t = 0;
  let rig = null;
  const machine = createHitReactions({ now: () => t, ragdollState: () => rig, onX: on => { x = on; } });
  machine.impact({ region: 'head', severity: .9, source: 'hand', point: [0, 1, 0] });
  assert.equal(x, true);
  rig = 'downed';
  machine.update();
  machine.stop();
  assert.equal(x, false);
});

// ---- localized flinch (VISUAL-QA §9) ---------------------------------------

function flinchRig() {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = bone('Hips', actor, 0, .25, 0);
  const abdomen = bone('Abdomen', hips, 0, .1, 0);
  const torso = bone('Torso', abdomen, 0, .1, 0);
  const chest = bone('Chest', torso, 0, .12, 0);
  const neck = bone('Neck', chest, 0, .2, 0);
  const head = bone('Head', neck, 0, .1, 0);
  bone('Head_end', head, 0, .2, 0);
  // Arbitrary bone-local frames (Quaternius bones are not actor-aligned).
  hips.quaternion.setFromEuler(new THREE.Euler(.3, .2, -.1));
  chest.quaternion.setFromEuler(new THREE.Euler(-.4, .1, .2));
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = bone('Shoulder' + side, chest, sign * .1, .15, 0);
    const upper = bone('UpperArm' + side, shoulder, sign * .08, 0, 0);
    const lower = bone('LowerArm' + side, upper, 0, -.26, 0);
    const wrist = bone('Wrist' + side, lower, 0, -.24, 0);
    bone('Middle2' + side, wrist, 0, -.07, 0);
    const thigh = bone('UpperLeg' + side, hips, sign * .09, -.05, 0);
    const shin = bone('LowerLeg' + side, thigh, 0, -.4, .1);
    const foot = bone('Foot' + side, shin, 0, -.38, 0);
    bone('Toe' + side, foot, 0, -.02, .1);
  }
  actor.rotation.y = .7;   // the date faces some yaw in the world
  actor.updateMatrixWorld(true);
  const bones = {};
  actor.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const rest = new Map();
  actor.traverse(o => { if (o.isBone) rest.set(o, o.quaternion.clone()); });
  const reset = () => { for (const [b, q] of rest) b.quaternion.copy(q); actor.updateMatrixWorld(true); };
  return { actor, bones, rest, reset };
}

const FLINCHES = [
  // region, travel (actor space), watched bone, readable peak (deg)
  ['torso', [0, 0, -1], ['Abdomen', 'Torso', 'Chest'], 'Head', 12],
  ['armL', [-1, 0, -.2], ['UpperArmL', 'LowerArmL'], 'WristL', 25],
  ['legR', [1, 0, -.3], ['UpperLegR', 'LowerLegR'], 'FootR', 15]
];

for (const [region, travel, regionBones, watch, readable] of FLINCHES) {
  test(`a ${region} hit flinches visibly from the player's seat and decays`, () => {
    let t = 0;
    const machine = createHitReactions({ now: () => t });
    const rig = flinchRig();
    machine.impact({ region, severity: .3, source: 'thrown', mass: .3, localVector: travel, point: [0, 0, 0] });
    assert.equal(machine.state, 'flinch');
    const restWatch = rig.bones[watch].getWorldPosition(new THREE.Vector3());
    let peakDeg = 0, peakMove = 0, peakAt = 0, peakDir = null;
    for (t = 0; t <= REACTION_TIMING.flinchHold + .05; t += DT) {
      rig.reset();
      machine.hitLayer({ t, bones: rig.bones, actor: rig.actor });
      rig.actor.updateMatrixWorld(true);
      const deg = Math.max(...regionBones.map(name => rig.bones[name].quaternion.angleTo(rig.rest.get(rig.bones[name])) * 180 / Math.PI));
      const moved = rig.bones[watch].getWorldPosition(new THREE.Vector3()).sub(restWatch);
      if (deg > peakDeg) { peakDeg = deg; peakAt = t; peakDir = moved.clone(); }
      peakMove = Math.max(peakMove, moved.length());
    }
    assert.ok(peakDeg >= readable, `${region} peak ${peakDeg.toFixed(1)}° ≥ ${readable}° (was 4.6° torso / 11° arm)`);
    assert.ok(peakAt < .2, `fast in (peak at ${peakAt.toFixed(2)} s)`);
    assert.ok(peakMove > .05, `${watch} visibly moves (${(peakMove * 100).toFixed(1)} cm)`);
    // The struck part moves with the blow (away from the impact), in actor space.
    const travelWorld = new THREE.Vector3(...travel).normalize().applyQuaternion(rig.actor.quaternion);
    assert.ok(peakDir.normalize().dot(travelWorld) > .3, `${watch} moves along the blow`);
    // Decayed by the end of the hold.
    rig.reset();
    machine.hitLayer({ t: REACTION_TIMING.flinchHold - .01, bones: rig.bones, actor: rig.actor });
    const late = Math.max(...regionBones.map(name => rig.bones[name].quaternion.angleTo(rig.rest.get(rig.bones[name])) * 180 / Math.PI));
    assert.ok(late < 1, `decays to ~0 by ${REACTION_TIMING.flinchHold} s (${late.toFixed(2)}°)`);
  });
}

test('flinch envelope, severity gain, and every limb hit adds an upper-body recoil', () => {
  assert.equal(flinchEnvelope(-.01), 0);
  assert.equal(flinchEnvelope(REACTION_TIMING.flinchHold), 0);
  assert.ok(flinchEnvelope(.07) > .99);
  assert.ok(flinchGain(.9) > flinchGain(.3) && flinchGain(.3) > flinchGain(0) && flinchGain(0) > 0);
  for (const [region, plan] of Object.entries(FLINCH_PLAN))
    assert.ok(plan.recoil.some(([name]) => name === 'Chest'), `${region} recoils the upper body`);
  assert.ok(REACTION_TIMING.flinchHold >= .4 && REACTION_TIMING.flinchHold <= .6);
});

test('the flinch never runs outside the flinch state (never fights the ragdoll)', () => {
  let t = 0;
  const machine = createHitReactions({ now: () => t, ragdollState: () => 'ragdoll' });
  const rig = flinchRig();
  machine.impact({ region: 'head', severity: .9, source: 'hand', point: [0, 1, 0] });
  machine.update();
  t = .1;
  machine.hitLayer({ t, bones: rig.bones, actor: rig.actor });
  for (const [bone, q] of rig.rest) assert.ok(bone.quaternion.angleTo(q) < 1e-6, bone.name);
});

// ---- glasses (VISUAL-QA §1: "glasses detach") ------------------------------

test('Roxo\'s glasses are rigidly skinned to the Head bone, so they ride the ragdoll head', async () => {
  const buffer = readFileSync(`${ROOT}/public/assets/bedroom/Characters/Roxo.glb`);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(arrayBuffer, '');
  let glasses = 0, offHead = 0;
  gltf.scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh || ![].concat(mesh.material).some(material => /oculos/i.test(material.name))) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      glasses++;
      let head = 0;
      for (let k = 0; k < 4; k++)
        if (mesh.skeleton.bones[skinIndex.getComponent(i, k)]?.name === 'Head') head += skinWeight.getComponent(i, k);
      if (head < .99) offHead++;
    }
  });
  assert.ok(glasses >= 100, `found the glasses mesh (P1_oculos) (${glasses} vertices)`);
  assert.equal(offHead, 0, 'every glasses vertex is 100% Head-weighted');
});
