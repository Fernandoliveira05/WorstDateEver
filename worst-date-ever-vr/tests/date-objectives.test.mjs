import test from 'node:test';
import assert from 'node:assert/strict';
import { DATE_DURATION_SECONDS, createObjectiveState, dateStage, objectiveProgress, selectObjectives, updateObjectives } from '../src/date/objectives.mjs';

test('the date has seven forgiving objectives and three timed stages', () => {
  const objectives = createObjectiveState();
  assert.equal(objectives.length, 7);
  assert.equal(DATE_DURATION_SECONDS, 420);
  assert.equal(dateStage(0), 'opening');
  assert.equal(dateStage(120), 'middle');
  assert.equal(dateStage(360), 'closing');
  assert.equal(objectiveProgress(objectives), 0);
});

test('objective progress needs a built conversation instead of a single abrupt keyword', () => {
  // Use a deterministic catalog slice that contains the objectives exercised here.
  let objectives = [
    { id: 'work', progress: 0, complete: false },
    { id: 'fear', progress: 0, complete: false },
    ...selectObjectives(12).filter(item => !['work', 'fear'].includes(item.id)).slice(0, 5)
  ];
  objectives = updateObjectives(objectives, { playerText: 'Qual é o seu trabalho?', replyText: 'Trabalho com design.' });
  assert.equal(objectives.find(item => item.id === 'work').progress, 2);
  assert.equal(objectiveProgress(objectives), 1);

  objectives = updateObjectives(objectives, { playerText: 'Qual é o seu maior medo?', replyText: 'Prefiro falar disso depois.' });
  assert.equal(objectives.find(item => item.id === 'fear').progress, 1);
  assert.equal(objectiveProgress(objectives), 1);
});

test('different date seeds rotate the seven objectives', () => {
  const first = createObjectiveState(101).map(item => item.id).join(',');
  const second = createObjectiveState(202).map(item => item.id).join(',');
  assert.notEqual(first, second);
});
