import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioDesign } from '../src/audio-design.mjs';
import { createInteractionAudioSubscriber } from '../src/interaction/interaction-audio-bus.mjs';
import { SAMPLE_CATALOG, sampleBanksForScope } from '../src/interaction/sample-library.mjs';

// One frame on Quest 2 at 72 Hz is 13.9 ms; the target is a sound that starts
// within that window of its physical event. The Web Audio glue must not add
// more than that. `playSampleBank` schedules `start(when)` a few ms ahead so a
// fresh node is click-free; this test pins that offset inside the budget.
const ONE_FRAME_MS = 14;

function parameter() {
  return {
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime(value) { this.value = value; }
  };
}

function audioNode() {
  return {
    connections: [],
    gain: parameter(), frequency: parameter(), Q: parameter(), delayTime: parameter(),
    pan: parameter(), detune: parameter(), playbackRate: parameter(),
    connect(target) { this.connections.push(target); return target; },
    disconnect() {}
  };
}

function fakeContext() {
  return {
    currentTime: 0,
    state: 'running',
    sampleRate: 48000,
    destination: audioNode(),
    decodeAudioData: async () => ({ duration: .5 }),
    createGain: () => audioNode(),
    createBiquadFilter: () => audioNode(),
    createDelay: () => audioNode(),
    createStereoPanner: () => audioNode(),
    createPanner: () => audioNode(),
    createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource() {
      const source = {
        loop: false, buffer: null, playbackRate: parameter(),
        startTimes: [],
        connect(target) { this.connections = [target]; return target; },
        disconnect() {},
        start(when) { this.startTimes.push(when); },
        stop() {}
      };
      return source;
    }
  };
}

test('sample playback schedules within one frame (no scheduling lookahead over 14 ms)', async () => {
  const ctx = fakeContext();
  const design = createAudioDesign({
    context: ctx,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  });
  // Preload a real one-shot bank so its buffer is decoded and `playSampleBank`
  // takes the recorded-sample path (not the silent cold-cache fallback).
  await design.preloadSamples('bedroom');

  const starts = [];
  const original = ctx.createBufferSource;
  ctx.createBufferSource = function () {
    const source = original.call(this);
    const originalStart = source.start;
    source.start = function (when) { starts.push(when); return originalStart.call(this, when); };
    return source;
  };

  const played = design.playSampleBank('mechanism.door-latch', { volume: .5 });
  assert.equal(played, true, 'the latch bank must play once its buffer is decoded');
  assert.equal(starts.length, 1, 'one buffer source starts');
  const lookaheadMs = (starts[0] - ctx.currentTime) * 1000;
  assert.ok(lookaheadMs >= 0 && lookaheadMs <= ONE_FRAME_MS,
    `scheduled lookahead ${lookaheadMs.toFixed(1)} ms must stay within one frame (${ONE_FRAME_MS} ms)`);
});

test('every one-shot bank is in the bedroom preload scope (no cold first play)', () => {
  const bedroom = new Set(sampleBanksForScope('bedroom'));
  const oneShots = Object.entries(SAMPLE_CATALOG.banks)
    .filter(([, bank]) => bank.loop === false)
    .map(([name]) => name);
  const missing = oneShots.filter(bank => !bedroom.has(bank));
  assert.deepEqual(missing, [], [
    `${missing.length} one-shot bank(s) are not preloaded for the bedroom:`,
    missing.join(', '),
    'Their first impact would fall back to the procedural synth.'
  ].join('\n'));
});

test('the bus forwards the audio clock to the resolver so scheduling uses event time', () => {
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    now: () => 12.5, onImpact: resolved => impacts.push(resolved)
  });
  const resolved = subscriber.handle('impact', {
    objectIdA: 'wde_78', materialA: 'ceramic', materialB: 'wood',
    normalSpeed: 4, massA: .23
  }, 12.5);
  assert.equal(resolved.play, true);
  // `resolved.time` must be the audio clock at the moment of the event, so the
  // runtime can schedule against the same timeline the event came from.
  assert.equal(resolved.time, 12.5);
  assert.equal(impacts.length, 1);
});

test('a break resolves immediately and is not delayed behind a group window', () => {
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    now: () => 1, onImpact: resolved => impacts.push(resolved)
  });
  const resolved = subscriber.handle('break', {
    objectId: 'wde_78', material: 'ceramic', normalSpeed: 6, point: [0, 0, 0]
  }, 1);
  assert.equal(resolved.play, true);
  assert.equal(resolved.break, true);
  assert.equal(resolved.time, 1);
  assert.equal(impacts.length, 1);
});
