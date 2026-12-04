import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIRECTOR_LEVELS, createHorrorDirector, directorSettings, estimateTension,
  levelForTension, mulberry32, nextBar
} from '../src/interaction/horror-director.mjs';

const isolated = (overrides = {}) => ({
  data: {
    events: [],
    ambientIntervalS: [999, 999],
    silenceIntervalS: [999, 999],
    ...overrides
  }
});

const MAX_INPUT = {
  tension: 1, threatProximity: 1, environmentalDanger: 1,
  playerIsolation: 1, darkness: 1, unrest: 1,
  // The director caps dt at .5 s per update; short smoothing makes the
  // one-step test deterministic without bypassing that safety.
  smoothing: .05
};

test('director settings come from the catalog with safe defaults', () => {
  const settings = directorSettings();
  assert.equal(settings.barSeconds, 2);
  assert.equal(settings.recoverySeconds, 18);
  assert.equal(settings.scareCooldownSeconds, 26);
  assert.deepEqual(settings.thresholds, { uneasy: .22, tense: .5, panic: .78 });
  assert.equal(settings.events.length, 5);
  assert.deepEqual(DIRECTOR_LEVELS, ['calm', 'uneasy', 'tense', 'panic', 'recovery']);
  assert.equal(settings.scare.localized, 'behind');
});

test('nextBar quantises exactly on the audio clock', () => {
  assert.equal(nextBar(0, 2), 0);
  assert.equal(nextBar(.01, 2), 2);
  assert.equal(nextBar(1.999, 2), 2);
  assert.equal(nextBar(2, 2), 2);
  assert.equal(nextBar(2.01, 2), 4);
  assert.equal(nextBar(5.1, 2), 6);
});

test('tension estimates observable gameplay inputs and blends an explicit value', () => {
  assert.equal(estimateTension({ threatProximity: 1 }), .38);
  assert.equal(estimateTension({ tension: 1 }), .6);
  assert.equal(estimateTension({ tension: 1, ...MAX_INPUT, tension: 1 }), 1);
  assert.equal(estimateTension({ darkness: 1, threatProximity: 0 }), .16);
  // Weights are normalised, so a custom weight table still stays in 0..1.
  const custom = estimateTension({ darkness: 1 }, {
    threatProximity: 1, environmentalDanger: 0, playerIsolation: 0,
    darkness: 1, unrest: 0
  });
  assert.equal(custom, .5);
  assert.equal(estimateTension({}), 0);
});

test('level thresholds are ordered and recovery overrides everything', () => {
  assert.equal(levelForTension(0), 'calm');
  assert.equal(levelForTension(.22), 'uneasy');
  assert.equal(levelForTension(.5), 'tense');
  assert.equal(levelForTension(.78), 'panic');
  assert.equal(levelForTension(1, { uneasy: .1, tense: .2, panic: .3 }), 'panic');
  assert.equal(levelForTension(1, {}, true), 'recovery');
});

test('a tense state changes layers and schedules the change on the next bar', () => {
  const director = createHorrorDirector({ now: 0, rng: mulberry32(7), ...isolated() });
  // The director caps dt at .5 s per update, so short smoothing keeps this
  // one-step test deterministic without bypassing that safety.
  const first = director.update({ ...MAX_INPUT, smoothing: .05 }, 1);
  assert.equal(first.level, 'panic');
  assert.equal(first.transition.from, 'calm');
  assert.equal(first.transition.to, 'panic');
  assert.equal(first.transition.at, 2);
  assert.equal(first.applyAt, 2);
  assert.equal(first.layers.stinger > 0, true);
  assert.ok(first.layers.dissonance > .4);
  assert.ok(first.previousLayers.dissonance < first.layers.dissonance);
  // Layers are not applied before the bar in the pure plan.
  assert.ok(first.layers.roomTone < first.previousLayers.roomTone);
});

test('silence windows zero the tension layers but leave a quiet room tone', () => {
  const director = createHorrorDirector({
    now: 0, rng: mulberry32(3),
    ...isolated({ silenceIntervalS: [0, 0], silenceMinSeconds: 4, silenceMaxSeconds: 4 })
  });
  const plan = director.update({ ...MAX_INPUT, smoothing: .05 }, 1);
  assert.ok(plan.silence, 'a silence window starts');
  assert.ok(plan.silence.seconds >= 4);
  assert.ok(plan.silenceUntil > plan.now);
  assert.equal(plan.layers.drone, 0);
  assert.equal(plan.layers.dissonance, 0);
  assert.equal(plan.layers.stinger, 0);
  assert.ok(plan.layers.roomTone > 0 && plan.layers.roomTone <= .2,
    'silence keeps a ducked room tone, never a dead room');
});

test('random ambient events respect cooldown, room and narrative phase', () => {
  const director = createHorrorDirector({
    now: 0, rng: mulberry32(11),
    data: {
      ambientIntervalS: [1, 1],
      silenceIntervalS: [999, 999],
      events: [
        { id: 'creak', sound: 'creak', direction: 'behind', weight: 1, cooldownS: 10, gain: .4, rooms: ['bedroom'] },
        { id: 'corridor', sound: 'step', direction: 'door', weight: 1, cooldownS: 5, gain: .4, rooms: ['corridor'], phases: ['approach'] }
      ]
    }
  });
  const first = director.update({ tension: .6, currentRoom: 'bedroom', narrativePhase: 'approach' }, 3);
  assert.ok(first.ambientEvent, 'event due at now + 3');
  assert.ok(['creak', 'corridor'].includes(first.ambientEvent.id));
  assert.ok(first.ambientEvent.at >= 3);
  const duringCooldown = director.update({ tension: .6, currentRoom: 'bedroom', narrativePhase: 'approach' }, 3.5);
  assert.equal(duringCooldown.ambientEvent, null);
  const wrongRoom = director.update({ tension: .6, currentRoom: 'park', narrativePhase: 'approach' }, 13);
  assert.equal(wrongRoom.ambientEvent, null, 'no bedroom events in the park');
});

test('a scare needs panic, cooldown, a prior audio tell and respects intensity', () => {
  const director = createHorrorDirector({ now: 0, rng: mulberry32(5), ...isolated() });
  const tell = director.update(MAX_INPUT, 0);
  assert.ok(tell.tell, 'a tell is emitted while the player is in danger');
  assert.equal(tell.scare, null, 'the scare waits for the tell lead');
  const scare = director.update(MAX_INPUT, 1.5);
  assert.ok(scare.scare, 'the scare follows the tell');
  assert.equal(scare.scare.localized, 'behind');
  assert.ok(scare.scare.gain > 0 && scare.scare.gain <= 1);
  assert.ok(scare.scare.musicHitAt >= 1.5);
  assert.equal(scare.scare.musicHitAt % 2, 0, 'musical hit lands on a bar');
  assert.equal(scare.scare.tellLeadUsed, true);
  assert.equal(scare.level, 'panic');

  const reduced = createHorrorDirector({ now: 0, rng: mulberry32(5), reduced: true, ...isolated() });
  reduced.update(MAX_INPUT, 0);
  const quiet = reduced.update(MAX_INPUT, 1.5);
  assert.ok(quiet.scare.gain < scare.scare.gain, 'accessibility mode lowers the scare');
  assert.equal(quiet.scare.localized, 'behind');
});

test('fear recovers for 15-30 s and cannot re-trigger during the cooldown', () => {
  const director = createHorrorDirector({ now: 0, rng: mulberry32(5), ...isolated() });
  director.notifyScare(10);
  const recovering = director.update(MAX_INPUT, 12);
  assert.equal(recovering.level, 'recovery');
  assert.equal(recovering.canScare, false);
  assert.equal(recovering.scare, null);
  assert.ok(director.state.recoveryRemaining > 0);
  const later = director.update(MAX_INPUT, 29);
  assert.equal(later.scare, null, '26 s scare cooldown');
});

test('intensity scales layers and disables scares at zero', () => {
  const director = createHorrorDirector({ now: 0, rng: mulberry32(5), intensity: .25, ...isolated() });
  const plan = director.update(MAX_INPUT, 1);
  assert.ok(plan.layers.dissonance < .25);
  assert.equal(plan.settings.intensity, .25);
  director.setIntensity(0);
  const silent = director.update(MAX_INPUT, 2);
  assert.equal(silent.settings.intensity, 0);
  assert.equal(silent.scare, null);
  assert.equal(silent.layers.dissonance, 0);
  director.setReduced(true);
  assert.equal(director.state.reduced, true);
});
