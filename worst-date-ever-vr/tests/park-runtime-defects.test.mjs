import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAudioDesign, resolveAmbience, venueAudioRoom } from '../src/audio-design.mjs';
import { PARK_VENUE_ID } from '../src/date/park-entry.mjs';

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

function parameter() {
  return {
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; }
  };
}
function audioNode() {
  return {
    connections: [], gain: parameter(), frequency: parameter(), Q: parameter(), delayTime: parameter(),
    threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter(),
    connect(target) { this.connections.push(target); return target; }, disconnect() {}
  };
}
function fakeContext() {
  return {
    currentTime: 0, state: 'running', sampleRate: 48000, destination: audioNode(),
    decodeAudioData: async () => ({ duration: 20 }),
    createGain: audioNode, createBiquadFilter: audioNode, createDelay: audioNode,
    createBufferSource() {
      return { loop: false, buffer: null, playbackRate: parameter(),
        connect(target) { return target; }, disconnect() {}, start() {}, stop() {} };
    }
  };
}

// --- A: park ambience -----------------------------------------------------

test('A: the park session venue resolves to the picnic sound design, not the café one', () => {
  assert.equal(PARK_VENUE_ID, 'cafe', 'the park session venue id is still cafe');
  assert.equal(venueAudioRoom(PARK_VENUE_ID), 'picnic');
  for (const id of ['sushi', 'bistro', 'bar']) assert.equal(venueAudioRoom(id), id);
  const samples = resolveAmbience(venueAudioRoom(PARK_VENUE_ID)).map(entry => entry.sample).filter(Boolean);
  for (const sample of ['ambience.park.birds', 'ambience.park.visitors', 'ambience.park.traffic', 'ambience.park.joggers'])
    assert.ok(samples.includes(sample), `${sample} is part of the park ambience`);
});

test('A: startAmbience for the park starts the bed plus every positional emitter', async () => {
  const design = createAudioDesign({
    context: fakeContext(),
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  });
  const handle = design.startAmbience(venueAudioRoom(PARK_VENUE_ID), { resolveAnchor: () => null });
  await new Promise(resolve => setTimeout(resolve, 20));
  const started = handle.emitters.map(entry => entry.sample ?? entry.source);
  // bed + wind + 3 birds + visitors + traffic + 2 joggers
  assert.equal(handle.state.started, 9, JSON.stringify(started));
  assert.ok(started.some(source => String(source).includes('park-spring')), 'the louder park bed plays');
  assert.equal(started.filter(sample => sample === 'ambience.park.birds').length, 3);
  assert.equal(started.filter(sample => sample === 'ambience.park.joggers').length, 2);
  handle.stop();
});

test('A: main.js keys the venue ambience by the audio room, never the raw session venue', () => {
  assert.match(mainSource, /beginVenueAmbience\(stage, venueAudioRoom\(date\?\.getView\(\)\?\.session\?\.venueId\)\)/);
  assert.doesNotMatch(mainSource, /beginVenueAmbience\(stage, date\?\.getView\(\)\?\.session\?\.venueId\)/);
});
