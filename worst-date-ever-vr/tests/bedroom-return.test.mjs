import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneLocksMovement, resetBedroomOnReturn } from '../src/bedroom-return.mjs';
import { initialState, transition, PHASES } from '../src/game-machine.mjs';

const HUB_STATE = {
  ...initialState(), phase: PHASES.EXIT, avatarGender: 'male', preference: 'all',
  matchId: 'luiza', substance: 'none'
};

function fakePhone(calls) {
  let state = { ...HUB_STATE };
  return {
    get state() { return state; },
    reset() { calls.push('phone.reset'); state = transition(state, { type: 'RESET' }); }
  };
}

test('returning from a date resets the phone to pick a new match but leaves the player free to walk', () => {
  const calls = [];
  const phone = fakePhone(calls);
  const freeRoam = resetBedroomOnReturn({
    newGame: false,
    leavePhone() { assert.fail('a normal date exit must not leave the phone reader'); },
    phone,
    recoverPhone() { calls.push('recoverPhone'); },
    reposition() { assert.fail('the player keeps their bedroom position'); }
  });
  assert.equal(freeRoam, true);
  assert.deepEqual(calls, ['phone.reset', 'recoverPhone']);
  assert.equal(phone.state.phase, PHASES.INTRO, 'the phone offers a new match');
  assert.equal(phoneLocksMovement(phone.state.phase, false, freeRoam), false,
    'thumbstick and teleport work on the intro screen after a date');
});

test('a new game resets the phone, phone prop and player position and locks the intro', () => {
  const calls = [];
  const phone = fakePhone(calls);
  const freeRoam = resetBedroomOnReturn({
    newGame: true,
    leavePhone() { calls.push('leavePhone'); },
    phone,
    recoverPhone() { calls.push('recoverPhone'); },
    reposition() { calls.push('reposition'); }
  });
  assert.equal(freeRoam, false);
  assert.equal(phone.state.phase, PHASES.INTRO);
  assert.deepEqual(calls, ['leavePhone', 'phone.reset', 'recoverPhone', 'reposition']);
  assert.equal(phoneLocksMovement(PHASES.INTRO, false, freeRoam), true);
});

test('choosing a match always locks movement; the hub never does', () => {
  for (const phase of [PHASES.PREFERENCE, PHASES.BROWSE, PHASES.MATCH]) {
    assert.equal(phoneLocksMovement(phase, false, true), true, phase);
  }
  for (const phase of [PHASES.WAIT, PHASES.PREP, PHASES.EXIT, PHASES.AFTERMATH]) {
    assert.equal(phoneLocksMovement(phase, false, false), false, phase);
  }
  assert.equal(phoneLocksMovement(PHASES.INTRO, true, false), false, 'an overlay on the intro frees movement');
});
