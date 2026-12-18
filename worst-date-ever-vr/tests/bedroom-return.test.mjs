import test from 'node:test';
import assert from 'node:assert/strict';
import { resetBedroomOnReturn } from '../src/bedroom-return.mjs';
import { initialState, transition, PHASES } from '../src/game-machine.mjs';

const HUB_STATE = {
  ...initialState(), phase: PHASES.EXIT, avatarGender: 'male', preference: 'all',
  matchId: 'luiza', substance: 'none'
};

test('returning from a date keeps the bedroom hub phase so locomotion stays enabled', () => {
  let state = { ...HUB_STATE };
  let resets = 0;
  let recovered = 0;
  let repositioned = 0;
  const phone = {
    getState: () => state,
    reset() {
      resets++;
      state = transition(state, { type: 'RESET' });
    }
  };
  const didReset = resetBedroomOnReturn({
    newGame: false,
    leavePhone() { assert.fail('a normal date exit must not leave the phone reader'); },
    phone,
    recoverPhone() { recovered++; },
    reposition() { repositioned++; }
  });
  assert.equal(didReset, false);
  assert.equal(resets, 0, 'phone story is not reset to intro');
  assert.equal(state.phase, PHASES.EXIT, 'hub phase survives the date return');
  // main.js choosingMatch(): phase EXIT is not a phone-browsing phase.
  const choosingMatch = [PHASES.PREFERENCE, PHASES.BROWSE, PHASES.MATCH].includes(state.phase) ||
    (state.phase === PHASES.INTRO && false);
  assert.equal(choosingMatch, false, 'movement and teleport are not gated by choosingMatch');
  assert.equal(recovered, 0, 'the phone prop is not teleported away');
  assert.equal(repositioned, 0, 'the player keeps the bedroom position saved before the date');
});

test('a new game still resets the phone, phone prop and player position', () => {
  let state = { ...HUB_STATE };
  const calls = [];
  const phone = {
    getState: () => state,
    reset() {
      calls.push('phone.reset');
      state = transition(state, { type: 'RESET' });
    }
  };
  const didReset = resetBedroomOnReturn({
    newGame: true,
    leavePhone() { calls.push('leavePhone'); },
    phone,
    recoverPhone() { calls.push('recoverPhone'); },
    reposition() { calls.push('reposition'); }
  });
  assert.equal(didReset, true);
  assert.equal(state.phase, PHASES.INTRO, 'new game restarts the phone story');
  assert.deepEqual(calls, ['leavePhone', 'phone.reset', 'recoverPhone', 'reposition']);
});
