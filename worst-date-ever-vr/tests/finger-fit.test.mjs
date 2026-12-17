import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitFinger } from '../src/interaction/finger-fit.mjs';

// Deterministic pseudo-random scenes (mulberry32) so a failure is reproducible.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sceneFor(seed) {
  const rand = random(seed);
  const range = (low, high) => low + (high - low) * rand();
  const center = new THREE.Vector3(range(-.02, .02), range(-.02, .02), range(-.02, .02));
  const box = rand() < .5;
  const half = new THREE.Vector3(range(.02, .06), range(.02, .09), range(.02, .06));
  const radius = range(.02, .06);
  let calls = 0;
  const local = new THREE.Vector3();
  const surface = point => {
    calls++;
    local.copy(point).sub(center);
    if (!box) return local.length() - radius;
    const q = new THREE.Vector3(Math.abs(local.x) - half.x, Math.abs(local.y) - half.y, Math.abs(local.z) - half.z);
    return Math.hypot(Math.max(q.x, 0), Math.max(q.y, 0), Math.max(q.z, 0)) + Math.min(Math.max(q.x, q.y, q.z), 0);
  };
  const flexion = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), range(-.4, .4)).normalize();
  const handNormal = new THREE.Vector3(0, 1, 0);
  const spread = range(-.04, .04);
  const root = new THREE.Vector3(spread, range(.02, .09), range(.03, .10));
  const rest = [new THREE.Vector3(0, 0, -range(.036, .048)), new THREE.Vector3(0, 0, -range(.022, .03)),
    new THREE.Vector3(0, 0, -range(.018, .024))];
  const desiredDir = rand() < .5 ? root.clone().sub(center).normalize()
    : new THREE.Vector3(spread * 6, -.5, -.8).normalize();
  const curl = range(.3, 1);
  return { surface, input: { rest, root, flexion, handNormal, center, desiredDir,
    desired: [curl, curl * 2, Math.min(2.6, curl * 3)], radius: .009, surface, fitSurface: surface }, count: () => calls };
}

test('pruned finger fit picks exactly the exhaustive scan winner', () => {
  let prunedCalls = 0, exhaustiveCalls = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const exhaustiveScene = sceneFor(seed), prunedScene = sceneFor(seed);
    const exhaustive = fitFinger(THREE, exhaustiveScene.input, { prune: false });
    const pruned = fitFinger(THREE, prunedScene.input, { prune: true });
    assert.deepEqual(pruned.thetas, exhaustive.thetas, `thetas, scene ${seed}`);
    assert.equal(pruned.splay, exhaustive.splay, `splay, scene ${seed}`);
    pruned.dirs.forEach((direction, index) =>
      assert.ok(direction.distanceTo(exhaustive.dirs[index]) < 1e-12, `direction ${index}, scene ${seed}`));
    prunedCalls += prunedScene.count();
    exhaustiveCalls += exhaustiveScene.count();
  }
  // The point of the bound: far fewer distance-field probes for the same answer.
  assert.ok(prunedCalls < exhaustiveCalls * .6, `${prunedCalls} pruned vs ${exhaustiveCalls} exhaustive probes`);
});
