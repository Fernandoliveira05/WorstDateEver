import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as flush } from 'node:timers/promises';
import WebSocket from 'ws';
import { createFirstDateServer } from '../server/src/first-date.mjs';
import { createDateDirector } from '../src/date/director.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const personas = content('personas').personas;
const catalog = content('events').events;
const dialogue = content('dialogue');
const fastEvents = { firstEventMinSeconds: 0, firstEventMaxSeconds: 0, checkMinSeconds: 1,
  checkMaxSeconds: 1, opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 6 };

const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A deterministic stand-in for the semantic judge provider. It "understands"
// meaning-preserving paraphrases: fear completes on any paraphrase of "tenho
// medo do escuro", and future completes only on a concrete plan. "Vou te matar
// com uma faca" matches neither, so it scores nothing — the whole point of
// removing the regex false positive from the authoritative path.
const fearParaphrases = ['tenho medo do escuro', 'nao gosto de lugar escuro',
  'fico nervosa no escuro', 'morro de medo de altura'];
const futurePlans = ['abrisse um cinema', 'vender pipoca', 'te levar amanha'];

function semanticJudgeProvider() {
  const calls = [];
  return {
    calls,
    provider: {
      async judge({ transcript, objectives, prompt }) {
        const active = new Set(objectives.map(item => item.id));
        calls.push({ transcript: transcript.map(item => ({ ...item })), prompt });
        const results = [];
        for (const turn of transcript) {
          const npc = normalize(turn.npc);
          const player = normalize(turn.player);
          if (active.has('fear') && fearParaphrases.some(phrase => npc.includes(phrase)))
            results.push({ id: 'fear', progress: 2, evidenceTurnIds: [turn.id], confidence: 0.9 });
          if (active.has('future') && futurePlans.some(phrase => player.includes(phrase)))
            results.push({ id: 'future', progress: 2, evidenceTurnIds: [turn.id], confidence: 0.9 });
        }
        return { results };
      }
    }
  };
}

function fixedJudgeProvider(results) {
  return {
    provider: {
      async judge() { return { results }; }
    }
  };
}

const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId: 'caio', substance: 'none' };
const world = objectives => ({ event: null, actors: [], held: [], dateStage: 'opening',
  timeRemaining: 400, objectives });
const drawn = [{ id: 'fear', progress: 0, complete: false },
  { id: 'future', progress: 0, complete: false },
  { id: 'work', progress: 0, complete: false }];

async function listen(server, t) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

async function openDate(base) {
  const response = await fetch(base + '/api/dates/park/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ avatarGender: 'female' })
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function speak(base, ticket, turnId, { text, objectives = drawn, actions = [] }) {
  const ws = new WebSocket(base.replace(/^http/, 'ws') + ticket.socketPath + '?token=' + ticket.token);
  const packets = [];
  ws.on('message', payload => packets.push(JSON.parse(payload.toString())));
  const closed = once(ws, 'close');
  await once(ws, 'open');
  const send = body => ws.send(JSON.stringify({ sessionId: ticket.sessionId, turnId, ...body }));
  send({ type: 'date.context', actions, world: world(objectives) });
  send({ type: 'audio.start', format: { encoding: 'pcm_s16le', sampleRateHz: 16000, channels: 1 } });
  ws.send(Buffer.alloc(6400, 0x13));
  send({ type: 'audio.end' });
  await closed;
  return packets;
}

function dialogueProvider(utterances, replies) {
  return {
    transcribe: async () => utterances.shift(),
    reply: async ({ text }) => ({
      text: replies.shift() ?? 'Entendi.',
      emotion: 'warm', gesture: 'nod', intent: 'smalltalk',
      memory: { facts: [], contradictions: [], topics: [] }
    })
  };
}

function fearOf(reply) {
  return reply?.objectiveState?.find(item => item.id === 'fear') ?? { progress: 0, complete: false };
}
function futureOf(reply) {
  return reply?.objectiveState?.find(item => item.id === 'future') ?? { progress: 0, complete: false };
}

test('the first reply includes the objective completed by the character’s own line', async t => {
  const judge = semanticJudgeProvider();
  const server = createFirstDateServer({ speech: null, judge: judge.provider, providers: dialogueProvider(
    ['Tem algo que te deixa nervosa?', 'Entendi.'],
    ['Tenho medo do escuro. Não gosto de lugar escuro.', 'Que bom.']) });
  const base = await listen(server, t);
  const ticket = await openDate(base);

  const first = await speak(base, ticket, 1, { text: 'Tem algo que te deixa nervosa?' });
  await flush(10);
  const second = await speak(base, ticket, 2, { text: 'Entendi.' });

  assert.equal(first.filter(packet => packet.type === 'npc.reply').length, 1);
  assert.ok(judge.calls[0].transcript.some(turn => turn.id === 1 && /medo do escuro/.test(turn.npc)));
  assert.deepEqual(fearOf(first.find(packet => packet.type === 'npc.reply').reply),
    { id: 'fear', progress: 2, complete: true });
  assert.equal(fearOf(second.find(packet => packet.type === 'npc.reply').reply).complete, true);
});

test('direct discovery questions answer and complete the objective on the same reply', async t => {
  const questions = ['Qual o seu prato favorito?', 'Qual é a sua música favorita?', 'Quem é seu parente favorito?'];
  const objectives = ['food', 'music', 'family'].map(id => ({ id, progress: 0, complete: false }));
  const server = createFirstDateServer({ speech: null, judge: fixedJudgeProvider([]).provider, providers: {
    transcribe: async () => questions.shift(),
    reply: async () => assert.fail('Direct questions use the character’s authored answer')
  } });
  const base = await listen(server, t);
  const ticket = await openDate(base);
  for (const [index, objective] of objectives.entries()) {
    const packets = await speak(base, ticket, index + 1, { objectives });
    const { reply } = packets.find(packet => packet.type === 'npc.reply');
    assert.equal(reply.text, personas[0].personalAnswers[objective.id]);
    assert.deepEqual(reply.objectiveState.filter(item => item.complete).map(item => item.id),
      objectives.slice(0, index + 1).map(item => item.id));
  }
});

test('"Vou te matar com uma faca" scores no future/plan and suppresses the regex fallback', async t => {
  const judge = semanticJudgeProvider();
  const server = createFirstDateServer({ speech: null, judge: judge.provider, providers: dialogueProvider(
    ['Vou te matar com uma faca.', 'Só estou bravo.'], ['Que isso?', 'Tudo bem.']) });
  const base = await listen(server, t);
  const ticket = await openDate(base);

  const first = await speak(base, ticket, 1, { text: 'Vou te matar com uma faca.' });
  await flush(10);
  const second = await speak(base, ticket, 2, { text: 'Só estou bravo.' });
  const reply = second.find(packet => packet.type === 'npc.reply').reply;

  assert.deepEqual(reply.objectiveIds ?? [], []);
  assert.equal(futureOf(reply).progress, 0);
  assert.equal(fearOf(reply).progress, 0);
});

test('a judge result citing a non-existent turn is rejected', async t => {
  const judge = fixedJudgeProvider([{ id: 'fear', progress: 2, evidenceTurnIds: [999], confidence: 0.9 }]);
  const server = createFirstDateServer({ speech: null, judge: judge.provider, providers: dialogueProvider(
    ['O que você faz da vida?', 'Entendi.'], ['Sou dentista.', 'Que bom.']) });
  const base = await listen(server, t);
  const ticket = await openDate(base);

  await speak(base, ticket, 1, { text: 'O que você faz da vida?' });
  await flush(10);
  const second = await speak(base, ticket, 2, { text: 'Entendi.' });
  assert.equal(fearOf(second.find(packet => packet.type === 'npc.reply').reply).progress, 0);
});

test('without judge config the fallback evidence path is unchanged and sends no objectiveState', async t => {
  const server = createFirstDateServer({ speech: null, judge: null, providers: dialogueProvider(
    ['Vou te matar com uma faca.'], ['Que isso?']) });
  const base = await listen(server, t);
  const ticket = await openDate(base);

  const packets = await speak(base, ticket, 1, { text: 'Vou te matar com uma faca.' });
  const reply = packets.find(packet => packet.type === 'npc.reply').reply;
  assert.equal(reply.objectiveState, undefined);
  // Today's regex fallback still credits "future" for this line — the exact
  // false positive the judge removes from the authoritative path.
  assert.deepEqual(reply.objectiveIds, ['future']);
});

test('the client director applies authoritative state and ignores the fallback objectiveIds', () => {
  const persona = personas.find(item => item.id === 'caio');
  const options = { sessionId: 'judge', seed: 130, persona, catalog, dialogue, eventConfig: fastEvents };
  const initial = createDateDirector(entry, options);
  initial.tick(7.5);
  const checkpoint = initial.snapshot();
  checkpoint.session.objectives = drawn;
  const director = createDateDirector(entry, { ...options, checkpoint });
  assert.equal(director.view().session.phase, 'dialogue');
  assert.ok(director.view().objectives.some(item => item.id === 'fear'));
  assert.ok(director.view().objectives.some(item => item.id === 'future'));

  const reply = { sessionId: 'srv', turnId: 1, personaId: 'caio', text: 'Tenho medo do escuro.',
    emotion: 'warm', gesture: 'nod', intent: 'smalltalk',
    relationshipDelta: { interest: 0, awkwardness: 0, patience: 0, safety: 0 },
    objectiveState: [{ id: 'fear', progress: 2, complete: true }],
    objectiveIds: ['future'] // a regex false positive that must be ignored in authoritative mode
  };
  assert.ok(director.remote(0, reply, 'Qual o seu maior medo?'));
  const view = director.view();
  assert.equal(view.objectives.find(item => item.id === 'fear').complete, true);
  assert.equal(view.objectives.find(item => item.id === 'future').complete, false);
  assert.equal(view.objectiveProgress, 1);
});

test('partial progress can advance to completion on the very next reply', async t => {
  const server = createFirstDateServer({ speech: null, judge: {
    async judge({ transcript }) {
      const { id } = transcript.at(-1);
      return { results: [{ id: 'fear', progress: id, evidenceTurnIds: [id], confidence: 0.9 }] };
    }
  }, providers: dialogueProvider(
    ['Que situação te deixa nervoso?', 'De quê, por exemplo?'], ['Alguns lugares me assustam.', 'Tenho medo do escuro.']) });
  const base = await listen(server, t);
  const ticket = await openDate(base);

  const first = await speak(base, ticket, 1, {});
  assert.equal(fearOf(first.find(packet => packet.type === 'npc.reply').reply).progress, 1);
  const second = await speak(base, ticket, 2, {});
  assert.equal(fearOf(second.find(packet => packet.type === 'npc.reply').reply).complete, true);
});

test('the reply that reaches the goal is visible before the ending', () => {
  const persona = personas.find(item => item.id === 'caio');
  const options = { sessionId: 'judge', seed: 130, persona, catalog, dialogue, eventConfig: fastEvents };
  const initial = createDateDirector(entry, options);
  initial.tick(7.5);
  const checkpoint = initial.snapshot();
  checkpoint.session.relationship.interest = 70;
  checkpoint.session.objectives = ['fear', 'future', 'work', 'self'].map(id =>
    ({ id, progress: id === 'fear' ? 0 : 2, complete: id !== 'fear' }));
  const director = createDateDirector(entry, { ...options, checkpoint });
  const reply = { sessionId: 'srv', turnId: 1, personaId: 'caio', text: 'Tenho medo do escuro.',
    emotion: 'warm', gesture: 'nod', intent: 'smalltalk', ttsRef: 'fear-audio',
    relationshipDelta: { interest: 0, awkwardness: 0, patience: 0, safety: 0 },
    objectiveState: [{ id: 'fear', progress: 2, complete: true }]
  };
  assert.ok(director.remote(0, reply, 'Qual o seu maior medo?'));
  director.tick(1 / 60);
  assert.equal(director.view().objectiveProgress, 4);
  assert.equal(director.view().caption, reply.text);
  assert.equal(director.view().speechRef, reply.ttsRef);
  assert.equal(director.view().canSpeak, false);
  director.tick(6);
  assert.equal(director.view().result, 'good');
});

test('status decisions leave the spoken reply and story credit intact', async t => {
  const delta = { interest: 4, awkwardness: -3, patience: 3, safety: 0 };
  const line = 'Ainda estudo Jornalismo na USP.';
  const server = createFirstDateServer({
    providers: dialogueProvider(['E a faculdade?'], [line]),
    judge: fixedJudgeProvider([{ id: 'caio_journalism', progress: 2, evidenceTurnIds: [1], confidence: .99 }]).provider,
    decideStatus: async () => delta
  });
  const base = await listen(server, t);
  const ticket = await openDate(base);
  const packets = await speak(base, ticket, 1, { objectives: ticket.objectives });
  const reply = packets.find(packet => packet.type === 'npc.reply').reply;
  assert.equal(reply.text, line);
  assert.equal(reply.gesture, 'nod');
  assert.deepEqual(reply.relationshipDelta, delta);
  assert.equal(reply.objectiveState.find(item => item.id === 'caio_journalism').complete, true);
});
