import test from 'node:test';
import assert from 'node:assert/strict';
import { OBJECTIVE_POOL, applyObjectiveState } from '../src/date/objectives.mjs';
import { JUDGE_COOLDOWN_MS, JUDGE_MIN_COMPLETE_CONFIDENCE, JUDGE_MIN_PROGRESS_CONFIDENCE,
  judgePrompt, judgeResponseSchema, mergeJudgeResults, objectiveRubrics, rubricFor, validateJudgeResults } from '../server/src/objective-judge.mjs';

const transcript = [
  { id: 1, player: 'O que você faz da vida?', npc: 'Sou dentista.' },
  { id: 2, player: 'Qual o seu maior medo?', npc: 'Tenho medo do escuro.' },
  { id: 3, player: 'E a gente, vai fazer o quê?', npc: 'Não sei.' }
];

test('every pooled objective has a rubric and there are no orphan rubrics', () => {
  const ids = OBJECTIVE_POOL.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(rubricFor(id), `missing rubric for ${id}`);
  for (const rubric of objectiveRubrics) assert.ok(ids.includes(rubric.id), `orphan rubric ${rubric.id}`);
});

test('the judge prompt cites turns with ids and teaches paraphrases from the rubric', () => {
  const prompt = judgePrompt({ transcript, objectives: [{ id: 'fear' }] });
  assert.match(prompt, /\[turno 1\] jogador: "O que você faz da vida\?"/);
  assert.match(prompt, /\[turno 2\] jogador: "Qual o seu maior medo\?" \| date: "Tenho medo do escuro\."/);
  assert.match(prompt, /Aceite sinônimos e respostas curtas, como “Altura\.”/);
  assert.match(prompt, /DO DATE \(evidência na fala do date\)/);
  assert.match(prompt, /O que NÃO conta/);
  // The opening line (no id) is never cited as evidence.
  const withoutIds = judgePrompt({ transcript: [{ player: '', npc: 'Oi, tudo bem?' }], objectives: [{ id: 'fear' }] });
  assert.doesNotMatch(withoutIds, /\[turno /);
});

test('the judge response schema is a strict results array', () => {
  assert.equal(judgeResponseSchema.type, 'object');
  assert.equal(judgeResponseSchema.additionalProperties, false);
  assert.deepEqual(judgeResponseSchema.required, ['results']);
  const item = judgeResponseSchema.properties.results.items;
  assert.deepEqual(item.required, ['id', 'progress', 'evidenceTurnIds', 'confidence']);
  assert.equal(item.properties.progress.minimum, 0);
  assert.equal(item.properties.progress.maximum, 2);
});

test('a valid judge result is accepted with its evidence turn ids', () => {
  const { results, rejected } = validateJudgeResults(
    [{ id: 'fear', progress: 2, evidenceTurnIds: [2], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([1, 2, 3]), current: new Map() });
  assert.deepEqual(rejected, []);
  assert.deepEqual(results, [{ id: 'fear', progress: 2, evidenceTurnIds: [2], confidence: 0.9 }]);
});

test('results outside the active set are rejected', () => {
  const { results, rejected } = validateJudgeResults(
    [{ id: 'work', progress: 2, evidenceTurnIds: [1], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([1]), current: new Map() });
  assert.deepEqual(results, []);
  assert.equal(rejected[0].reason, 'not_active');
});

test('completion is rejected when the cited turn does not exist', () => {
  const { results, rejected } = validateJudgeResults(
    [{ id: 'fear', progress: 2, evidenceTurnIds: [999], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([1, 2]), current: new Map() });
  assert.deepEqual(results, []);
  assert.equal(rejected[0].reason, 'no_evidence_turn');
});

test('low-confidence completion is demoted to partial and low-confidence partial dropped', () => {
  const mid = validateJudgeResults(
    [{ id: 'fear', progress: 2, evidenceTurnIds: [2], confidence: 0.6 }],
    { activeIds: new Set(['fear']), turnIds: new Set([2]), current: new Map() });
  assert.equal(mid.results[0].progress, 1);

  const low = validateJudgeResults(
    [{ id: 'fear', progress: 2, evidenceTurnIds: [2], confidence: 0.4 }],
    { activeIds: new Set(['fear']), turnIds: new Set([2]), current: new Map() });
  assert.deepEqual(low.results, []);
  assert.ok(JUDGE_MIN_PROGRESS_CONFIDENCE <= 0.6 && JUDGE_MIN_COMPLETE_CONFIDENCE > 0.6);
});

test('progress is monotonic: a downgrade is rejected', () => {
  const current = new Map([['fear', { progress: 2, judgedAt: 0 }]]);
  const { results, rejected } = validateJudgeResults(
    [{ id: 'fear', progress: 1, evidenceTurnIds: [2], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([2]), current });
  assert.deepEqual(results, []);
  assert.equal(rejected[0].reason, 'downgrade');
});

test('a non-upgrade inside the cooldown is dropped but an upgrade is kept', () => {
  const now = 1_000_000;
  const current = new Map([['fear', { progress: 1, judgedAt: now - 1000 }]]);
  const repeat = validateJudgeResults(
    [{ id: 'fear', progress: 1, evidenceTurnIds: [2], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([2]), current, now });
  assert.equal(repeat.rejected[0].reason, 'cooldown');

  const upgrade = validateJudgeResults(
    [{ id: 'fear', progress: 2, evidenceTurnIds: [2], confidence: 0.9 }],
    { activeIds: new Set(['fear']), turnIds: new Set([2]), current, now });
  assert.equal(upgrade.results[0].progress, 2);
  assert.ok(JUDGE_COOLDOWN_MS > 1000);
});

test('merge records progress monotonically and flips complete at progress 2', () => {
  const base = [
    { id: 'fear', progress: 0, complete: false, evidenceTurnIds: [], confidence: 0, judgedAt: 0 },
    { id: 'work', progress: 2, complete: true, evidenceTurnIds: [1], confidence: 0.9, judgedAt: 5 }
  ];
  const merged = mergeJudgeResults(base,
    [{ id: 'fear', progress: 1, evidenceTurnIds: [2], confidence: 0.7 }], 10);
  assert.deepEqual(merged.find(item => item.id === 'fear'),
    { id: 'fear', progress: 1, complete: false, evidenceTurnIds: [2], confidence: 0.7, judgedAt: 10 });
  // A stale downgrade never lowers an already-complete objective.
  const again = mergeJudgeResults(merged,
    [{ id: 'work', progress: 0, evidenceTurnIds: [1], confidence: 0.9 }], 20);
  assert.equal(again.find(item => item.id === 'work').complete, true);
  assert.equal(again.find(item => item.id === 'work').progress, 2);
});

test('the client applies authoritative state monotonically and never downgrades a local completion', () => {
  const objectives = [
    { id: 'fear', progress: 0, complete: false },
    { id: 'kindness', progress: 2, complete: true },
    { id: 'work', progress: 0, complete: false }
  ];
  const applied = applyObjectiveState(objectives, [
    { id: 'fear', progress: 2, complete: true },
    { id: 'kindness', progress: 0, complete: false }, // server does not know about the deterministic event
    { id: 'unknown', progress: 2, complete: true }
  ]);
  assert.equal(applied.find(item => item.id === 'fear').complete, true);
  assert.equal(applied.find(item => item.id === 'kindness').complete, true);
  assert.equal(applied.find(item => item.id === 'kindness').progress, 2);
  assert.equal(applied.find(item => item.id === 'work').progress, 0);
  assert.equal(applied.length, 3);
});
