import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FINGER, INDEX_TOUCH_CURL, THUMB_EXTENDED_CURL, THUMB_REST_CURL,
  controllerFingerTargets, createFingerFilter, readControllerFingerInput,
  resetFingerFilter, updateControllerFingers
} from '../src/controller-fingers.mjs';

const close = (actual, expected, epsilon = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);

function pose(input) {
  const { curls, thumbRaise } = controllerFingerTargets(input);
  return {
    thumb: curls[FINGER.thumb], index: curls[FINGER.index], middle: curls[FINGER.middle],
    ring: curls[FINGER.ring], pinky: curls[FINGER.pinky], raise: thumbRaise, curls
  };
}

test('open hand (nothing pressed or touched) extends every finger and lifts the thumb', () => {
  const hand = pose({});
  assert.equal(hand.index, 0);
  assert.equal(hand.middle, 0);
  assert.equal(hand.ring, 0);
  assert.equal(hand.pinky, 0);
  close(hand.thumb, THUMB_EXTENDED_CURL);
  assert.equal(hand.raise, 1);
});

test('index resting on the trigger curls slightly even with no analog value', () => {
  const hand = pose({ trigger: 0, triggerTouch: true });
  close(hand.index, INDEX_TOUCH_CURL);
  assert.ok(hand.index >= .25 && hand.index <= .35, 'resting index sits at 25-35%');
  assert.equal(hand.middle, 0);
  // Lifting the finger off the trigger fully extends it.
  assert.equal(pose({ trigger: 0, triggerTouch: false }).index, 0);
});

test('trigger value curls the index continuously and independently', () => {
  let previous = -1;
  for (const trigger of [.3, .45, .7, 1]) {
    // A touched trigger never drops below the resting curl.
    const hand = pose({ trigger, triggerTouch: true });
    close(hand.index, Math.max(trigger, INDEX_TOUCH_CURL));
    assert.ok(hand.index > previous);
    previous = hand.index;
    assert.equal(hand.middle, 0);
  }
  // Without touch data the analog value still drives the finger on its own.
  close(pose({ trigger: .2, triggerTouch: false }).index, .2);
});

test('grip curls middle, ring and pinky together and stays analog', () => {
  let previous = -1;
  for (const grip of [0, .18, .4, .66, .9, 1]) {
    const hand = pose({ grip });
    close(hand.middle, grip);
    close(hand.ring, grip);
    close(hand.pinky, grip);
    assert.ok(hand.middle > previous);
    previous = hand.middle;
    assert.equal(hand.index, 0);
  }
});

test('a full fist closes every finger and brings the thumb down', () => {
  const hand = pose({ grip: 1, trigger: 1, triggerTouch: true, thumbTouch: true });
  close(hand.index, 1);
  close(hand.middle, 1);
  close(hand.ring, 1);
  close(hand.pinky, 1);
  close(hand.thumb, THUMB_REST_CURL + .2);
  assert.equal(hand.raise, 0);
});

test('point: grip closes the other fingers while the index stays extended', () => {
  const hand = pose({ grip: 1, trigger: 0, triggerTouch: false, thumbTouch: true });
  assert.equal(hand.index, 0);
  close(hand.middle, 1);
  close(hand.ring, 1);
  close(hand.pinky, 1);
  assert.equal(hand.raise, 0);
});

test('thumbs-up: closed fingers, trigger pressed and the thumb lifted off every surface', () => {
  const hand = pose({ grip: 1, trigger: 1, triggerTouch: true, thumbTouch: false });
  close(hand.index, 1);
  close(hand.middle, 1);
  close(hand.ring, 1);
  close(hand.pinky, 1);
  close(hand.thumb, THUMB_EXTENDED_CURL);
  assert.equal(hand.raise, 1);
});

test('pinch: trigger and thumb touch close index and thumb without the ulnar fingers', () => {
  const hand = pose({ grip: 0, trigger: .72, triggerTouch: true, thumbTouch: true });
  close(hand.index, .72);
  assert.equal(hand.middle, 0);
  assert.equal(hand.ring, 0);
  assert.equal(hand.pinky, 0);
  assert.ok(hand.thumb > .5, 'thumb curls toward the index');
  assert.equal(hand.raise, 0);
});

test('every capacitive thumb surface maps to a touched thumb', () => {
  for (const index of [3, 4, 5, 6]) {
    const buttons = Array.from({ length: 7 }, () => ({ pressed: false, touched: false, value: 0 }));
    buttons[index].touched = true;
    const input = readControllerFingerInput({ buttons });
    assert.equal(input.thumbTouch, true, `button ${index}`);
    assert.equal(pose(input).raise, 0);
  }
  const none = Array.from({ length: 7 }, () => ({ pressed: false, touched: false, value: 0 }));
  assert.equal(readControllerFingerInput({ buttons: none }).thumbTouch, false);
});

test('xr-standard buttons produce the expected trigger, grip and touch states', () => {
  const buttons = [
    { value: 0, pressed: false, touched: true },  // trigger touched, not pressed
    { value: .4, pressed: false, touched: false }, // squeeze analog
    { value: 0, pressed: false, touched: false },
    { value: 0, pressed: false, touched: false },
    { value: .6, pressed: true, touched: true },   // A/X
    { value: 0, pressed: false, touched: false }
  ];
  const input = readControllerFingerInput({ buttons });
  assert.equal(input.trigger, 0);
  assert.equal(input.triggerTouch, true);
  close(input.grip, .4);
  assert.equal(input.thumbTouch, true);
  close(input.thumbPress, .6);
  const hand = pose(input);
  close(hand.index, INDEX_TOUCH_CURL);
  close(hand.middle, .4);
  assert.equal(hand.raise, 0);
});

test('pressing a face button curls the thumb a little further', () => {
  const resting = pose({ thumbTouch: true });
  const pressed = pose({ thumbTouch: true, thumbPress: 1 });
  assert.ok(pressed.thumb > resting.thumb);
  assert.equal(pressed.raise, 0);
  // A button may report its press before the capacitive touch.
  const pressedOnly = pose({ thumbTouch: false, thumbPress: 1 });
  assert.equal(pressedOnly.raise, 0);
  close(pressedOnly.thumb, pressed.thumb);
});

test('indexTouch is accepted as an alias for triggerTouch', () => {
  close(pose({ indexTouch: true }).index, INDEX_TOUCH_CURL);
});

test('the exponential filter converges without overshoot and reuses its buffers', () => {
  const filter = createFingerFilter(.05);
  const first = updateControllerFingers(filter, { grip: 0 }, 1 / 90);
  assert.equal(first, filter);
  assert.equal(first.curls, filter.curls);
  assert.equal(first.curls[FINGER.middle], 0);

  const target = 1;
  let previous = filter.curls[FINGER.middle];
  const dt = 1 / 90;
  for (let frame = 0; frame < 36; frame++) {
    updateControllerFingers(filter, { grip: 1 }, dt);
    const value = filter.curls[FINGER.middle];
    assert.ok(value >= previous, 'monotonic approach');
    assert.ok(value <= target, 'no overshoot');
    previous = value;
    assert.equal(filter.curls, first.curls, 'buffer reused');
  }
  assert.ok(previous > .97, `converged to ${previous}`);
});

test('a short capacitive transition eases instead of snapping', () => {
  const filter = createFingerFilter(.05);
  updateControllerFingers(filter, { triggerTouch: false }, 1 / 90);
  assert.equal(filter.curls[FINGER.index], 0);
  updateControllerFingers(filter, { triggerTouch: true }, .016);
  assert.ok(filter.curls[FINGER.index] > 0, 'the finger starts moving');
  assert.ok(filter.curls[FINGER.index] < INDEX_TOUCH_CURL, 'but it does not snap to the target');
  for (let frame = 0; frame < 60; frame++)
    updateControllerFingers(filter, { triggerTouch: true }, .016);
  close(filter.curls[FINGER.index], INDEX_TOUCH_CURL, 1e-3);
});

test('reset clears the filter so the next sample snaps to its target', () => {
  const filter = createFingerFilter();
  updateControllerFingers(filter, { grip: 1, thumbTouch: true }, 1 / 90);
  resetFingerFilter(filter);
  assert.equal(filter.initialized, false);
  assert.equal(filter.curls[FINGER.middle], 0);
  updateControllerFingers(filter, { grip: .4 }, 1 / 90);
  close(filter.curls[FINGER.middle], .4);
  assert.equal(filter.thumbRaise, 1);
});

test('thumb curl orders lifted < touched < pressed, and a press folds it clearly further', () => {
  const lifted = pose({});
  const touched = pose({ thumbTouch: true });
  const half = pose({ thumbTouch: true, thumbPress: .5 });
  const pressed = pose({ thumbTouch: true, thumbPress: 1 });
  assert.ok(lifted.thumb < touched.thumb && touched.thumb < half.thumb && half.thumb < pressed.thumb);
  assert.ok(pressed.thumb - touched.thumb >= .4, `press adds ${pressed.thumb - touched.thumb}`);
  // A thumbstick click counts as a press, like A/B/X/Y.
  const stick = readControllerFingerInput({ buttons: [{}, {}, {}, { pressed: true, touched: true, value: 1 }] });
  close(pose({ ...stick }).thumb, pressed.thumb);
  // The filter blends toward the pressed curl instead of snapping.
  const filter = createFingerFilter();
  updateControllerFingers(filter, { thumbTouch: true }, 1 / 72);
  updateControllerFingers(filter, { thumbTouch: true, thumbPress: 1 }, 1 / 72);
  assert.ok(filter.curls[FINGER.thumb] > touched.thumb && filter.curls[FINGER.thumb] < pressed.thumb);
});
