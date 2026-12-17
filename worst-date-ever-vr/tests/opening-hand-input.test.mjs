import test from 'node:test';
import assert from 'node:assert/strict';
import { OPENING_STATES, S, SKIPPABLE_STATES, openingTransition, initialOpening } from '../src/cinematic/opening-states.mjs';
import { createOpeningSelectEdge, openingSkipHeld, openingSkippable, palmGestureAllowed }
  from '../src/cinematic/opening-hand-input.mjs';

test('a hand pinch never counts as a skip, in any state', () => {
  for (const state of OPENING_STATES) {
    assert.equal(openingSkipHeld({ state, handSelect: true, handActive: true, pinched: true }), false, state);
    assert.equal(openingSkipHeld({ state, controllerSkipButton: false, handSelect: true }), false, state);
  }
});

test('only a controller skip button counts, and only in the timed pre-menu states', () => {
  for (const state of OPENING_STATES) {
    assert.equal(openingSkipHeld({ state, controllerSkipButton: true }), SKIPPABLE_STATES.includes(state)
      && state !== S.INITIALIZING, state);
    assert.equal(openingSkippable(state), SKIPPABLE_STATES.includes(state) && state !== S.INITIALIZING, state);
  }
});

test('hands cannot advance the film state machine: only BEGIN/START/SKIP events do', () => {
  // Hand input is not an opening event; the helper never produces SKIP for hands.
  let snapshot = openingTransition(initialOpening(), 'BEGIN');
  assert.equal(snapshot.state, S.CITY_ESTABLISHING);
  for (let i = 0; i < 600; i++) {
    if (openingSkipHeld({ state: snapshot.state, handSelect: true })) snapshot = openingTransition(snapshot, 'SKIP');
  }
  assert.equal(snapshot.state, S.CITY_ESTABLISHING);
  assert.equal(snapshot.skipped, false);
});

test('the palm-up menu gesture is ignored while the opening captures input', () => {
  assert.equal(palmGestureAllowed({ openingCapturesInput: true }), false);
  assert.equal(palmGestureAllowed({ openingCapturesInput: false }), true);
  assert.equal(palmGestureAllowed(), true);
});

test('a hand that appears already pinched, or regains tracking mid-pinch, does not press', () => {
  const edge = createOpeningSelectEdge();
  assert.deepEqual(edge.update({ active: true, select: true }), { pressed: false, released: false },
    'appeared pinched');
  assert.deepEqual(edge.update({ active: true, select: true }), { pressed: false, released: false });
  assert.deepEqual(edge.update({ active: true, select: false }), { pressed: false, released: true });
  assert.deepEqual(edge.update({ active: true, select: true }), { pressed: true, released: false },
    'an observed open->pinched change is a press');
  edge.update({ active: false, select: false });
  assert.equal(edge.update({ active: true, select: true }).pressed, false, 'tracking returned pinched');
  edge.update({ active: true, select: false });
  assert.equal(edge.update({ active: true, select: true }).pressed, true);
});
