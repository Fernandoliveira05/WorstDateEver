import test from 'node:test';
import assert from 'node:assert/strict';
import { DATE_DURATION_SECONDS, completeObjectives, createObjectiveState, dateStage, objectiveProgress,
  restoreObjectives, verifyObjectiveEvidence } from '../src/date/objectives.mjs';

test('the date has seven forgiving objectives and three timed stages', () => {
  const objectives = createObjectiveState();
  assert.equal(objectives.length, 7);
  assert.equal(DATE_DURATION_SECONDS, 420);
  assert.equal(dateStage(0), 'opening');
  assert.equal(dateStage(120), 'middle');
  assert.equal(dateStage(360), 'closing');
  assert.equal(objectiveProgress(objectives), 0);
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
});

test('different date seeds rotate the seven objectives', () => {
  const first = createObjectiveState(101).map(item => item.id).join(',');
  const second = createObjectiveState(202).map(item => item.id).join(',');
  assert.notEqual(first, second);
});
