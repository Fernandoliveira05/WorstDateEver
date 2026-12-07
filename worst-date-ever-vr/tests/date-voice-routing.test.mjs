import test from 'node:test';
import assert from 'node:assert/strict';
import { createDateVoice } from '../src/date/voice.js';

test('manual speech recognition orders from the venue catalog and drops a stale transcript', async t => {
  let recognition;
  class Recognition {
    constructor() { recognition = this; }
    start() {}
    abort() {}
  }
  for (const [key, value] of Object.entries({
    window: { isSecureContext: true, SpeechRecognition: Recognition },
    location: new URL('https://game.test/'),
    navigator: {},
    WebSocket: { OPEN: 1, CLOSING: 2 }
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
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
