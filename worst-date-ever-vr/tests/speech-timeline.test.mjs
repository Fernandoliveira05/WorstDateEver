import test from 'node:test';
import assert from 'node:assert/strict';
import { alignmentDuration, characterAt, decodeBase64, envelopeLevel,
  estimateSpeechDuration, normalizeAlignment, smoothLevel } from '../src/date/speech-timeline.js';

test('base64 audio decodes to the original bytes', () => {
  const bytes = Buffer.from([0, 1, 2, 250, 255]);
  assert.deepEqual(decodeBase64(bytes.toString('base64')), new Uint8Array(bytes));
  assert.equal(decodeBase64('').length, 0);
  assert.equal(decodeBase64(null).length, 0);
  assert.equal(decodeBase64('%%%').length, 0, 'invalid input yields empty bytes');
});

test('alignment fields are normalized from the server and raw API shapes', () => {
  const expected = { characters: ['O', 'i', '!'], starts: [0, .12, .3], ends: [.12, .3, .42] };
  assert.deepEqual(normalizeAlignment(expected), expected);
  assert.deepEqual(normalizeAlignment({ characters: ['O', 'i', '!'],
    character_start_times_seconds: [0, .12, .3],
    character_end_times_seconds: [.12, .3, .42] }), expected);
  assert.equal(normalizeAlignment(null), null);
  assert.equal(normalizeAlignment({ characters: ['O'], starts: [0] }), null, 'needs parallel arrays');
  assert.equal(normalizeAlignment({ characters: [], starts: [], ends: [] }), null);
});

test('alignment duration and character lookup follow the timeline', () => {
  const alignment = { characters: ['O', 'i', '!'], starts: [0, .12, .3], ends: [.12, .3, .42] };
  assert.equal(alignmentDuration(alignment), .42);
  assert.equal(alignmentDuration(null), null);
  assert.equal(characterAt(alignment, 0), 0);
  assert.equal(characterAt(alignment, .2), 1);
  assert.equal(characterAt(alignment, .35), 2);
  assert.equal(characterAt({ characters: ['a', 'b'], starts: [0, .5], ends: [.1, .6] }, .3), -1,
    'gaps between characters are silent');
  assert.equal(characterAt(alignment, .5), -1);
  assert.equal(characterAt(null, .1), -1);
});

test('loudness smoothing rises faster than it falls and stays in 0..1', () => {
  assert.equal(smoothLevel(0, 1), .5);
  assert.ok(smoothLevel(1, 0) > .8, 'release is gentle');
  assert.ok(smoothLevel(.5, 2) > .5 && smoothLevel(.5, 2) <= 1);
  assert.equal(smoothLevel(null, null), 0);
  assert.equal(smoothLevel(-3, -1), 0);
});

test('the browser fallback envelope is silent outside the line', () => {
  assert.equal(envelopeLevel(-.1, 2), 0);
  assert.equal(envelopeLevel(0, 0), 0);
  assert.equal(envelopeLevel(2, 2), 0);
  assert.equal(envelopeLevel(3, 2), 0);
  let peak = 0;
  let moving = 0;
  for (let t = 0.01; t < 1.99; t += 0.01) {
    const level = envelopeLevel(t, 2);
    assert.ok(level >= 0 && level <= 1, 'level in range at ' + t);
    peak = Math.max(peak, level);
    if (t > 0.5) moving += Math.abs(level - envelopeLevel(t + 0.01, 2));
  }
  assert.ok(peak > .3, 'has audible peaks');
  assert.ok(moving > .5, 'varies over time');
  assert.equal(envelopeLevel(.6, 2), envelopeLevel(.6, 2), 'deterministic');
});

test('browser speech duration grows with text and shrinks with rate', () => {
  const short = estimateSpeechDuration('Oi.', 1);
  const long = estimateSpeechDuration('Uma frase bem mais comprida para o teste.', 1);
  assert.ok(long > short);
  assert.ok(estimateSpeechDuration('Uma frase bem mais comprida.', 2) <
    estimateSpeechDuration('Uma frase bem mais comprida.', 1));
  assert.ok(estimateSpeechDuration('', 1) >= .8);
});
