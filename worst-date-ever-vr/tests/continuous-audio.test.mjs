import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTINUOUS_KINDS, CONTINUOUS_MAPPERS, automationFor, automationTimeConstant,
  createContinuousMixer, mapCloth, mapContinuous, mapHinge, mapLid, mapLiquid,
  mapKnob, mapRolling, mapScrape, mapSlider
} from '../src/interaction/continuous-audio.mjs';

test('every continuous kind has a mapper', () => {
  for (const kind of CONTINUOUS_KINDS) {
    assert.equal(typeof CONTINUOUS_MAPPERS[kind], 'function', kind);
    assert.equal(typeof mapContinuous(kind), 'object', kind);
  }
  assert.equal(mapContinuous('missing-kind'), null);
});

test('scrape follows tangential speed, pressure and surface damping', () => {
  const still = mapScrape({ tangentialSpeed: 0, contactForce: 5 });
  assert.equal(still.active, false);
  assert.equal(still.gain, 0);

  const light = mapScrape({ tangentialSpeed: .15, contactForce: 1, material: 'wood', surface: 'wood' });
  const heavy = mapScrape({ tangentialSpeed: 1.5, contactForce: 12, material: 'metal', surface: 'tile' });
  assert.equal(light.active, true);
  assert.ok(heavy.gain > light.gain * 4);
  assert.ok(heavy.lowpassHz > light.lowpassHz);
  assert.ok(heavy.bandpassHz > light.bandpassHz);
  assert.equal(heavy.q, 2.1, 'metal is more resonant');

  const carpet = mapScrape({ tangentialSpeed: 1.5, contactForce: 12, material: 'wood', surface: 'carpet' });
  assert.ok(carpet.gain < heavy.gain, 'carpet damps the scrape');
  assert.ok(carpet.lowpassHz < heavy.lowpassHz);

  // A force below the minimum is friction without movement, not a loop.
  assert.equal(mapScrape({ tangentialSpeed: 1, contactForce: .01 }).active, false);
});

test('rolling follows angular speed and radius', () => {
  const still = mapRolling({ angularSpeed: 0 });
  assert.equal(still.active, false);
  const slow = mapRolling({ angularSpeed: 2, radiusM: .04, surface: 'wood' });
  const fast = mapRolling({ angularSpeed: 20, radiusM: .04, surface: 'tile' });
  assert.equal(slow.active, true);
  assert.ok(fast.gain > slow.gain);
  assert.ok(fast.bumpHz > slow.bumpHz);
  assert.ok(fast.rate > slow.rate);
});

test('hinge distinguishes a slow subtle creak from a fast loud creak plus end stop', () => {
  const slow = mapHinge({ angleDeg: 20, angularVelocity: .1, limitsDeg: [0, 135] });
  const fast = mapHinge({ angleDeg: 130, angularVelocity: 2.5, limitsDeg: [0, 135] });
  assert.ok(fast.gain > slow.gain * 5);
  assert.ok(fast.creakHz > slow.creakHz);
  assert.equal(slow.endStop.active, false);
  assert.equal(fast.endStop.active, true);
  assert.ok(fast.endStop.normalSpeed > 0);
  assert.equal(mapHinge({ angleDeg: 20, angularVelocity: 0 }).active, false);
  // Explicit limitHit from the joint wins even without a velocity guess.
  assert.equal(mapHinge({ angleDeg: 135, angularVelocity: .01, limitHit: true }).endStop.active, true);
});

test('drawer rail and end stop', () => {
  const moving = mapSlider({ velocity: .5, positionM: .15, travelM: .3 });
  assert.equal(moving.active, true);
  assert.ok(moving.railHz > 120);
  assert.equal(moving.endStop.active, false);
  const stop = mapSlider({ velocity: .4, positionM: .295, travelM: .3 });
  assert.equal(stop.endStop.active, true);
  assert.equal(mapSlider({ velocity: 0, positionM: .1 }).active, false);
});

test('knob turns, detents and latches exactly once', () => {
  const turn = mapKnob({ angleDeg: 13, previousAngleDeg: 1, angularVelocity: .5 });
  assert.equal(turn.active, true);
  assert.equal(turn.detent.active, true, 'crossed a 12 degree detent');
  const inside = mapKnob({ angleDeg: 8, previousAngleDeg: 4, angularVelocity: .4 });
  assert.equal(inside.detent.active, false);
  const latch = mapKnob({
    angleDeg: 10, previousAngleDeg: 9, angularVelocity: .1,
    latched: true, previousLatched: false
  });
  assert.equal(latch.latch.active, true);
  const alreadyLatched = mapKnob({
    angleDeg: 10, previousAngleDeg: 9, angularVelocity: .1,
    latched: true, previousLatched: true
  });
  assert.equal(alreadyLatched.latch.active, false);
});

test('laptop lid creaks and thunks when it closes', () => {
  const closing = mapLid({ angleDeg: 2, angularVelocity: -1, limitHit: true });
  assert.equal(closing.active, true);
  assert.equal(closing.close.active, true);
  assert.ok(closing.close.normalSpeed > 0);
  const opening = mapLid({ angleDeg: 70, angularVelocity: 1 });
  assert.equal(opening.active, true);
  assert.equal(opening.close.active, false);
  assert.equal(mapLid({ angleDeg: 0, angularVelocity: 0 }).active, false);
});

test('cloth rustle follows deformation and speed', () => {
  const slow = mapCloth({ speed: .1, deformation: .2, massKg: .3 });
  const fast = mapCloth({ speed: 1.2, deformation: .9, massKg: .3 });
  assert.ok(fast.gain > slow.gain);
  assert.ok(fast.rustleHz > slow.rustleHz);
  assert.equal(mapCloth({ speed: 0 }).active, false);
});

test('liquid slosh, pour, drink and empty resonance respond to fill', () => {
  const slosh = mapLiquid({ kind: 'slosh', fill: .6, agitation: .8 });
  assert.equal(slosh.active, true);
  assert.ok(slosh.frequencyHz > 120);
  const pour = mapLiquid({ kind: 'pour', fill: .6, rate: .7 });
  assert.ok(pour.lowpassHz > slosh.lowpassHz);
  const drink = mapLiquid({ kind: 'drink', fill: .4, rate: .5 });
  assert.equal(drink.active, true);
  const empty = mapLiquid({ kind: 'empty', fill: .02, agitation: .5 });
  assert.equal(empty.empty, true);
  assert.ok(empty.frequencyHz > slosh.frequencyHz);
  assert.ok(empty.q > 2);
  assert.equal(mapLiquid({ kind: 'slosh', fill: .5, agitation: 0 }).active, false);
});

test('automation uses a click-free time constant and separate attack/release', () => {
  assert.ok(automationTimeConstant(.3) > automationTimeConstant(.1));
  assert.equal(automationTimeConstant(0), .002);
  const attack = automationFor({ active: true, attackS: .03 });
  const release = automationFor({ active: false, releaseS: .3 });
  assert.equal(attack.method, 'setTargetAtTime');
  assert.ok(attack.timeConstantS < release.timeConstantS);
  assert.equal(attack.timeConstantS, .01);
});

test('continuous mixer starts, modulates and releases without orphan voices', () => {
  const mixer = createContinuousMixer({ now: 0, maxVoices: 2 });
  const started = mixer.modulate('chair', 'scrape', {
    tangentialSpeed: 1, contactForce: 1, surface: 'wood'
  }, 1);
  assert.equal(started.length, 1);
  assert.equal(started[0].action, 'start');
  assert.equal(started[0].id, 'chair');
  assert.ok(started[0].targetGain > 0);
  assert.equal(mixer.count, 1);

  const modulated = mixer.modulate('chair', 'scrape', {
    tangentialSpeed: 2, contactForce: 5, surface: 'wood'
  }, 1.05);
  assert.equal(modulated[0].action, 'modulate');
  assert.ok(modulated[0].targetGain > started[0].targetGain);

  const released = mixer.modulate('chair', 'scrape', {
    tangentialSpeed: 0, contactForce: 0
  }, 1.1);
  assert.equal(released[0].targetGain, 0);
  assert.equal(mixer.update(1.2).length, 0, 'release tail is still audible');
  const stops = mixer.update(1.5);
  assert.equal(stops.length, 1);
  assert.equal(stops[0].action, 'stop');
  assert.equal(mixer.count, 0);
});

test('a frame loop does not spam release ramps and the voice cap evicts the oldest', () => {
  const mixer = createContinuousMixer({ now: 0, maxVoices: 1 });
  mixer.modulate('a', 'cloth', { speed: 1 }, 0);
  mixer.modulate('a', 'cloth', { speed: 0 }, .1);
  assert.equal(mixer.modulate('a', 'cloth', { speed: 0 }, .11).length, 0);
  assert.equal(mixer.end('a', 'cloth', .12).length, 0);

  const evicted = mixer.modulate('b', 'scrape', { tangentialSpeed: 1, contactForce: 1 }, .2);
  assert.equal(evicted[0].action, 'stop');
  assert.equal(evicted[1].action, 'start');
  assert.deepEqual(mixer.voices.map(voice => voice.id), ['b']);

  const all = mixer.stopAll(.3);
  assert.equal(all.length, 1);
  assert.equal(mixer.count, 0);
});
