import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDY_EFFECT_PROFILES, candyEffectProfile } from '../src/date/candy-effects.mjs';

test('all four existing candies have distinct effect profiles', () => {
  const ids = ['pacoca', 'tamarindo', 'morango', 'hortela'];
  const effects = ids.map(id => candyEffectProfile(id));
  assert.ok(effects.every(Boolean));
  assert.equal(new Set(effects.map(effect => effect.effect)).size, ids.length);
  assert.equal(candyEffectProfile('pacoca').face, true);
  assert.equal(candyEffectProfile('pacoca').darkness, true);
  assert.equal(candyEffectProfile('tamarindo').hallucinations, true);
  assert.equal(candyEffectProfile('morango').particles, 'hearts');
  assert.equal(candyEffectProfile('hortela').particles, 'mint');
});

test('unknown candy has no effect profile', () => {
  assert.equal(candyEffectProfile('unknown'), null);
  assert.equal(CANDY_EFFECT_PROFILES.pacoca.effect, 'nightmare');
});
