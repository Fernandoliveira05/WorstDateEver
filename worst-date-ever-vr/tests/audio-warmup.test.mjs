import test from 'node:test';
import assert from 'node:assert/strict';
import { prewarmAudioContext } from '../src/audio-warmup.mjs';

test('prewarming constructs and closes one AudioContext', () => {
  let constructed = 0, closed = 0;
  class FakeAudioContext {
    constructor() { constructed++; }
    close() { closed++; }
  }
  assert.equal(prewarmAudioContext({ AudioContext: FakeAudioContext }), true);
  assert.equal(constructed, 1);
  assert.equal(closed, 1);
  assert.equal(prewarmAudioContext({}), false, 'no AudioContext is not an error');
  class Broken { constructor() { throw new Error('no device'); } }
  assert.equal(prewarmAudioContext({ AudioContext: Broken }), false);
});
