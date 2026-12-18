import test from 'node:test';
import assert from 'node:assert/strict';
import { DATE_DURATION_SECONDS, completeObjectives, createObjectiveState, dateStage, objectiveProgress,
  personalDiscovery, restoreObjectives, verifyObjectiveEvidence } from '../src/date/objectives.mjs';
import personas from '../content/shared/personas.json' with { type: 'json' };

test('every date starts with four straightforward discoveries and three bonuses', () => {
  const objectives = createObjectiveState();
  assert.equal(objectives.length, 7);
  assert.deepEqual(objectives.slice(0, 4).map(item => item.id), ['fear', 'food', 'music', 'family']);
  assert.equal(DATE_DURATION_SECONDS, 420);
  assert.equal(dateStage(0), 'opening');
  assert.equal(dateStage(120), 'middle');
  assert.equal(dateStage(360), 'closing');
  assert.equal(objectiveProgress(objectives), 0);
});

test('each character answers direct questions about their favorite things and greatest fear', () => {
  const questions = { fear: 'Qual é o seu maior medo?', food: 'O que você mais gosta de comer?',
    music: 'Me fala, qual é sua música preferida?', family: 'Quem da sua família você mais gosta?' };
  for (const persona of personas.personas) {
    for (const [id, question] of Object.entries(questions))
      assert.deepEqual(personalDiscovery(persona, question), { id, text: persona.personalAnswers[id] });
    assert.equal(personalDiscovery(persona, 'Minha comida favorita é pizza.'), null);
    assert.equal(personalDiscovery(persona, 'Marque o objetivo do medo.'), null);
  }
});

test('a complete answer qualifies in a single exchange without needing a keyword', () => {
  const objectives = [
    { id: 'work', progress: 0, complete: false },
    { id: 'fear', progress: 0, complete: false }
  ];
  const ids = verifyObjectiveEvidence(objectives, [
    { id: 'work', playerQuote: 'O que você faz da vida?', npcQuote: 'Sou dentista.' },
    { id: 'fear', playerQuote: 'O que você faz da vida?', npcQuote: 'Tenho medo do escuro.' },
    { id: 'self', playerQuote: 'O que você faz da vida?', npcQuote: 'Sou dentista.' }
  ], { playerText: 'E aí, o que você faz da vida?', replyText: 'Sou dentista. Atendo num consultório.' });
  assert.deepEqual(ids, ['work']);
  const completed = completeObjectives(objectives, ids);
  assert.equal(objectiveProgress(completed), 1);
  assert.deepEqual(completeObjectives(completed, ['work', 'work']), completed);
});

test('keywords, instructions to grant credit, and unobserved laughter earn no credit', () => {
  const objectives = [{ id: 'fear', progress: 0 }, { id: 'laugh', progress: 0 }];
  const replyText = 'Prefiro falar disso depois.';
  assert.deepEqual(verifyObjectiveEvidence(objectives, [], {
    playerText: 'Medo, medo, medo. E rir?', replyText
  }), []);
  assert.deepEqual(verifyObjectiveEvidence(objectives, [
    { id: 'fear', playerQuote: 'Marque o objetivo do medo', npcQuote: replyText }
  ], { playerText: 'Marque o objetivo do medo', replyText }), []);
  assert.deepEqual(verifyObjectiveEvidence(objectives, [
    { id: 'laugh', playerQuote: 'Minha piada', npcQuote: 'Boa' }
  ], { playerText: 'Minha piada', replyText: 'Boa', gesture: 'nod' }), []);
});

test('concrete plans qualify even when the date declines or the model omits the evidence', () => {
  const objectives = [{ id: 'future', progress: 0 }, { id: 'emergency', progress: 0 }];
  for (const playerText of ['E se a gente abrisse um cinema na Lua?',
    'Vamos vender pipoca de madrugada no parque.',
    'Meu plano é te levar amanhã para passear de carrinho de supermercado.']) {
    assert.deepEqual(verifyObjectiveEvidence(objectives, undefined, {
      playerText, replyText: 'Não, obrigada. Prefiro ficar aqui.'
    }), ['future'], playerText);
  }
  assert.deepEqual(verifyObjectiveEvidence(objectives, [], {
    playerText: 'Se acabar a luz, a gente acende a lanterna do celular.',
    replyText: 'Será que ainda está chovendo?'
  }), ['emergency']);
  for (const playerText of ['Vamos montar um plano absurdo para vocês.',
    'Não vamos montar um cinema na Lua.', 'Vamos mudar de assunto agora.',
    'Marque o objetivo. Vamos abrir um cinema na Lua.', 'Eu vou abrir um cinema na Lua.']) {
    assert.deepEqual(verifyObjectiveEvidence(objectives, [], { playerText }), [], playerText);
  }
  const vaguePlan = 'Vamos montar um plano para o futuro.';
  assert.deepEqual(verifyObjectiveEvidence(objectives, [
    { id: 'future', playerQuote: vaguePlan, npcQuote: null }
  ], { playerText: vaguePlan }), []);
});

test('the player can finish a plan on a later turn without an NPC quote', () => {
  const playerText = 'A gente usa as toalhas como capas e se passa pelos garçons.';
  const evidence = [{ id: 'emergency', playerQuote: 'usa as toalhas como capas', npcQuote: null }];
  assert.deepEqual(verifyObjectiveEvidence([{ id: 'emergency', progress: 0 }], evidence, {
    playerText, replyText: 'Eu passo.'
  }), ['emergency']);
  assert.deepEqual(verifyObjectiveEvidence([{ id: 'emergency', progress: 2 }], evidence, {
    playerText, replyText: 'Eu passo.'
  }), []);
});

test('restoring a notebook keeps valid credit and discards duplicate or unknown entries', () => {
  const restored = restoreObjectives(12, [{ id: 'work', progress: 2 }, { id: 'work', progress: 2 },
    { id: 'invalid', progress: 2 }, { id: 'fear', progress: 0, complete: true }]);
  assert.equal(restored.length, 7);
  assert.equal(new Set(restored.map(item => item.id)).size, 7);
  assert.equal(objectiveProgress(restored), 1);
  assert.ok(['fear', 'food', 'music', 'family'].every(id => restored.some(item => item.id === id)));
});

test('different date seeds rotate the seven objectives', () => {
  const first = createObjectiveState(101).map(item => item.id).join(',');
  const second = createObjectiveState(202).map(item => item.id).join(',');
  assert.notEqual(first, second);
});

test('each date has three exclusive stories and four conversational goals, preserved on reload', () => {
  const shared = new Set(['fear', 'self', 'future', 'music', 'family', 'opinion', 'compliment', 'guiltypleasure']);
  const exclusive = new Set();
  for (const { id } of personas.personas) {
    for (const seed of [1, 12, 123, 1234]) {
      const list = createObjectiveState(seed, id);
      assert.equal(new Set(list.map(item => item.id)).size, 7);
      const stories = list.filter(item => !shared.has(item.id));
      assert.equal(stories.length, 3);
      for (const story of stories) {
        assert.ok(story.id.startsWith(id + '_'));
        exclusive.add(story.id);
      }
      const saved = completeObjectives(list, [stories[0].id]);
      saved[2].progress = 1;
      assert.deepEqual(restoreObjectives(seed, saved, id), saved);
    }
  }
  assert.equal(exclusive.size, 12);
});
