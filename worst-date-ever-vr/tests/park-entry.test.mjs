import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createFirstDateServer } from '../server/src/first-date.mjs';
import { createDateVoice } from '../src/date/voice.js';
import { DATE_DRAFT_KEY, draftCheckpoint, isParkDate, loadDraftCheckpoint, openParkDateTicket, parkTicketFailureIsFatal } from '../src/date/park-entry.mjs';

const providers = {
  transcribe: async () => '',
  reply: async () => ({ text: 'Oi.', emotion: 'warm', gesture: 'nod', intent: 'smalltalk',
    memory: { facts: [], contradictions: [], topics: [] } })
};

async function listeningServer(t) {
  const server = createFirstDateServer({ providers, speech: null });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('POST /api/dates/park/start opens the fixed picnic session through the shared path', async t => {
  const base = await listeningServer(t);
  const response = await fetch(base + '/api/dates/park/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
  });
  assert.equal(response.status, 201);
  const ticket = await response.json();
  assert.equal(typeof ticket.sessionId, 'string');
  assert.ok(ticket.token);
  assert.equal(ticket.socketPath, '/v1/voice/session/' + ticket.sessionId);
  assert.equal(ticket.venueId, 'cafe');
  assert.equal(ticket.sceneVariant, 'picnic');
  assert.equal(ticket.personaId, 'caio');
  assert.equal(ticket.durationSeconds, 420);
  assert.equal(ticket.objectives.length, 7);
  for (const objective of ticket.objectives) {
    assert.equal(typeof objective.id, 'string');
    assert.equal(objective.progress, 0);
    assert.equal(objective.complete, false);
  }

  // The returned ticket is the same registered session the voice socket uses.
  const socket = new WebSocket(base.replace(/^http/, 'ws') + ticket.socketPath + '?token=' + ticket.token);
  await once(socket, 'open');
  socket.close();

  const invalid = await fetch(base + '/api/dates/park/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarGender: 'robot' })
  });
  assert.equal(invalid.status, 400);
});

test('a restarted Cloudflare quick tunnel still opens the park date', async t => {
  // Quick tunnels get a fresh hostname on every restart; the exact allowlist
  // used to answer 403 origin and the date never opened.
  const server = createFirstDateServer({ providers, speech: null, allowedOrigins: ['http://localhost:5173'] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const start = origin => fetch(base + '/api/dates/park/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({})
  });
  assert.equal((await start('https://brand-new-name-42.trycloudflare.com')).status, 201);
  assert.equal((await start('https://evil.example.com')).status, 403);
});

async function speakTurn(ticket, turnId) {
  const socket = new WebSocket(ticket.base.replace(/^http/, 'ws') + ticket.socketPath + '?token=' + ticket.token);
  const packets = [];
  socket.on('message', data => packets.push(JSON.parse(data.toString())));
  const closed = once(socket, 'close');
  await once(socket, 'open');
  const send = fields => socket.send(JSON.stringify({ sessionId: ticket.sessionId, turnId, ...fields }));
  send({ type: 'date.context', actions: [], world: { event: null, actors: [], held: [], objectives: [] } });
  send({ type: 'audio.start', format: { encoding: 'pcm_s16le', sampleRateHz: 16000, channels: 1 } });
  socket.send(Buffer.alloc(6400, 0x13));
  send({ type: 'audio.end' });
  await closed;
  return packets;
}

test('two park sessions never see each other\'s facts or transcript', async t => {
  const transcripts = ['fala da sessão A', 'fala da sessão B'];
  const seen = [];
  const server = createFirstDateServer({ speech: null, providers: {
    transcribe: async () => transcripts.shift(),
    reply: async ({ text, history, memory }) => {
      seen.push({ text, facts: memory.facts.slice(), players: history.map(entry => entry.player) });
      return { text: 'resposta ' + text, emotion: 'warm', gesture: 'nod', intent: 'smalltalk',
        memory: { facts: ['fato da ' + text], contradictions: [], topics: [] } };
    }
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const ticket = async () => ({
    ...(await (await fetch(base + '/api/dates/park/start', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()),
    base
  });
  const first = await ticket();
  const second = await ticket();
  assert.notEqual(first.sessionId, second.sessionId);
  await speakTurn(first, 1);
  await speakTurn(second, 1);
  assert.deepEqual(seen[0].facts, []);
  assert.deepEqual(seen[1].facts, [], 'session B must not inherit session A facts');
  assert.ok(!seen[1].players.includes('fala da sessão A'), 'session B must not inherit session A turns');
});

test('the park entry request forwards the optional avatar gender', async t => {
  const base = await listeningServer(t);
  const response = await fetch(base + '/api/dates/park/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarGender: 'male' })
  });
  assert.equal(response.status, 201);
  const ticket = await response.json();
  assert.equal(ticket.personaId, 'caio');
});

test('openParkDateTicket posts to the new endpoint and normalizes the ticket', async () => {
  const calls = [];
  const ticket = await openParkDateTicket({
    avatarGender: 'female',
    base: new URL('https://game.test/'),
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return { ok: true, json: async () => ({ sessionId: 'park-session', token: 'shh', socketPath: '/v1/voice/session/park-session' }) };
    }
  });
  assert.equal(calls[0].url, 'https://game.test/api/dates/park/start');
  assert.deepEqual(JSON.parse(calls[0].options.body), { avatarGender: 'female' });
  assert.deepEqual(ticket, { sessionId: 'park-session', token: 'shh',
    socketPath: '/v1/voice/session/park-session', next: 1 });
});

test('the coordinator park path never reads or restores a checkpoint draft', () => {
  const draft = { attempt: 'caio:female:all:none', snapshot: { session: { eventSeed: 7 } } };
  let reads = 0;
  const storage = {
    getItem(key) {
      reads++;
      assert.equal(key, DATE_DRAFT_KEY);
      return JSON.stringify(draft);
    }
  };
  assert.equal(isParkDate({ matchId: 'caio' }, { sceneVariant: 'picnic' }), true);
  assert.equal(loadDraftCheckpoint({ park: true, attempt: draft.attempt, storage }), undefined);
  assert.equal(reads, 0, 'a park date must not even read the old draft');
  assert.deepEqual(loadDraftCheckpoint({ park: false, attempt: draft.attempt, storage }), draft.snapshot);
  assert.equal(reads, 1);
  assert.equal(draftCheckpoint({ park: true, draft, attempt: draft.attempt }), undefined);
  assert.equal(draftCheckpoint({ park: false, draft, attempt: 'other' }), undefined);
});

test('createDateVoice reuses an already-issued park ticket without fetching a session', async t => {
  const sockets = [];
  const packets = [];
  let fetchCalls = 0;
  class FakeWebSocket {
    static OPEN = 1;
    static CLOSING = 2;
    constructor(url) {
      this.url = String(url);
      this.readyState = 0;
      this.listeners = {};
      sockets.push(this);
      queueMicrotask(() => {
        this.readyState = 1;
        for (const listener of this.listeners.open ?? []) listener();
      });
    }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    send(data) { packets.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
  }
  const originals = new Map();
  const install = (key, value) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  install('location', new URL('https://game.test/'));
  install('window', { isSecureContext: true, AudioWorkletNode: class {} });
  install('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  install('WebSocket', FakeWebSocket);
  install('fetch', async () => { fetchCalls++; throw new Error('a second session must not be requested'); });
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const view = { canSpeak: true, wantsInitiative: true,
    session: { phase: 'dialogue', turnSequence: 1 }, actions: [], reaction: '' };
  const voice = createDateVoice({
    handoff: { matchId: 'caio' },
    director: { view: () => view },
    observe: () => ({}),
    ticket: { sessionId: 'park-session', token: 'shh', socketPath: '/v1/voice/session/park-session' }
  });
  assert.equal(voice.initiate(true), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetchCalls, 0);
  assert.equal(sockets.length, 1);
  assert.match(sockets[0].url, /\/v1\/voice\/session\/park-session\?token=shh$/);
  assert.equal(packets[0].type, 'date.context');
  assert.equal(packets[1].type, 'npc.initiate');
  await voice.release();
});

test('a park backend without a voice provider falls back to the lazy session instead of blocking the date', () => {
  // A server that is up but has no provider answers 503 voice_disabled; an
  // unreachable server has no status at all. Both must still open the park.
  assert.equal(parkTicketFailureIsFatal(Object.assign(new Error('park_start_503'), { status: 503 })), false);
  assert.equal(parkTicketFailureIsFatal(new TypeError('Failed to fetch')), false);
  // Real misconfigurations still fail loudly.
  for (const status of [400, 403, 404, 500])
    assert.equal(parkTicketFailureIsFatal(Object.assign(new Error('park_start_' + status), { status })), true);
});
