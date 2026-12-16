import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_ACTIVITY_DEFAULTS, createVoiceActivity } from '../src/date/voice-activity.mjs';
import { SHH_GESTURE_DEFAULTS, createShhGesture } from '../src/date/mute-gesture.mjs';

const FRAME = .04;
const QUIET = .002;
const LOUD = .05;

function feed(detector, level, seconds, flags) {
  const steps = [];
  for (let time = 0; time < seconds - 1e-9; time += FRAME)
    steps.push(detector.push(level, FRAME, flags));
  return steps;
}

test('speech opens a turn only after the attack time', () => {
  const detector = createVoiceActivity();
  feed(detector, QUIET, .8);
  const steps = feed(detector, LOUD, .4);
  const first = steps.findIndex(step => step.start);
  assert.equal(first, 3, '160 ms attack at 40 ms frames opens on the fourth loud frame');
  assert.equal(steps.filter(step => step.start).length, 1);
});

test('steady room noise never opens a turn and raises the adaptive floor', () => {
  const detector = createVoiceActivity();
  const steps = feed(detector, .006, 5);
  assert.ok(steps.every(step => !step.start), 'constant background noise is not speech');
  const end = detector.state;
  assert.ok(end.floor > .004, `floor tracked the room: ${end.floor}`);
  assert.ok(end.threshold > .006, 'the threshold moved above the room noise');
});

test('a turn ends after the quiet hangover, not during short pauses', () => {
  const detector = createVoiceActivity();
  feed(detector, QUIET, .4);
  const speech = feed(detector, LOUD, .6);
  assert.ok(speech.some(step => step.start));
  const pause = feed(detector, QUIET, 1);
  assert.ok(pause.every(step => step.speaking && !step.end));
  assert.ok(feed(detector, LOUD, .4).every(step => step.speaking && !step.start));
  const rest = feed(detector, QUIET, 1.6);
  const ended = rest.findIndex(step => step.end === 'silence');
  assert.ok(Math.abs((ended + 1) * FRAME * 1000 - VOICE_ACTIVITY_DEFAULTS.hangoverMs) <= FRAME * 1000);
  assert.equal(rest[ended].speaking, false);
});

test('the pre-roll window is kept and reported at the detected start', () => {
  const detector = createVoiceActivity();
  feed(detector, QUIET, 1);
  const steps = feed(detector, LOUD, .3);
  const start = steps.find(step => step.start);
  assert.ok(start, 'speech started');
  assert.ok(start.preRollMs >= VOICE_ACTIVITY_DEFAULTS.preRollMs - FRAME,
    `pre-roll ${start.preRollMs} keeps the first syllables`);
  assert.ok(start.preRollMs <= VOICE_ACTIVITY_DEFAULTS.preRollMs + 1e-9,
    `pre-roll ${start.preRollMs} does not grow without bound`);
});

test('a turn is capped at fifteen seconds, within the server limit including pre-roll', () => {
  const detector = createVoiceActivity();
  let elapsed = 0;
  let startAt = null;
  let maxAt = null;
  for (let i = 0; i < 400; i++) {
    const step = detector.push(LOUD, FRAME);
    elapsed += FRAME;
    if (step.start) startAt = elapsed;
    if (step.end === 'max') { maxAt = elapsed; break; }
  }
  assert.ok(startAt > 0 && maxAt !== null, 'speech started and was capped');
  assert.ok(maxAt - startAt >= 14.9 && maxAt - startAt <= 15.1,
    `turn lasted ${(maxAt - startAt).toFixed(2)} s`);
});

test('muted or blocked audio never opens a turn, and drops stale pre-roll', () => {
  const detector = createVoiceActivity();
  assert.ok(feed(detector, LOUD, 2, { muted: true }).every(step => !step.start));
  assert.ok(feed(detector, LOUD, 2, { blocked: true }).every(step => !step.start));
  const after = feed(detector, LOUD, .4);
  assert.ok(after.some(step => step.start), 'it starts once the character is quiet again');
  const muted = detector.push(LOUD, FRAME, { muted: true });
  assert.equal(muted.end, 'muted', 'muting during a turn closes it');
  assert.equal(muted.speaking, false);
});

test('the shh gesture toggles once after the dwell and re-arms after leaving', () => {
  const gesture = createShhGesture();
  const mouth = { x: 0, y: 1.5, z: -.08 };
  const tip = { x: .02, y: 1.52, z: -.06 };
  assert.equal(gesture.update(tip, mouth, 0).toggle, false);
  assert.equal(gesture.update(tip, mouth, .1).toggle, false);
  assert.equal(gesture.update(tip, mouth, .2).toggle, false, 'under 250 ms');
  assert.equal(gesture.update(tip, mouth, .26).toggle, true);
  assert.equal(gesture.update(tip, mouth, .5).toggle, false, 'holding does not repeat');
  gesture.update({ ...tip, y: 1.8 }, mouth, .6);
  assert.equal(gesture.update(tip, mouth, .8).toggle, false, 'cooldown blocks an immediate second toggle');
  assert.equal(gesture.update(tip, mouth, 1.3).toggle, true, 'after leaving and the cooldown it toggles again');
});

test('the shh gesture ignores a hand that is not at the mouth', () => {
  const gesture = createShhGesture();
  const mouth = { x: 0, y: 1.5, z: -.08 };
  const far = { x: 0, y: 1.5, z: -.2 };
  assert.ok(SHH_GESTURE_DEFAULTS.reach < .06);
  for (let time = 0; time < 2; time += .05)
    assert.equal(gesture.update(far, mouth, time).toggle, false);
  assert.equal(gesture.update(null, mouth, 2.1).toggle, false);
  assert.equal(gesture.update({ x: NaN, y: 1.5, z: -.08 }, mouth, 2.2).toggle, false);
});
