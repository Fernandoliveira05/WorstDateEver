import test from 'node:test';
import assert from 'node:assert/strict';
import { VR_HEIGHT, createHeightCheck, floorCorrection } from '../src/vr-height.mjs';

test('plausible standing and seated heights are left alone', () => {
  assert.equal(floorCorrection([1.62, 1.6, 1.64]), 0);
  assert.equal(floorCorrection([1.15, 1.18, 1.2]), 0, 'seated player');
});

test('a floor at the head lifts the eyes to standing height', () => {
  assert.ok(Math.abs(floorCorrection([.02, .05, .01, .3]) - (VR_HEIGHT.eye - .035)) < 1e-9);
  assert.ok(floorCorrection([3.2, 3.3, 3.25]) < -1.5, 'a floor far below is lowered too');
});

test('the check waits to settle, uses the median and decides once', () => {
  const check = createHeightCheck();
  assert.equal(check.update(0, .1), null);
  assert.equal(check.update(.2, 1.7), null, 'settling frames are ignored');
  let result = null;
  for (let t = .35; t <= 1.3 && result === null; t += 1 / 72) result = check.update(t, t < .4 ? 1.7 : .1);
  assert.ok(Math.abs(result - (VR_HEIGHT.eye - .1)) < 1e-9, `lift ${result}`);
  assert.equal(check.done, true);
  assert.equal(check.update(2, .1), null, 'decides only once');
  check.reset();
  assert.equal(check.done, false);
});
