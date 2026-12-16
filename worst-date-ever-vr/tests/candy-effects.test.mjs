import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANDY_EFFECT_PROFILES, candyEffectProfile, glimpseGap, glimpseDuration,
  glimpseAllowed, createGlimpseScheduler, GLIMPSE_TIMING, DARKNESS_LIGHT_FLOOR
} from '../src/date/candy-effects.mjs';

test('all four existing candies have distinct effect profiles', () => {
  const ids = ['pacoca', 'tamarindo', 'morango', 'hortela'];
  const effects = ids.map(id => candyEffectProfile(id));
  assert.ok(effects.every(Boolean));
  assert.equal(new Set(effects.map(effect => effect.effect)).size, ids.length);
  assert.equal(candyEffectProfile('pacoca').darkness, 1);
  assert.ok(effects.every(effect => effect.darkness >= .6));
  assert.ok(effects.every(effect => effect.glimpse === true));
  assert.equal(candyEffectProfile('tamarindo').particles, 'rainbow');
  assert.equal(candyEffectProfile('morango').particles, 'hearts');
  assert.equal(candyEffectProfile('hortela').particles, 'mint');
});

test('unknown candy has no effect profile', () => {
  assert.equal(candyEffectProfile('unknown'), null);
  assert.equal(CANDY_EFFECT_PROFILES.pacoca.effect, 'nightmare');
});

test('glimpse timing is bounded to 10-25 s gaps and 0.6-1.5 s stares', () => {
  assert.equal(glimpseGap(() => 0), GLIMPSE_TIMING.minGap);
  assert.equal(glimpseGap(() => 1), GLIMPSE_TIMING.maxGap);
  assert.equal(glimpseDuration(() => 0), GLIMPSE_TIMING.minDuration);
  assert.equal(glimpseDuration(() => 1), GLIMPSE_TIMING.maxDuration);
  assert.equal(GLIMPSE_TIMING.minGap, 10);
  assert.equal(GLIMPSE_TIMING.maxGap, 25);
  assert.equal(GLIMPSE_TIMING.minDuration, .6);
  assert.equal(GLIMPSE_TIMING.maxDuration, 1.5);
});

test('glimpses are suppressed in reduced mode and during minigames', () => {
  assert.equal(glimpseAllowed(), true);
  assert.equal(glimpseAllowed({ active: false }), false);
  assert.equal(glimpseAllowed({ reduced: true }), false);
  assert.equal(glimpseAllowed({ minigame: true }), false);
  assert.equal(glimpseAllowed({ reduced: true, minigame: true }), false);
});

test('the glimpse scheduler fires briefly and pauses while a minigame runs', () => {
  const scheduler = createGlimpseScheduler({ random: () => 0 });
  assert.equal(scheduler.tick(9.9).visible, false);
  const started = scheduler.tick(.2, { allowed: true });
  assert.equal(started.started, true);
  assert.equal(started.visible, true);
  assert.equal(started.duration, .6);
  assert.equal(scheduler.tick(.25).visible, true);
  assert.equal(scheduler.tick(.4).visible, false);
  assert.equal(scheduler.shown, 1);

  // Blocked by a minigame: a running glimpse is cut and the gap does not advance.
  const blocked = createGlimpseScheduler({ random: () => 0 });
  assert.equal(blocked.tick(10).visible, true);
  assert.equal(blocked.tick(.05, { allowed: false }).visible, false);
  assert.equal(blocked.tick(9.5, { allowed: true }).visible, false);
  assert.equal(blocked.tick(.6, { allowed: true }).visible, true);
});

test('darkness light floor is lower than the previous 7% setting', () => {
  assert.ok(DARKNESS_LIGHT_FLOOR < .07);
  assert.equal(DARKNESS_LIGHT_FLOOR, .04);
});
