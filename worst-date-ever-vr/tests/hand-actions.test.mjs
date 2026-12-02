import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  HAND_ACTION_THRESHOLDS,
  classifyHandActions,
  emptyHandActions,
  fingerCurl,
  fingerCurls
} from '../src/hand-actions.mjs';

function makeMatrices() {
  return Array.from({ length: 25 }, () => new THREE.Matrix4());
}

function setPoint(matrices, index, x, y, z) {
  matrices[index].makeTranslation(x, y, z);
}

function straightFinger(matrices, chain, x) {
  chain.forEach((joint, i) => setPoint(matrices, joint, x, 1.5, -i * .03));
}

function curledFinger(matrices, chain, x) {
  setPoint(matrices, chain[0], x, 1.5, 0);
  setPoint(matrices, chain[1], x, 1.48, -.03);
  setPoint(matrices, chain[2], x, 1.45, -.03);
  setPoint(matrices, chain[3], x, 1.47, -.01);
}

function handPose({ index = 'straight', others = 'straight', thumb = 'straight' } = {}) {
  const matrices = makeMatrices();
  setPoint(matrices, 0, 0, 1.5, .05);
  const chains = [
    [[1, 2, 3, 4], -.07, thumb],
    [[6, 7, 8, 9], -.045, index],
    [[11, 12, 13, 14], -.015, others],
    [[16, 17, 18, 19], .015, others],
    [[21, 22, 23, 24], .045, others]
  ];
  for (const [chain, x, pose] of chains) {
    if (pose === 'curled') curledFinger(matrices, chain, x);
    else straightFinger(matrices, chain, x);
  }
  return { worldMatrices: matrices, pinched: false, justPinched: false, justReleased: false };
}

test('per-finger curl is zero for a straight finger and near one for a fist', () => {
  const straight = handPose();
  const fist = handPose({ index: 'curled', others: 'curled', thumb: 'curled' });
  const openCurls = fingerCurls(straight.worldMatrices);
  const fistCurls = fingerCurls(fist.worldMatrices);
  for (const finger of ['index', 'middle', 'ring', 'pinky']) {
    assert.ok(openCurls[finger] < .01, `${finger} starts straight`);
    assert.ok(fistCurls[finger] > .8, `${finger} curls (${fistCurls[finger]})`);
  }
  assert.ok(fingerCurl(straight.worldMatrices, [6, 7, 8, 9]) < .01);
});

test('open, point, fist and grab use independent per-finger thresholds', () => {
  const open = classifyHandActions(handPose(), emptyHandActions());
  assert.equal(open.open, true);
  assert.equal(open.point, false);
  assert.equal(open.fist, false);

  const point = classifyHandActions(handPose({ others: 'curled' }), emptyHandActions());
  assert.equal(point.point, true);
  assert.equal(point.open, false);
  // Pointing at the floor before a teleport pinch must not count as a grab.
  assert.equal(point.grab, false, 'point is not a grab');
  const pointThumbIn = classifyHandActions(handPose({ others: 'curled', thumb: 'curled' }), emptyHandActions());
  assert.equal(pointThumbIn.grab, false, 'point with the thumb tucked is not a grab');

  const fist = classifyHandActions(handPose({ index: 'curled', others: 'curled', thumb: 'curled' }), emptyHandActions());
  assert.equal(fist.fist, true);
  assert.equal(fist.grab, true);
  assert.equal(fist.point, false);
  assert.equal(fist.open, false);
});

test('action thresholds expose enter and exit hysteresis', () => {
  for (const action of ['point', 'open', 'fist', 'grab'])
    for (const [key, value] of Object.entries(HAND_ACTION_THRESHOLDS[action]))
      if (key.startsWith('enter') || key.startsWith('exit')) assert.equal(typeof value, 'number');
  assert.ok(HAND_ACTION_THRESHOLDS.fist.exit < HAND_ACTION_THRESHOLDS.fist.enter);
  assert.ok(HAND_ACTION_THRESHOLDS.grab.exit < HAND_ACTION_THRESHOLDS.grab.enter);
  assert.ok(HAND_ACTION_THRESHOLDS.open.exit > HAND_ACTION_THRESHOLDS.open.enter);
});

// A hand wrapped around a mug bends mostly at the knuckle and middle joint
// while the thumb stays out. That must read as a grab, not as an open hand;
// a relaxed, half-open hand must not.
test('a wrap around an object counts as a grab without a curled thumb', async () => {
  const { wrapClosure, HAND_WRAP } = await import('../src/hand-actions.mjs');
  const matrices = makeMatrices();
  setPoint(matrices, 0, 0, 0, 0);
  const knuckleY = .095;
  const metacarpals = { index: [5, -.024], middle: [10, 0], ring: [15, .02], pinky: [20, .036] };
  const lengths = [.045, .028, .022];
  function pose([mcp, pip, dip]) {
    for (const [metacarpal, x] of Object.values(metacarpals)) {
      setPoint(matrices, metacarpal, x, .02, 0);
      let y = knuckleY, z = 0, angle = 0;
      setPoint(matrices, metacarpal + 1, x, y, z);
      [mcp, pip, dip].forEach((bend, i) => {
        angle += bend;
        y += Math.cos(angle) * lengths[i];
        z += Math.sin(angle) * lengths[i];
        setPoint(matrices, metacarpal + 2 + i, x, y, z);
      });
    }
    for (let joint = 1; joint <= 4; joint++) setPoint(matrices, joint, -.03 - .02 * joint, .03, 0);
  }
  const deg = Math.PI / 180;

  pose([0, 0, 0]);
  const flat = classifyHandActions({ worldMatrices: matrices }, emptyHandActions());
  assert.equal(flat.grab, false, 'flat hand does not grab');
  assert.ok(wrapClosure(matrices).middle > 1.2, `flat ${wrapClosure(matrices).middle}`);

  pose([20 * deg, 30 * deg, 10 * deg]);
  const relaxed = classifyHandActions({ worldMatrices: matrices }, flat);
  assert.equal(relaxed.grab, false, 'relaxed hand does not grab');

  pose([60 * deg, 70 * deg, 30 * deg]);
  const wrapped = classifyHandActions({ worldMatrices: matrices }, relaxed);
  assert.ok(wrapClosure(matrices).middle < HAND_WRAP.enter, `wrap ${wrapClosure(matrices).middle}`);
  assert.equal(wrapped.grab, true, 'mug wrap grabs');
  assert.equal(wrapped.open, false, 'a wrapped hand is not open');
  assert.equal(wrapped.curls.thumb, 0, 'thumb was not curled');

  // Easing slightly open while holding stays a grab (hysteresis).
  pose([52 * deg, 62 * deg, 26 * deg]);
  assert.equal(classifyHandActions({ worldMatrices: matrices }, wrapped).grab, true, 'loosened hold keeps the grab');
});
