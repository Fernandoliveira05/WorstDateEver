import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createDateMemory, createDateMemoryStore } from '../server/src/date-memory.mjs';

test('weighted events aggregate repeated player actions above environment noise', () => {
  const memory = createDateMemory('session-a', { openingLine: 'Oi, tudo bem?' });
  memory.recordEvent({ key: 'throw:strawberry', label: 'Jogou um morango', source: 'player',
    detail: 'O jogador jogou um morango no date.' });
  memory.recordEvent({ key: 'throw:strawberry', label: 'Jogou um morango', source: 'player',
    detail: 'O jogador jogou um morango no date.' });
  memory.recordEvent({ key: 'throw:strawberry', label: 'Jogou um morango', source: 'player',
    detail: 'O jogador jogou um morango no date.' });
  memory.recordEvent({ key: 'env:wind', label: 'O vento virou a toalha', source: 'environment' });
  memory.recordMoment({ type: 'uncomfortable', text: 'O date ficou constrangido.' });

  const rendered = memory.render({ turns: 8, events: 5 });
  assert.equal(rendered.events[0].key, 'throw:strawberry');
  assert.equal(rendered.events[0].count, 3);
  assert.match(rendered.events[0].text, /×3$/);
  assert.ok(rendered.events[0].weight > rendered.events[1].weight);
  assert.equal(rendered.notableMoments[0].type, 'uncomfortable');
  assert.match(rendered.eventSummary, /×3/);
});

test('the transcript ring keeps 96 turns and the prompt renders the last eight', () => {
  const memory = createDateMemory('session-b', { openingLine: 'Linha de abertura' });
  for (let i = 0; i < 100; i++) memory.addTurn({ player: 'jogador ' + i, npc: 'date ' + i });
  assert.equal(memory.turnCount, 96);
  const rendered = memory.render({ turns: 8 });
  assert.equal(rendered.history.length, 8);
  assert.deepEqual(rendered.history[0], { player: 'jogador 92', npc: 'date 92' });
  assert.deepEqual(rendered.history.at(-1), { player: 'jogador 99', npc: 'date 99' });
});

test('the judge transcript keeps turn ids but the dialogue render does not', () => {
  const memory = createDateMemory('session-judge', { openingLine: 'Oi, tudo bem?' });
  memory.addTurn({ id: 1, player: 'qual o seu medo', npc: 'tenho medo do escuro' });
  const transcript = memory.transcript({ turns: 8 });
  assert.equal(transcript[0].id, undefined); // opening line has no turn id
  assert.deepEqual(transcript[1], { id: 1, player: 'qual o seu medo', npc: 'tenho medo do escuro' });
  // The dialogue prompt view stays id-free so existing prompts are unchanged.
  assert.deepEqual(memory.render({ turns: 8 }).history[0], { player: '', npc: 'Oi, tudo bem?' });
});

test('older-turn summary is a pluggable placeholder hook', () => {
  const memory = createDateMemory('session-c', { summarizeOlder: turns => 'resumo de ' + turns.length + ' falas' });
  for (let i = 0; i < 12; i++) memory.addTurn({ player: 'p' + i, npc: 'n' + i });
  const rendered = memory.render({ turns: 4 });
  assert.equal(rendered.summaryOfOlder, 'resumo de 8 falas');
  // The hook is not called again until the transcript ring changes.
  assert.equal(memory.render({ turns: 4 }).summaryOfOlder, 'resumo de 8 falas');
});

test('facts and contradictions are deduplicated and bounded per session', () => {
  const memory = createDateMemory('session-d');
  memory.merge({ facts: ['gosta de sushi', 'gosta de sushi', 'tem um gato'], contradictions: ['disse que não bebe'] });
  memory.merge({ facts: ['tem um gato'], topics: ['comida', 'comida'] });
  assert.deepEqual(memory.facts, ['gosta de sushi', 'tem um gato']);
  assert.deepEqual(memory.contradictions, ['disse que não bebe']);
  assert.deepEqual(memory.topics, ['comida']);
});

test('date memories are isolated by session id', () => {
  const first = createDateMemory('lease-1');
  const second = createDateMemory('lease-2');
  first.addTurn({ player: 'segredo do primeiro', npc: 'ok' });
  first.merge({ facts: ['fato só da primeira sessão'] });
  first.recordEvent({ key: 'physical:impact_hard', label: 'Pancada', source: 'player' });
  assert.equal(second.render().history.length, 0);
  assert.deepEqual(second.render().memory.facts, []);
  assert.deepEqual(second.render().events, []);
  assert.deepEqual(first.render().memory.facts, ['fato só da primeira sessão']);
});

test('store release deletes a memory immediately and expiry fires on its own timer', async () => {
  const store = createDateMemoryStore({ ttlMs: 25 });
  const permanent = store.open('released');
  permanent.addTurn({ player: 'oi', npc: 'olá' });
  assert.equal(store.size(), 1);
  assert.equal(store.release('released'), true);
  assert.equal(store.get('released'), null);
  assert.equal(permanent.ended, true);

  const expiring = store.open('expiring');
  assert.equal(store.get('expiring'), expiring);
  await delay(60);
  assert.equal(store.get('expiring'), null);
  assert.equal(store.size(), 0);
  assert.equal(expiring.isExpired(), true);
  store.close();
});
