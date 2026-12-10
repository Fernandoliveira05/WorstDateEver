import test from 'node:test';
import assert from 'node:assert/strict';
import { outputContext, mediaPlayer, unlockGameAudio } from '../src/game-audio.js';

test('VR entry primes both persistent media players and resumes their shared game context', async t => {
  class Context {
    state = 'suspended';
    async resume() { this.state = 'running'; }
  }
  class Player {
    paused = true;
    plays = 0;
    getAttribute() { return this.src; }
    removeAttribute() { delete this.src; }
    async play() { this.plays++; this.paused = false; }
    pause() { this.paused = true; }
  }
  globalThis.AudioContext = Context;
  globalThis.Audio = Player;
  t.after(() => { delete globalThis.AudioContext; delete globalThis.Audio; });
  const context = outputContext();
  const laugh = mediaPlayer('laugh');
  laugh.src = '/guest-laugh.mp3';
  unlockGameAudio();
  const speech = mediaPlayer('speech');
  speech.src = '/opening.mp3';
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.state, 'running');
  assert.equal(speech.src, '/opening.mp3');
  assert.equal(laugh.src, '/guest-laugh.mp3');
  context.state = 'suspended';
  unlockGameAudio();
  assert.equal(outputContext(), context);
  assert.equal(context.state, 'running');
  assert.equal(laugh.plays, 1);
  assert.equal(speech.plays, 1);
});
