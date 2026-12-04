import test from 'node:test';
import assert from 'node:assert/strict';
import {
  airAbsorption, computeOcclusion, doorOcclusion, occlusionSettings,
  reverbSpec, roomCrossfade, sabineRt60, smoothOcclusion, smoothOcclusionState,
  transmissionCoefficient, transmissionFor
} from '../src/interaction/occlusion.mjs';

const db = gain => 20 * Math.log10(Math.max(1e-6, gain));

test('air absorption darkens and attenuates with distance', () => {
  const near = airAbsorption(.5);
  const far = airAbsorption(30);
  assert.ok(far.lowpassHz < near.lowpassHz);
  assert.ok(far.gain < near.gain);
  assert.ok(far.lowpassHz >= 800);
  assert.ok(near.lowpassHz <= 20000);
  assert.equal(airAbsorption(0).distanceM, 0);
});

test('transmission uses the material table and thinner panels leak more', () => {
  assert.ok(transmissionCoefficient('wood') > transmissionCoefficient('metal'));
  assert.ok(transmissionFor({ material: 'glass' }) > transmissionFor({ material: 'metal' }));
  assert.ok(transmissionFor({ material: 'wood', thicknessM: .02 }) >
    transmissionFor({ material: 'wood', thicknessM: .2 }));
  assert.equal(occlusionSettings().attackS, .1);
  assert.equal(occlusionSettings().releaseS, .3);
});

test('same-room sources are not occluded by walls', () => {
  const result = computeOcclusion({
    sourceRoom: 'bedroom', listenerRoom: 'bedroom', distanceM: 1
  });
  assert.equal(result.sameRoom, true);
  assert.equal(result.occlusion, 0);
  assert.equal(result.gain, 1);
  assert.ok(result.lowpassHz > 1000);
  assert.equal(result.door, null);
});

test('a closed door costs at least 6 dB and removes highs; opening reverses it', () => {
  const closed = computeOcclusion({
    sourceRoom: 'corridor', listenerRoom: 'bedroom', doorOpen: 0, distanceM: 2
  });
  const ajar = computeOcclusion({
    sourceRoom: 'corridor', listenerRoom: 'bedroom', doorOpen: .2, distanceM: 2
  });
  const open = computeOcclusion({
    sourceRoom: 'corridor', listenerRoom: 'bedroom', doorOpen: 1, distanceM: 2
  });
  assert.equal(closed.sameRoom, false);
  assert.ok(db(open.gain) - db(closed.gain) >= 6, 'closed door is at least 6 dB quieter');
  assert.ok(closed.lowpassHz < 1000);
  assert.ok(open.lowpassHz > closed.lowpassHz * 10);
  assert.ok(ajar.gain > closed.gain && ajar.gain < open.gain);
  assert.ok(ajar.lowpassHz > closed.lowpassHz && ajar.lowpassHz < open.lowpassHz);
  assert.ok(closed.occlusion > ajar.occlusion && ajar.occlusion > open.occlusion);
});

test('a solid wall without a door is more occluding than a door', () => {
  const wall = computeOcclusion({
    sourceRoom: 'bedroom', listenerRoom: 'corridor', distanceM: 2, wallMaterial: 'tile'
  });
  assert.equal(wall.reason, 'wall');
  assert.ok(wall.gain < .2);
  assert.equal(wall.lowpassHz, 500);
  assert.ok(wall.occlusion > .9);
});

test('door state produces both directions for the room pair', () => {
  const pair = doorOcclusion('bedroom', 'corridor', 0);
  assert.equal(pair.open, 0);
  assert.equal(pair.roomA, 'bedroom');
  assert.equal(pair.roomB, 'corridor');
  assert.equal(pair.aToB.sameRoom, false);
  assert.equal(pair.bToA.sameRoom, false);
  assert.ok(pair.aToB.gain < .3 && pair.bToA.gain < .3);
  assert.ok(doorOcclusion('bedroom', 'corridor', 1).aToB.gain > .95);
});

test('occlusion smoothing attacks fast and releases slowly', () => {
  const attack = smoothOcclusion(0, 1, { dt: .05, attackS: .1, releaseS: .3 });
  const release = smoothOcclusion(1, 0, { dt: .05, attackS: .1, releaseS: .3 });
  assert.ok(attack > .5, 'closing/occluding moves quickly');
  assert.ok(release > 0 && release < attack, 'opening relaxes more slowly');
  assert.ok(smoothOcclusion(0, 1, { dt: .1, attackS: .1 }) >
    smoothOcclusion(0, 1, { dt: .02, attackS: .1 }));

  const state = smoothOcclusionState(
    { gain: 1, lowpassHz: 18000, occlusion: 0 },
    { gain: .2, lowpassHz: 700, occlusion: .8 },
    { dt: .05 });
  assert.ok(state.gain < 1 && state.gain > .2);
  assert.ok(state.lowpassHz < 18000 && state.lowpassHz > 700);
  assert.ok(state.occlusion > 0);
});

test('Sabine RT60 and generated impulse-response specs are bounded', () => {
  const rt60 = sabineRt60(38, 62, .22);
  assert.ok(rt60 > .1 && rt60 < 2);
  const bedroom = reverbSpec('bedroom');
  assert.equal(bedroom.room, 'bedroom');
  assert.equal(bedroom.rt60S, .55);
  assert.ok(bedroom.durationS > bedroom.rt60S);
  assert.ok(bedroom.wetGain > 0 && bedroom.wetGain <= .7);
  assert.ok(bedroom.earlyTaps.length >= 2 && bedroom.earlyTaps.length <= 6);
  const corridor = reverbSpec('corridor');
  assert.ok(corridor.rt60S > bedroom.rt60S, 'corridor is more reverberant');
  assert.equal(reverbSpec('missing-room').room, 'missing-room');
  assert.ok(reverbSpec('missing-room').rt60S > 0);
});

test('room crossfade is equal power from start to end', () => {
  const fade = roomCrossfade('bedroom', 'corridor', { now: 10, crossfadeS: 2 });
  assert.equal(fade.from, 'bedroom');
  assert.equal(fade.to, 'corridor');
  assert.deepEqual(fade.sample(10), { bedroom: 1, corridor: 0 });
  const mid = fade.sample(11);
  assert.ok(Math.abs(mid.bedroom ** 2 + mid.corridor ** 2 - 1) < .001);
  assert.deepEqual(fade.sample(12), { bedroom: 0, corridor: 1 });
  assert.deepEqual(fade.sample(99), { bedroom: 0, corridor: 1 });
});
