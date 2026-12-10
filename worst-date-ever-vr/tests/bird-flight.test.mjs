import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEG, createFlightPath, createSpeedProfile, flightPose, hopArc, landingEntry, vec, yawOf, yawRotate
} from '../src/cinematic/bird-flight-path.mjs';
import { createBirdSequence } from '../src/cinematic/bird-sequence.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const meta = JSON.parse(readFileSync(ROOT + 'public/assets/bird/bird.clips.json', 'utf8'));
const close = (a, b, eps = 1e-3, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} != ${b}`);
const close3 = (a, b, eps = 1e-3, msg) => a.forEach((v, i) => close(v, b[i], eps, msg));

test('straight path: exact arc length and endpoints', () => {
  const path = createFlightPath([[0, 0, 0], [0, 0, 5], [0, 0, 10]]);
  close(path.length, 10, 1e-6);
  close3(path.positionAt(0), [0, 0, 0]);
  close3(path.positionAt(10), [0, 0, 10]);
  close3(path.positionAt(4), [0, 0, 4], 1e-4);
  close3(path.tangentAt(5), [0, 0, 1], 1e-6);
});

test('curve passes through every control point', () => {
  const pts = [[0, 10, 0], [6, 8, 10], [2, 6, 20], [-4, 3, 26]];
  const path = createFlightPath(pts);
  for (const p of pts) {
    let best = Infinity;
    for (let s = 0; s <= path.length; s += .01) best = Math.min(best, vec.len(vec.sub(path.positionAt(s), p)));
    assert.ok(best < .02, `control point ${p} missed by ${best}`);
  }
});

test('speed profile: constant speed gives L/v and monotonic distance', () => {
  const profile = createSpeedProfile(20, 4);
  close(profile.duration, 5, 1e-6);
  let prev = -1;
  for (let t = 0; t <= 5; t += .1) { const s = profile.distanceAt(t); assert.ok(s >= prev); prev = s; }
  close(profile.distanceAt(5), 20, 1e-6);
  const brake = createSpeedProfile(10, [[0, 8], [1, 2]]);
  close(brake.speedAt(0), 8); close(brake.speedAt(10), 2);
  // t = ∫ ds / v for v linear from 8 to 2 over 10 m = 10 * ln(4) / 6
  close(brake.duration, 10 * Math.log(4) / 6, 1e-3);
});

test('orientation conventions: yaw, nose-down pitch, bank into the turn', () => {
  close(yawOf([1, 0, 0]), 90 * DEG, 1e-9);
  close3(yawRotate([0, 0, 1], 90 * DEG), [1, 0, 0], 1e-9);
  const dive = createFlightPath([[0, 10, 0], [0, 0, 10]]);
  assert.ok(flightPose(dive, 5, 6).pitch > 0, 'descending -> positive (nose-down) pitch');
  // Turning toward +X while facing +Z is a turn to the bird's left.
  const left = createFlightPath([[0, 5, 0], [0, 5, 10], [10, 5, 20]]);
  const pose = flightPose(left, left.length * .5, 8);
  assert.ok(pose.turn > 0, 'left turn rate');
  assert.ok(pose.roll < 0, 'left wing down (negative roll)');
  assert.ok(Math.abs(pose.roll) <= 40 * DEG + 1e-9, 'bank clamped');
});

test('landingEntry places the clip start so root motion ends on the contact point', () => {
  const landing = meta.clips.Landing;
  const sill = { position: [2, 3, -1], normal: [1, 0, 0] };    // window faces +X, bird faces -X
  const e = landingEntry(sill, landing);
  close3(e.forward, [-1, 0, 0], 1e-9);
  close3(e.contact, [2, 3, -1], 1e-9);
  const back = vec.sub(e.entry, e.contact);
  close(back[1], landing.root_start_offset_gltf[1], 1e-6, 'entry height');
  close(vec.dot(back, sill.normal), -landing.root_start_offset_gltf[2], 1e-6, 'entry is outside the wall');
  assert.ok(e.direction[1] < 0 && vec.dot(e.direction, e.forward) > 0, 'approach descends toward the room');
  const inset = landingEntry({ ...sill, edgeInset: .03 }, landing);
  close3(inset.contact, [1.97, 3, -1], 1e-9);
});

test('hopArc starts and ends on the perches and peaks mid-way', () => {
  close3(hopArc([0, 1, 0], [0, .8, .6], 0), [0, 1, 0]);
  close3(hopArc([0, 1, 0], [0, .8, .6], 1), [0, .8, .6]);
  assert.ok(hopArc([0, 1, 0], [0, 1, .6], .5, .1)[1] > 1.09);
});

test('clip metadata covers the full cinematic set', () => {
  for (const name of ['Idle', 'Fly_Flap', 'Fly_Glide', 'Bank_Left', 'Bank_Right', 'Descend', 'Brake_Flare',
    'Landing', 'Perch_Idle', 'Head_Turn', 'Takeoff', 'Hop_In']) assert.ok(meta.clips[name]?.seconds > 0, name);
  assert.ok(meta.clips.Landing.contact_seconds < meta.clips.Landing.seconds);
  assert.equal(meta.axes.forward, '+Z');
});

function sequence() {
  const q = createBirdSequence(meta);
  q.setRoute([[30, 22, -70], [18, 16, -40], [8, 9, -16], [2, 5, -5]], { speed: [[0, 8.5], [1, 6]], flaps: [{ at: .5, beats: 2 }] });
  const landing = q.landAt({ position: [0, 3, 0], normal: [0, 0, -1] });
  return { q, landing };
}

test('sequence: no teleport across route -> landing -> perch', () => {
  const { q } = sequence();
  const m = q.marks();
  const before = q.evaluate(m.routeEnd - 1e-4);
  const after = q.evaluate(m.routeEnd + 1e-4);
  // Object jumps to the sill, but the clip's root offset puts the mesh where the route left it.
  const meshAfter = vec.add(after.position, yawRotate(meta.clips.Landing.root_start_offset_gltf, after.rotation.yaw));
  assert.ok(vec.len(vec.sub(meshAfter, before.position)) < .01, 'mesh continuity at landing hand-off');
  assert.equal(before.clips.find(c => c.weight > .5).name, 'Brake_Flare');
  close(before.clips.find(c => c.name === 'Brake_Flare').time, 0, 1e-3, 'flare phase aligned with Landing frame 0');
  close(before.rotation.pitch, 0, 1e-2, 'level at hand-off'); close(before.rotation.roll, 0, 2e-2);
  assert.equal(after.clips[0].name, 'Landing');
  assert.equal(q.evaluate(m.landed + 1).phase, 'perched');
  // Continuous flight: bounded per-frame displacement.
  let prev = q.evaluate(0).position;
  for (let t = 1 / 60; t < m.routeEnd; t += 1 / 60) {
    const p = q.evaluate(t).position;
    assert.ok(vec.len(vec.sub(p, prev)) < 9 / 60 + 1e-3, `jump at ${t}`);
    prev = p;
  }
});

test('sequence: deterministic seek and normalised clip weights', () => {
  const { q } = sequence();
  q.headTurn(q.marks().landed + .5);
  const t = 3.21;
  assert.deepEqual(q.evaluate(t), q.evaluate(t));
  for (let x = 0; x < q.marks().headTurnEnd + 1; x += .37) {
    const total = q.evaluate(x).clips.reduce((sum, c) => sum + c.weight, 0);
    assert.ok(total > .5, `weights at ${x}: ${total}`);
  }
});

test('sequence: braking slows to the Landing entry speed', () => {
  const { q, landing } = sequence();
  const end = q.evaluate(q.marks().routeEnd - 1e-3);
  close(end.speed, landing.speed, .05);
  assert.ok(q.evaluate(1).speed > 7);
});

test('sequence: hop moves between perches only during the airborne window', () => {
  const { q } = sequence();
  const at = q.marks().landed + 1;
  q.hopInto({ position: [0, 2.6, .7], forward: [0, 0, 1] }, at);
  const m = q.marks();
  close3(q.evaluate(m.hopLift - .01).position, [0, 3, 0], 1e-6);
  close3(q.evaluate(m.hopTouch + .01).position, [0, 2.6, .7], 1e-6);
  close3(q.evaluate(m.hopEnd + 2).position, [0, 2.6, .7], 1e-6);
  assert.equal(q.evaluate(m.hopEnd + 2).phase, 'perched');
});
