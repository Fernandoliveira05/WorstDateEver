import test from 'node:test';
import assert from 'node:assert/strict';
import { statusDelta, createStatusDecisions } from '../server/src/date-status.mjs';

const choice = (choice, confidence = .95) => ({ type: 'choice', choice, confidence });
const attentive = { interest: choice('gain_big'), awkwardness: choice('lose'),
  patience: choice('gain'), safety: choice('neutral') };

test('the same scale rewards connection, stops repeated gains and keeps penalties', () => {
  assert.deepEqual(statusDelta(attentive), { interest: 8, awkwardness: -3, patience: 3, safety: 0 });
  assert.deepEqual(statusDelta({ ...attentive, safety: choice('lose') }, true),
    { interest: 0, awkwardness: 0, patience: 0, safety: -5 });
  assert.deepEqual(statusDelta({ interest: choice('lose_big'), awkwardness: choice('gain_big'),
    patience: choice('lose_big'), safety: choice('lose_big') }),
    { interest: -9, awkwardness: 8, patience: -9, safety: -10 });
});

test('uncertain answers are neutral and malformed responses fall back', () => {
  assert.equal(statusDelta({ ...attentive, interest: choice('gain', .2) }).interest, 0);
  assert.equal(statusDelta({ ...attentive, safety: choice('other') }), null);
  assert.equal(statusDelta({}), null);
  assert.equal(createStatusDecisions({}), null);
});

test('the Decisions payload contains only scoring questions and recent dialogue', async t => {
  let request;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
    request = JSON.parse(options.body);
    return Response.json({ answers: attentive });
  });
  const decide = createStatusDecisions({ GEMINI_API_KEY: 'test' });
  const history = Array.from({ length: 6 }, (_, i) => ({ player: String(i) }));
  const delta = await decide({ persona: { prompt: 'Rafa' }, text: 'E seu pai?', history });
  assert.deepEqual(Object.keys(request.questions), ['interest', 'awkwardness', 'patience', 'safety']);
  assert.deepEqual(JSON.parse(request.input), { perfil: 'Rafa', historico: history.slice(-4), falaAtual: 'E seu pai?' });
  assert.deepEqual(delta, statusDelta(attentive));
});
