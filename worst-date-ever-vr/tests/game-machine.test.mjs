import test from 'node:test';
import assert from 'node:assert/strict';
import { PHASES, SUBSTANCES, initialState, storyTime, transition, validateSave } from '../src/game-machine.mjs';
import { eligibleProfiles } from '../src/profiles.mjs';
import { validateSceneHandoff } from '../src/date/session-core.mjs';

const step = (state, type, value) => transition(state, { type, value });
const matched = () => [
  ['START'], ['CHOOSE_AVATAR', 'male'], ['CHOOSE_PREFERENCE', 'all'], ['LIKE_PROFILE']
].reduce((state, [type, value]) => step(state, type, value), initialState());

test('new game begins before any personal data is chosen', () => {
  assert.equal(initialState().phase, PHASES.INTRO);
  assert.equal(initialState().avatarGender, null);
});

test('gender is separate from preference; the park slice falls back to Caio', () => {
  let state = step(initialState(), 'START');
  state = step(state, 'CHOOSE_AVATAR', 'female');
  state = step(state, 'CHOOSE_PREFERENCE', 'women');
  assert.equal(state.phase, PHASES.BROWSE);
  // Only the park date is playable; a preference with no playable match keeps
  // a non-empty deck instead of showing an empty browse card.
  assert.deepEqual(eligibleProfiles(state.preference).map(person => person.id), ['caio']);
  assert.equal(eligibleProfiles(state.preference, { playableOnly: false }).length, 2);
  state = step(state, 'LIKE_PROFILE');
  assert.equal(state.matchId, 'caio');
  assert.equal(state.phase, PHASES.MATCH);
  // The saved preference follows the playable fallback so the handoff validates.
  const handoff = step(step(state, 'ADVANCE_TIME'), 'CHOOSE_SUBSTANCE', 'none');
  assert.equal(handoff.phase, PHASES.EXIT);
  assert.equal(validateSceneHandoff(handoff), true);
});

test('all preference exposes the authored park date and keeps the full catalog', () => {
  assert.deepEqual(eligibleProfiles('all').map(person => person.id), ['caio']);
  const values = eligibleProfiles('all', { playableOnly: false });
  assert.equal(values.length, 4);
  assert.equal(new Set(values.map(p => p.archetype)).size, 4);
});

test('profile skip wraps in the full authored deck', () => {
  let s = step(step(step(initialState(), 'START'), 'CHOOSE_AVATAR', 'male'), 'CHOOSE_PREFERENCE', 'men');
  s = transition(s, { type: 'SKIP_PROFILE' }, { playableOnly: false });
  assert.equal(s.profileIndex, 1);
  s = transition(s, { type: 'SKIP_PROFILE' }, { playableOnly: false });
  assert.equal(s.profileIndex, 0);
});

test('the match button goes straight to the night hub instead of a wait screen', () => {
  const matchedState = matched();
  assert.equal(matchedState.phase, PHASES.MATCH);
  const hub = step(matchedState, 'ADVANCE_TIME');
  assert.equal(hub.phase, PHASES.PREP);
  assert.equal(storyTime(hub.phase, hub.windowTime), 2);
  assert.ok(validateSave(hub));
});

test('DMT routes to a bedroom-only ending rather than the date handoff', () => {
  let s = step(matched(), 'ADVANCE_TIME');
  s = step(s, 'CHOOSE_SUBSTANCE', 'dmt');
  assert.equal(s.phase, PHASES.AFTERMATH);
  assert.equal(s.substance, 'dmt');
  assert.ok(validateSave(s));
});

test('none and alcohol route to next-scene handoff; invalid actions do not mutate', () => {
  let s = initialState();
  assert.equal(step(s, 'LIKE_PROFILE'), s);
  s = step(matched(), 'ADVANCE_TIME');
  s = step(s, 'CHOOSE_SUBSTANCE', 'alcohol');
  assert.equal(s.phase, PHASES.EXIT);
  assert.ok(validateSave(s));
  assert.equal(step(s, 'CHOOSE_SUBSTANCE', 'beer'), s);
  assert.equal(step(s, 'CHOOSE_SUBSTANCE', 'none').phase, PHASES.EXIT, 'legacy EXIT can repick');
  assert.deepEqual(step(s, 'RESET'), initialState());
});

test('a legacy WAIT save lands on the hub and can choose the item there', () => {
  const wait = { ...matched(), phase: PHASES.WAIT };
  assert.ok(validateSave(wait));
  assert.equal(step(wait, 'FEEL_ANXIOUS').phase, PHASES.PREP);
  // Older saves can go straight from WAIT to the date handoff too.
  assert.equal(step(wait, 'CHOOSE_SUBSTANCE', 'none').phase, PHASES.EXIT);
});

test('pre-hub saves without the new fields still validate', () => {
  const legacy = {
    schemaVersion: 1, phase: PHASES.WAIT, avatarGender: 'male', preference: 'all',
    profileIndex: 0, matchId: 'caio', substance: 'alcohol', candy: null
  };
  assert.ok(validateSave(legacy));
});

test('storyTime forces night from the hub onward, even with an old windowTime', () => {
  for (const phase of [PHASES.WAIT, PHASES.PREP, PHASES.EXIT, PHASES.AFTERMATH]) {
    for (const windowTime of [0, 1, 2]) assert.equal(storyTime(phase, windowTime), 2);
  }
  assert.equal(storyTime(PHASES.MATCH, 0), 0);
  assert.equal(storyTime(PHASES.MATCH, 1), 1);
  assert.equal(storyTime(PHASES.BROWSE, 2), 2);
  assert.equal(storyTime(PHASES.MATCH, undefined), 0);
  assert.equal(storyTime(PHASES.MATCH, 9), 0);
});

test('the desk tray picks a hidden substance without showing it in the hub', () => {
  let s = step(matched(), 'ADVANCE_TIME');
  assert.equal(s.prep, 0);
  // PreparationItem 1-4 from the 3D tray maps directly to SUBSTANCES indexes.
  for (let index = 1; index < SUBSTANCES.length; index++) {
    s = step(s, 'SET_SUBSTANCE', index);
    assert.equal(s.prep, index);
  }
  assert.equal(step(s, 'SET_SUBSTANCE', 9), s);
  const matchedState = { ...s, phase: PHASES.MATCH };
  assert.equal(step(matchedState, 'SET_SUBSTANCE', 1), matchedState, 'only the hub accepts a pick');
  assert.equal(step(s, 'SET_SUBSTANCE', SUBSTANCES[3]).prep, 3);
  assert.equal(step(s, 'CYCLE_SUBSTANCE', 1), s, 'the phone arrows no longer cycle substances');
});

test('malformed saves are not accepted', () => {
  assert.equal(validateSave(null), false);
  assert.equal(validateSave({ ...initialState(), phase: 'unknown' }), false);
  assert.equal(validateSave({ ...initialState(), phase: PHASES.MATCH, matchId: null }), false);
  assert.equal(validateSave({ ...initialState(), profileIndex: -1 }), false);
  assert.equal(validateSave({ ...initialState(), prep: 9 }), false);
  assert.equal(validateSave({ ...initialState(), appearance: 3 }), false);
  assert.equal(validateSave({ ...initialState(), windowTime: 3 }), false);
});
