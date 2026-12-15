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
  let captureAttempts = 0;
  const track = { stop: () => tracksStopped++, addEventListener() {} };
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
    navigator: { mediaDevices: { getUserMedia: async () => {
      captureAttempts++;
      return { getTracks: () => [track] };
    } } }
  });
  const voice = createDateVoice({ handoff: {}, director: {} });
  voice.tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(voice.state().listening, true);
  voice.tick();
  voice.tick();
  assert.equal(resumeCalls, 1);
  voice.setPaused(true);
  assert.equal(track.enabled, false);
  voice.setPaused(false);
  assert.equal(track.enabled, true);

  voice.suspendInput();
  voice.tick();
  assert.equal(tracksStopped, 1);
  assert.equal(captureAttempts, 1);
  assert.equal(voice.state().inputSuspended, true);
  voice.resumeInput();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(captureAttempts, 2);
  assert.equal(voice.state().listening, true);

  const released = voice.release();
  await released;
  assert.equal(tracksStopped, 2);
  voice.resumeInput();
  voice.tick();
  assert.equal(captureAttempts, 2);
});

test('a player starting to speak takes priority over a pending NPC initiative', async t => {
  let microphone;
  const sockets = [];
  const replies = [];
  const connect = target => target;
  class AudioContext {
    state = 'running';
    destination = {};
    audioWorklet = { addModule: async () => {} };
    createGain() { return { gain: {}, connect }; }
    createMediaStreamSource() { return { connect, disconnect() {} }; }
    async close() {}
  }
  class AudioWorkletNode {
    port = {};
    connect = connect;
    constructor() { microphone = this.port; }
    disconnect() {}
  }
  class Socket extends EventTarget {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 0;
    bufferedAmount = 0;
    sent = [];
    constructor() {
      super();
      sockets.push(this);
      queueMicrotask(() => { this.readyState = Socket.OPEN; this.dispatchEvent(new Event('open')); });
    }
    send(data) { this.sent.push(typeof data === 'string' ? JSON.parse(data) : data); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const ticket = sessionId => ({ sessionId, token: 'ticket', socketPath: '/voice/' + sessionId });
  mockBrowser(t, {
    window: { isSecureContext: true, AudioWorkletNode },
    AudioContext, AudioWorkletNode, WebSocket: Socket,
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } },
    fetch: async () => ({ ok: true, json: async () => ticket('player') })
  });
  const view = { canSpeak: true, wantsInitiative: true,
    session: { phase: 'dialogue', turnSequence: 0 }, actions: [] };
  const voice = createDateVoice({
    handoff: { matchId: 'caio' }, ticket: ticket('park'),
    director: {
      view: () => view,
      deferInitiative() { view.wantsInitiative = false; },
      remote: (...args) => { replies.push(args); return true; }
    }
  });
  t.after(() => voice.release());
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const frame = amplitude => microphone.onmessage({ data: new Int16Array(320).fill(amplitude).buffer });
  voice.tick();
  await flush();
  voice.tick(true, true);
  assert.equal(voice.initiate(), false, 'playback blocks new initiatives');
  voice.tick(false, false);
  assert.equal(voice.initiate(), false, 'the player gets time after playback ends');
  view.wantsInitiative = true;
  frame(1600);
  assert.equal(voice.initiate(), false, 'a candidate syllable delays initiative');
  frame(0);
  assert.equal(voice.initiate(), true);
  await flush();
  const [initiative] = sockets;
  assert.equal(initiative.sent.at(-1).type, 'npc.initiate');
  frame(1600);
  initiative.onmessage({ data: JSON.stringify({ type: 'npc.reply', sessionId: 'park', turnId: 1,
    reply: { sessionId: 'park', turnId: 1, personaId: 'caio' } }) });
  initiative.close();
  assert.equal(replies.length, 0, 'the NPC waits while VAD confirms the syllable');
  for (let i = 0; i < 14; i++) frame(1600);
  await flush();
  assert.equal(voice.state().recording, true);
  assert.equal(replies.length, 0, 'the initiative never reaches playback');
  const player = sockets[1];
  assert.equal(player.sent[1].type, 'audio.start');
  assert.ok(player.sent.slice(2).filter(data => new Int16Array(data)[0] === 1600).length >= 15,
    'pre-roll preserves the first syllable');
  for (let i = 0; i < 50; i++) frame(0);
  assert.equal(voice.state().recording, true, 'a one-second pause leaves the turn open');
  frame(1600);
  for (let i = 0; i < 75; i++) frame(0);
  assert.equal(player.sent.at(-1).type, 'audio.end');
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
