import test from 'node:test';
import assert from 'node:assert/strict';
import { createDateVoice } from '../src/date/voice.js';

function mockBrowser(t, globals) {
  for (const [key, value] of Object.entries({ location: new URL('https://game.test/'), ...globals })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
}

test('manual speech recognition orders from the venue catalog and drops a stale transcript', async t => {
  let recognition;
  class Recognition {
    constructor() { recognition = this; }
    start() {}
    abort() {}
  }
  mockBrowser(t, {
    window: { isSecureContext: true, SpeechRecognition: Recognition },
    navigator: {},
    WebSocket: { OPEN: 1, CLOSING: 2 }
  });
  const view = { canSpeak: false, session: { phase: 'dialogue', venueId: 'bistro', turnSequence: 3 }, actions: [] };
  const accepted = [];
  const date = createDateVoice({
    handoff: { matchId: 'bia' },
    director: {
      view: () => view,
      acceptOrder(sequence, itemId, reference) {
        accepted.push({ sequence, itemId, reference });
        return true;
      },
      remote() { assert.fail('a waiter turn went to the date'); }
    },
    observe: () => ({ menu: { waiterNearby: true } })
  });
  t.after(() => date.release());
  date.toggle();
  assert.equal(recognition.lang, 'pt-BR');
  assert.equal(date.state().recording, true);
  recognition.onresult({ results: [[{ transcript: 'Risoto, por favor' }]] });
  assert.equal(date.state().recording, false);
  assert.match(date.state().message, /Pedido anotado/);
  assert.deepEqual(accepted, [{ sequence: 3, itemId: 'bistro-risoto', reference: 'browser:1' }]);

  date.toggle();
  view.session.phase = 'ending';
  recognition.onresult({ results: [[{ transcript: 'Risoto' }]] });
  assert.equal(date.state().busy, false);
  assert.equal(accepted.length, 1);
});

test('microphone acquisition and release do not depend on resuming an audio context', async t => {
  let tracksStopped = 0, resumeCalls = 0;
  const connect = target => target;
  class AudioContext {
    state = 'suspended';
    destination = {};
    audioWorklet = { addModule: async () => {} };
    resume() {
      resumeCalls++;
      return new Promise(() => {});
    }
    close() { return Promise.resolve(); }
    createGain() { return { gain: {}, connect }; }
    createMediaStreamSource() { return { connect, disconnect() {} }; }
  }
  class AudioWorkletNode {
    port = {};
    connect = connect;
    disconnect() {}
  }
  mockBrowser(t, {
    window: { isSecureContext: true, AudioWorkletNode },
    AudioContext, AudioWorkletNode,
    navigator: { mediaDevices: { getUserMedia: async () => ({
      getTracks: () => [{ stop: () => tracksStopped++, addEventListener() {} }]
    }) } }
  });
  const voice = createDateVoice({ handoff: {}, director: {} });
  voice.tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(voice.state().listening, true);
  voice.tick();
  voice.tick();
  assert.equal(resumeCalls, 1);
  const released = voice.release();
  assert.equal(tracksStopped, 1);
  await released;
});

test('a recognised order survives an action that lands during transcription', async t => {
  let recognition;
  class Recognition {
    constructor() { recognition = this; }
    start() {}
    abort() {}
  }
  mockBrowser(t, {
    window: { isSecureContext: true, SpeechRecognition: Recognition },
    navigator: {},
    WebSocket: { OPEN: 1, CLOSING: 2 }
  });
  const view = { canSpeak: false, session: { phase: 'dialogue', venueId: 'bistro', turnSequence: 3 }, actions: [] };
  const accepted = [];
  const date = createDateVoice({
    handoff: { matchId: 'bia' },
    director: {
      view: () => view,
      acceptOrder(sequence, itemId, reference) { accepted.push({ sequence, itemId, reference }); return true; },
      remote() { assert.fail('a waiter turn went to the date'); }
    },
    observe: () => ({ menu: { waiterNearby: true } })
  });
  t.after(() => date.release());
  date.toggle();
  // The player bumps the date while the transcript is still being produced.
  view.actions = [{ eventId: 'bump', choiceId: 'shove' }];
  recognition.onresult({ results: [[{ transcript: 'Risoto, por favor' }]] });
  assert.match(date.state().message, /Pedido anotado/);
  assert.deepEqual(accepted.map(order => order.itemId), ['bistro-risoto']);
});
