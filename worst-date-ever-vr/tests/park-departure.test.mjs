// The park date's departure: he stands up from the floor cushion on Roxo's
// authored Stand_Up_From_Floor (no procedural float), turns away on
// Stand_Disgust_Leave after the dog-poop sequence, then walks off; the end
// screen and the `completed` deadline wait for him (departure-timeline.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  departurePlan, departureStage, exitProgress, endFadeProgress, parkExitRoute,
  STAND_UP_CLIP, LEAVE_TURN_CLIP, SIT_DOWN_CLIP, STAND_UP_CLIP_S, LEAVE_TURN_S, STAND_UP_CUT_S,
  STAND_UP_SHIFT, TURN_SHIFT, LEGACY_STAND_S, LEGACY_CUE_S, LEGACY_END_FADE_S, LEGACY_ENDING_S
} from '../src/date/departure-timeline.mjs';
import { extractRootMotion } from '../src/date/root-motion.mjs';
import { createFloorDeparture } from '../src/date/floor-departure.mjs';
import { createSeatPose } from '../src/date/seat-ik.js';
import { createActionController } from '../src/date/action-controller.mjs';
import { createDateDirector } from '../src/date/director.mjs';
import { buildImpactEvent } from '../src/date/impact-event.mjs';

const ROOT = new URL('..', import.meta.url);
const content = name => JSON.parse(readFileSync(new URL('content/shared/' + name + '.json', ROOT)));
const layout = content('park-layout');
const SEAT = { x: layout.seats.date.position[0], z: layout.seats.date.position[2], yaw: 0 };
const PLAYER = layout.seats.player.position;
// Almofada_Caio (park-scenery.glb, measured): flat top 0.159 m out to 0.19 m
// from the centre, rounded down to the blanket at 0.29 m.
const CUSHION_TOP = layout.seats.date.position[1];
const cushionProfile = d => d <= .19 ? CUSHION_TOP : d <= .21 ? .145 : d <= .26 ? .112 : d <= .29 ? .084 : 0;
const cushionHeight = (x, z) => Math.min(cushionProfile(Math.abs(x - SEAT.x)), cushionProfile(Math.abs(z - SEAT.z)));

let roxoPromise;
function loadRoxo() {
  roxoPromise ??= (async () => {
    const bytes = readFileSync(new URL('public/assets/bedroom/Characters/Roxo.glb', ROOT));
    return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  })();
  return roxoPromise;
}
const clipNamed = (animations, name) => animations.find(clip => clip.name.split('|').at(-1) === name);

/** A fresh Roxo rig (cloned skeleton) on an actor at the seat. */
async function makeRoxo() {
  const gltf = await loadRoxo();
  const { clone } = await import('three/addons/utils/SkeletonUtils.js');
  const scene = clone(gltf.scene);
  const actor = new THREE.Group();
  actor.add(scene);
  const mixer = new THREE.AnimationMixer(scene);
  const bones = {};
  scene.traverse(node => { if (node.isBone) bones[node.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = node; });
  const feet = [];
  scene.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = node.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      let best = 0, bone = 0;
      for (let k = 0; k < 4; k++) if (skinWeight.getComponent(i, k) > best) {
        best = skinWeight.getComponent(i, k);
        bone = skinIndex.getComponent(i, k);
      }
      // Every 3rd foot vertex is plenty for the lowest point.
      if (/^(Foot|Toe)[LR]$/.test(node.skeleton.bones[bone].name) && i % 3 === 0) feet.push([node, i]);
    }
  });
  const point = new THREE.Vector3();
  const footPoints = () => {
    actor.updateMatrixWorld(true);
    return feet.map(([mesh, i]) => mesh.getVertexPosition(i, point.clone()).applyMatrix4(mesh.matrixWorld));
  };
  return { gltf, scene, actor, mixer, bones, footPoints };
}

/**
 * Seated (Idle + floor seat IK, as the venue draws him), then the departure
 * through the driver at 60 Hz; walk handoff as updateActor does it.
 */
async function simulateDeparture({ disgust }) {
  const rig = await makeRoxo();
  const { actor, mixer, bones, gltf } = rig;
  const seatPose = createSeatPose(THREE, actor, bones, { seatTop: .16, floorSeat: true });
  const idle = mixer.clipAction(clipNamed(gltf.animations, 'Idle'));
  idle.play();
  actor.position.set(SEAT.x, 0, SEAT.z);
  mixer.update(1 / 60);
  seatPose.apply(1);
  actor.updateMatrixWorld(true);
  const seated = { hips: bones.Hips.getWorldPosition(new THREE.Vector3()),
    head: bones.Head.getWorldPosition(new THREE.Vector3()) };
  seatPose.reset();
  const departure = createFloorDeparture(THREE, { mixer, animations: gltf.animations, bones, actor });
  departure.start(SEAT);
  const plan = departurePlan({ floorSeat: true, disgust });
  const frames = [];
  const dt = 1 / 60;
  let base = idle;
  for (let leave = 0; leave < plan.walkStart - 1e-9; leave += dt) {
    const stage = departureStage(plan, leave);
    const place = departure.update(stage.stage, stage.clipTime, { base });
    base = null;
    actor.position.set(place.x, 0, place.z);
    actor.rotation.set(0, place.yaw, 0);
    mixer.update(dt);
    departure.afterSample();
    actor.updateMatrixWorld(true);
    const feet = rig.footPoints();
    frames.push({ leave, stage: stage.stage, place: { ...place },
      hips: bones.Hips.getWorldPosition(new THREE.Vector3()),
      head: bones.Head.getWorldPosition(new THREE.Vector3()),
      ankles: ['FootL', 'FootR'].map(name => bones[name].getWorldPosition(new THREE.Vector3())),
      lowest: Math.min(...feet.map(p => p.y)),
      sink: Math.max(...feet.map(p => cushionHeight(p.x, p.z) - p.y)) });
  }
  // Walk handoff (venue.js): actor at the final placement, the in-place clip
  // stays active and fades into Walk over 0.16 s.
  const end = departure.update('walk', 0);
  const walk = mixer.clipAction(clipNamed(gltf.animations, 'Walk'));
  departure.handoffAction().fadeOut(.16);
  walk.reset().fadeIn(.16).play();
  const walkFrames = [];
  for (let i = 0; i < 20; i++) {
    actor.position.set(end.x, 0, end.z);
    actor.rotation.set(0, end.yaw, 0);
    mixer.update(dt);
    actor.updateMatrixWorld(true);
    walkFrames.push({ hips: bones.Hips.getWorldPosition(new THREE.Vector3()),
      lowest: Math.min(...rig.footPoints().map(p => p.y)) });
  }
  return { plan, frames, walkFrames, end, seated };
}

test('legacy venues keep the 0.7 s seat blend, cue and end-screen timings', () => {
  const plan = departurePlan();
  assert.equal(plan.floorSeat, false);
  assert.equal(plan.walkStart, LEGACY_STAND_S);
  assert.equal(plan.cueAt, LEGACY_CUE_S);
  assert.equal(plan.endFadeStart, LEGACY_END_FADE_S);
  assert.equal(plan.endingDelay, LEGACY_ENDING_S);
  assert.deepEqual([.7, .6, 4.1, 5.2], [LEGACY_STAND_S, LEGACY_CUE_S, LEGACY_END_FADE_S, LEGACY_ENDING_S]);
  // Same numbers as the old inline code: sitting 1 - leave/.7, walk after .7.
  assert.ok(Math.abs(departureStage(plan, .35).sitting - .5) < 1e-9);
  assert.equal(departureStage(plan, .35).stage, 'standUp');
  assert.equal(departureStage(plan, .71).stage, 'walk');
  assert.ok(Math.abs(exitProgress(plan, .7 + 2.05, 4) - .5) < 1e-9);
  assert.ok(Math.abs(endFadeProgress(plan, 4.1 + .55) - .5) < 1e-9);
  // A disgust flag changes nothing off the cushion.
  assert.equal(departurePlan({ disgust: true }).walkStart, LEGACY_STAND_S);
});

test('the cushion departure: stand-up, (disgust) leave turn, walk; cue and end screen follow', () => {
  for (const disgust of [false, true]) {
    const plan = departurePlan({ floorSeat: true, disgust });
    assert.equal(plan.standUpEnd, STAND_UP_CUT_S);
    assert.equal(plan.walkStart, STAND_UP_CUT_S + (disgust ? LEAVE_TURN_S : 0));
    const stages = [];
    for (let leave = -.1; leave < plan.walkStart + 1; leave += .05) {
      const { stage, clipTime, sitting } = departureStage(plan, leave);
      if (stages.at(-1) !== stage) stages.push(stage);
      assert.equal(sitting, leave < 0 ? 1 : 0, 'no procedural seat blend under the clips');
      if (stage === 'standUp') assert.ok(Math.abs(clipTime - leave) < 1e-9);
      if (stage === 'turn') assert.ok(clipTime >= 0 && clipTime < LEAVE_TURN_S);
    }
    assert.deepEqual(stages, disgust ? ['none', 'standUp', 'turn', 'walk'] : ['none', 'standUp', 'walk']);
    // Nothing walks or fades before he is up (and turned).
    assert.equal(exitProgress(plan, plan.walkStart - .01, 6), 0);
    assert.ok(exitProgress(plan, plan.walkStart + 1, 6) > 0);
    // Footsteps start with his first step, not while he is still rising.
    assert.ok(plan.cueAt >= STAND_UP_CUT_S - .1 && plan.cueAt < plan.walkStart + .5);
    // The end screen fades in after he has walked most of the way off, and
    // the director completes the date only once it is fully in.
    assert.ok(plan.endFadeStart >= plan.walkStart + 3);
    assert.equal(endFadeProgress(plan, plan.endFadeStart - .01), 0);
    assert.ok(plan.endingDelay >= plan.endFadeStart + plan.endFadeSeconds - 1e-9);
    // Same walk-to-end spacing as the legacy timeline.
    assert.ok(Math.abs((plan.endFadeStart - plan.walkStart) - (LEGACY_END_FADE_S - LEGACY_STAND_S)) < 1e-9);
  }
});

test('Roxo ships the authored clips with the lengths the timeline assumes', async () => {
  const { animations } = await loadRoxo();
  const stand = clipNamed(animations, STAND_UP_CLIP);
  const turn = clipNamed(animations, LEAVE_TURN_CLIP);
  assert.ok(stand && turn && clipNamed(animations, SIT_DOWN_CLIP));
  assert.ok(Math.abs(stand.duration - STAND_UP_CLIP_S) < .01);
  assert.ok(Math.abs(turn.duration - LEAVE_TURN_S) < .01);
  assert.ok(STAND_UP_CUT_S < stand.duration - .4, 'the cut skips the step back onto the cushion');
});

test('root-motion extraction reproduces the authored pose in place, ending over the origin', async () => {
  const { scene, actor, mixer, gltf } = await makeRoxo();
  const names = ['FootL', 'FootR', 'Head', 'WristL', 'WristR', 'Hips'];
  const pose = () => {
    actor.updateMatrixWorld(true);
    return names.map(name => scene.getObjectByName(name).getWorldPosition(new THREE.Vector3()));
  };
  for (const name of [STAND_UP_CLIP, LEAVE_TURN_CLIP]) {
    const clip = clipNamed(gltf.animations, name);
    const motion = extractRootMotion(THREE, clip);
    let worst = 0;
    for (let t = 0; t <= clip.duration; t += .1) {
      mixer.stopAllAction();
      actor.position.set(0, 0, 0);
      actor.rotation.set(0, 0, 0);
      const authored = mixer.clipAction(clip);
      authored.play();
      authored.time = t;
      mixer.update(0);
      const a = pose();
      mixer.stopAllAction();
      const m = motion.sample(t);
      actor.position.set(m.x, 0, m.z);
      actor.rotation.set(0, m.yaw, 0);
      const inPlace = mixer.clipAction(motion.clip);
      inPlace.play();
      inPlace.time = t;
      mixer.update(0);
      const b = pose();
      worst = Math.max(worst, ...a.map((p, i) => p.distanceTo(b[i])));
      // In place: the hips stay over the actor origin (the travel is gone).
      const hips = b[5].clone().sub(actor.position);
      if (name === LEAVE_TURN_CLIP) assert.ok(Math.hypot(hips.x, hips.z) < .08, name + ' hips at ' + t);
    }
    assert.ok(worst < 1e-3, name + ' pose error ' + worst);
  }
  // The stand-up rises 0.21 m forward; the leave turn ends 120 deg to his
  // right (-yaw), i.e. facing away from the player toward -X.
  const stand = extractRootMotion(THREE, clipNamed(gltf.animations, STAND_UP_CLIP));
  assert.ok(Math.abs(stand.sample(STAND_UP_CUT_S).z - .207) < .01);
  const turn = extractRootMotion(THREE, clipNamed(gltf.animations, LEAVE_TURN_CLIP));
  assert.ok(Math.abs(turn.sample(LEAVE_TURN_S).yaw * 180 / Math.PI + 120) < 1);
});

test('the shift windows sit on the authored steps: a foot moves only while it is in the air', async () => {
  const { scene, actor, mixer, gltf } = await makeRoxo();
  for (const [name, schedule, until] of [[STAND_UP_CLIP, STAND_UP_SHIFT, STAND_UP_CUT_S],
    [LEAVE_TURN_CLIP, TURN_SHIFT, 1.2]]) {
    const clip = clipNamed(gltf.animations, name);
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.play();
    for (const side of ['L', 'R']) {
      const [from, to] = schedule.feet[side];
      let inside = 0, before = 0;
      let previous = null;
      for (let t = 0; t <= until; t += 1 / 60) {
        action.time = t;
        mixer.update(0);
        actor.updateMatrixWorld(true);
        const p = scene.getObjectByName('Foot' + side).getWorldPosition(new THREE.Vector3());
        if (previous) {
          const travel = Math.hypot(p.x - previous.x, p.z - previous.z);
          if (t > from && t <= to) inside += travel;
          else if (t <= from) before += travel;
        }
        previous = p;
      }
      assert.ok(inside > .08, `${name} ${side}: the foot steps inside its window (${inside.toFixed(3)} m)`);
      assert.ok(before < .02, `${name} ${side}: planted before its window (${before.toFixed(3)} m)`);
    }
  }
});

for (const disgust of [false, true]) {
  test(`departure (${disgust ? 'disgust turn' : 'straight to walk'}): feet planted, off the cushion, no pop, away from the player`, async () => {
    const { plan, frames, walkFrames, end, seated } = await simulateDeparture({ disgust });
    // Frame 0 is the seated pose he had on the cushion (seat IK): no pop.
    assert.ok(frames[0].hips.distanceTo(seated.hips) < .03, 'hips ' + frames[0].hips.distanceTo(seated.hips));
    assert.ok(frames[0].head.distanceTo(seated.head) < .06, 'head ' + frames[0].head.distanceTo(seated.head));
    for (const frame of frames) {
      // On the ground: no float, no sinking into the grass or the cushion.
      assert.ok(frame.lowest > -.015 && frame.lowest < .02, `lowest foot ${frame.lowest.toFixed(3)} at ${frame.leave.toFixed(2)}`);
      assert.ok(frame.sink < .015, `foot ${frame.sink.toFixed(3)} m into the cushion at ${frame.leave.toFixed(2)}`);
    }
    const contact = [0, 0];
    for (let i = 1; i < frames.length; i++) {
      const [a, b] = [frames[i - 1], frames[i]];
      // No root or hip pop between frames (60 Hz), including the clip handoff.
      assert.ok(Math.hypot(b.place.x - a.place.x, b.place.z - a.place.z) < .02, 'root step at ' + b.leave);
      assert.ok(b.hips.distanceTo(a.hips) < .03, `hips step ${b.hips.distanceTo(a.hips).toFixed(3)} at ${b.leave.toFixed(2)}`);
      // A planted foot (ankle at standing height) does not skate: what is
      // left is the clip's own settle (Roxo QA metrics: 2.9 cm on the right
      // foot of Stand_Up_From_Floor), never the runtime shift.
      for (const side of [0, 1]) {
        const planted = a.ankles[side].y < .105 && b.ankles[side].y < .105;
        const slide = Math.hypot(b.ankles[side].x - a.ankles[side].x, b.ankles[side].z - a.ankles[side].z);
        contact[side] = planted ? contact[side] + slide : 0;
        if (planted) assert.ok(slide < .008, `ankle ${side} slides ${slide.toFixed(4)} at ${b.leave.toFixed(2)}`);
        assert.ok(contact[side] < .03, `ankle ${side} skated ${contact[side].toFixed(3)} m by ${b.leave.toFixed(2)}`);
      }
    }
    // The rise leans toward the player; his head keeps 0.75 m+ (horizontal)
    // from the player's eyes above the player's cushion.
    const closest = Math.min(...frames.map(frame => Math.hypot(frame.head.x - PLAYER[0], frame.head.z - PLAYER[2])));
    assert.ok(closest > .75, 'head comes within ' + closest.toFixed(3) + ' m of the player');
    // Upright at the walk: head at standing height, hips over the feet.
    const last = frames.at(-1);
    assert.ok(last.head.y > 1.1, 'standing head ' + last.head.y);
    // Clear of the cushion (front edge 0.285 m), still 0.85 m+ from the player.
    assert.ok(end.z - SEAT.z > .3, 'stands in front of the cushion: ' + (end.z - SEAT.z));
    assert.ok(Math.hypot(end.x - PLAYER[0], end.z - PLAYER[2]) > .85);
    // The walk handoff: no hip pop while the clip fades into Walk.
    let previous = last.hips;
    for (const frame of walkFrames) {
      assert.ok(frame.hips.distanceTo(previous) < .03, 'walk handoff hips step ' + frame.hips.distanceTo(previous));
      assert.ok(frame.lowest > -.015 && frame.lowest < .03, 'walk handoff lowest foot ' + frame.lowest);
      previous = frame.hips;
    }
    // He leaves away from the player along the exit route; the disgust turn
    // already faces its first leg.
    const route = parkExitRoute([end.x, 0, end.z], { disgust: plan.disgust });
    const distances = route.map(([x, , z]) => Math.hypot(x - PLAYER[0], z - PLAYER[2]));
    for (let i = 1; i < distances.length; i++) assert.ok(distances[i] > distances[i - 1], 'exit leg ' + i + ' moves away');
    // The path (and the feet, 0.13 m either side of it) stays off the cushion.
    for (let i = 0; i + 1 < route.length; i++) {
      // (The first 0.25 m he is still turning onto the leg: the live run
      // measures the real feet there.)
      for (let k = i ? 0 : Math.ceil(20 * .25 / Math.hypot(route[1][0] - route[0][0], route[1][2] - route[0][2])); k <= 20; k++) {
        const x = route[i][0] + (route[i + 1][0] - route[i][0]) * k / 20;
        const z = route[i][2] + (route[i + 1][2] - route[i][2]) * k / 20;
        const length = Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][2] - route[i][2]);
        const nx = -(route[i + 1][2] - route[i][2]) / length, nz = (route[i + 1][0] - route[i][0]) / length;
        for (const side of [-.13, .13]) assert.equal(cushionHeight(x + nx * side, z + nz * side), 0,
          `exit leg ${i} foot over the cushion at ${(x + nx * side).toFixed(2)}, ${(z + nz * side).toFixed(2)}`);
      }
    }
    if (disgust) {
      const leg = Math.atan2(route[1][0] - end.x, route[1][2] - end.z);
      const facing = Math.atan2(Math.sin(leg - end.yaw), Math.cos(leg - end.yaw));
      // The walk then eases the last ~20 deg round at 8 rad/s.
      assert.ok(Math.abs(facing) < .45, 'turn ends facing the exit: ' + facing);
    }
  });
}

test('while the clips own the body, conversation gestures and Talk stay off; reactions still play', () => {
  let state = 'npcSpeaking';
  const controller = createActionController({ conversation: () => state });
  controller.setBodyScripted(true);
  assert.equal(controller.play('look_away', { source: 'llm', at: 0 }).accepted, false);
  assert.equal(controller.play('laugh', { source: 'director', at: 0 }).accepted, false);
  assert.equal(controller.hold('disgust', { source: 'event', age: 0 }), false);
  assert.equal(controller.play('pain', { source: 'reaction', at: 0 }).accepted, true);
  controller.setBodyScripted(false);
  state = 'idle';
  assert.equal(controller.play('look_away', { source: 'llm', at: 5 }).accepted, true);
});

test('the director keeps the date in `ending` until the cushion date has walked off', () => {
  const { personas } = content('personas');
  const { events: catalog } = content('events');
  const dialogue = content('dialogue');
  const reactions = content('date-reactions');
  const sequence = reactions.find(item => item.id === 'impact_poop').sequences.caio;
  const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
    matchId: 'caio', substance: 'none', profileIndex: 0 };
  const poop = () => buildImpactEvent({
    t: 9, prop: { id: 'poop', kind: 'poop', material: 'cloth', body: { mass: .05 } },
    speed: 3, impulse: .15, worldDir: [0, 0, -1], actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
    part: 'head', source: 'thrown', actorState: 'partial'
  });
  const run = floorSeat => {
    const d = createDateDirector(entry, { sessionId: 'dep', seed: 1, catalog, reactions, dialogue,
      persona: personas.find(person => person.id === 'caio'), floorSeat });
    d.tick(8);
    assert.equal(d.react('impact_light', 3, 'front', poop()), true);
    const start = d.view();
    assert.ok(Math.abs(start.departureAt - start.time - sequence.steps.at(-1).at - sequence.departAfterS) < 1e-9,
      'the sequence timing is unchanged');
    let completedAt = null;
    while (d.view().time < start.time + 40 && completedAt == null) {
      d.tick(1 / 30);
      if (d.view().session.phase === 'completed') completedAt = d.view().time;
    }
    return { start, view: d.view(), completedAt };
  };
  const park = run(true);
  assert.equal(park.view.departure.floorSeat, true);
  assert.equal(park.view.departure.disgust, true, 'the dog-poop exit is a disgust exit');
  const plan = departurePlan({ floorSeat: true, disgust: true });
  assert.ok(Math.abs(park.completedAt - park.start.departureAt - plan.endingDelay) < .05);
  // Other venues (no floor seat): unchanged 5.2 s.
  const legacy = run(false);
  assert.equal(legacy.view.departure.floorSeat, false);
  assert.ok(Math.abs(legacy.completedAt - legacy.start.departureAt - LEGACY_ENDING_S) < .05);
  // No departure yet: no plan in the view.
  const fresh = createDateDirector(entry, { sessionId: 'dep2', seed: 1, catalog, reactions, dialogue,
    persona: personas.find(person => person.id === 'caio'), floorSeat: true });
  fresh.tick(8);
  assert.equal(fresh.view().departure, null);
});

test('venue wiring: the cushion date uses the authored departure, not the 0.7 s float', () => {
  const venue = readFileSync(new URL('src/date/venue.js', ROOT), 'utf8');
  assert.doesNotMatch(venue, /clamp\(1 - leave \/ \.7/, 'no hard-coded procedural lift');
  assert.doesNotMatch(venue, /\(elapsed - 4\.1\) \/ 1\.1/, 'end fade follows the plan');
  assert.match(venue, /createFloorDeparture\(THREE/);
  assert.match(venue, /leave >= plan\.cueAt/);
  assert.match(venue, /endFadeProgress\(view\.departure \?\? departurePlan\(\), elapsed\)/);
  assert.match(venue, /dateActions\.setBodyScripted\(floorDeparture\)/);
  const coordinator = readFileSync(new URL('src/date/coordinator.js', ROOT), 'utf8');
  assert.match(coordinator, /floorSeat: venue\.sceneVariant === 'picnic'/);
});
