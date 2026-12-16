import test from 'node:test';
import assert from 'node:assert/strict';
import { OPENING_STATES, S, initialOpening, openingTransition, openingMode, TIMED_STATES } from '../src/cinematic/opening-states.mjs';

const run = (snapshot, ...events) => events.reduce(openingTransition, snapshot);

test('opening states follow the approved order', () => {
  assert.deepEqual(OPENING_STATES, ['INITIALIZING', 'CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION',
    'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING', 'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL',
    'PHONE_FOCUS', 'FIRST_PHONE_RING', 'MAIN_MENU_IDLE', 'START_PRESSED', 'SECOND_PHONE_RING', 'WAKE_UP',
    'FIRST_PERSON_GAMEPLAY']);
});

test('INITIALIZING waits for the first gesture, not for time', () => {
  const start = initialOpening();
  assert.equal(openingTransition(start, 'ADVANCE'), start);
  assert.equal(openingTransition(start, 'BEGIN').state, S.CITY_ESTABLISHING);
});

test('timed states advance one by one up to the menu', () => {
  let snapshot = run(initialOpening(), 'BEGIN');
  while (snapshot.state !== S.MAIN_MENU_IDLE) {
    const next = openingTransition(snapshot, 'ADVANCE');
    assert.notEqual(next, snapshot, 'stuck at ' + snapshot.state);
    assert.equal(OPENING_STATES.indexOf(next.state), OPENING_STATES.indexOf(snapshot.state) + 1);
    snapshot = next;
  }
});

test('the main menu never times out and only COMEÇAR leaves it', () => {
  const menu = initialOpening(S.MAIN_MENU_IDLE);
  for (const event of ['ADVANCE', 'SKIP', 'RING_HELD', 'SESSION_RESOLVED', 'BEGIN'])
    assert.equal(openingTransition(menu, event), menu, event + ' must not leave the menu');
  assert.equal(openingTransition(menu, 'START_PRESSED').state, S.START_PRESSED);
});

test('second ring is only reachable after START_PRESSED', () => {
  let snapshot = run(initialOpening(), 'BEGIN');
  for (let i = 0; i < 40 && snapshot.state !== S.MAIN_MENU_IDLE; i++) snapshot = openingTransition(snapshot, 'ADVANCE');
  assert.ok(!snapshot.history.includes(S.SECOND_PHONE_RING));
  snapshot = run(snapshot, 'START_PRESSED', 'ADVANCE');
  assert.equal(snapshot.state, S.SECOND_PHONE_RING);
});

test('wake-up needs both the ring hold and the VR decision, in either order', () => {
  const ring = run(initialOpening(S.MAIN_MENU_IDLE), 'START_PRESSED', 'ADVANCE');
  assert.equal(ring.state, S.SECOND_PHONE_RING);
  const held = openingTransition(ring, 'RING_HELD');
  assert.equal(held.state, S.SECOND_PHONE_RING);
  assert.equal(openingTransition(held, 'ADVANCE'), held, 'no timer can skip the VR decision');
  assert.equal(openingTransition(held, 'SESSION_RESOLVED').state, S.WAKE_UP);
  const resolved = openingTransition(ring, 'SESSION_RESOLVED');
  assert.equal(resolved.state, S.SECOND_PHONE_RING);
  assert.equal(openingTransition(resolved, 'RING_HELD').state, S.WAKE_UP);
  // A session that resolves during the press feedback is kept.
  const early = run(initialOpening(S.MAIN_MENU_IDLE), 'START_PRESSED', 'SESSION_RESOLVED', 'ADVANCE');
  assert.equal(early.state, S.SECOND_PHONE_RING);
  assert.equal(openingTransition(early, 'RING_HELD').state, S.WAKE_UP);
  assert.equal(run(early, 'RING_HELD', 'ADVANCE').state, S.FIRST_PERSON_GAMEPLAY);
});

test('skip jumps to the menu and never past it', () => {
  for (const state of OPENING_STATES.slice(0, OPENING_STATES.indexOf(S.MAIN_MENU_IDLE))) {
    const skipped = openingTransition(initialOpening(state), 'SKIP');
    assert.equal(skipped.state, S.MAIN_MENU_IDLE, 'from ' + state);
    assert.equal(skipped.skipped, true);
  }
  for (const state of [S.START_PRESSED, S.SECOND_PHONE_RING, S.WAKE_UP]) {
    const snapshot = { ...initialOpening(), state };
    assert.equal(openingTransition(snapshot, 'SKIP'), snapshot);
  }
});

test('a start state after the menu is clamped to the menu', () => {
  assert.equal(initialOpening(S.WAKE_UP).state, S.MAIN_MENU_IDLE);
  assert.equal(initialOpening('nonsense').state, S.INITIALIZING);
  assert.ok(TIMED_STATES.includes(S.WAKE_UP));
  assert.ok(!TIMED_STATES.includes(S.MAIN_MENU_IDLE));
  assert.ok(!TIMED_STATES.includes(S.SECOND_PHONE_RING));
});

test('?opening= modes, and QA harness URLs default to off', () => {
  assert.deepEqual(openingMode(''), { enabled: true, startAt: S.INITIALIZING });
  assert.deepEqual(openingMode('?opening=off'), { enabled: false, startAt: null });
  assert.deepEqual(openingMode('?opening=phone'), { enabled: true, startAt: S.BED_REVEAL });
  assert.deepEqual(openingMode('?opening=menu'), { enabled: true, startAt: S.MAIN_MENU_IDLE });
  assert.deepEqual(openingMode('?opening=phone_focus'), { enabled: true, startAt: S.PHONE_FOCUS });
  for (const query of ['?perf', '?benchmark', '?venue=bar', '?assetQA=x', '?simple', '?perf&venue=sushi', '?weddingDev=1'])
    assert.equal(openingMode(query).enabled, false, query);
  assert.equal(openingMode('?perf&opening=on').enabled, true);
  assert.equal(openingMode('?weddingDev=0').enabled, true);
  assert.equal(openingMode('?weddingDev=1&opening=on').enabled, true);
});
