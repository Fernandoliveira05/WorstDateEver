// T5 hit-reaction state machine: the deterministic reaction controller and
// get-up. Pure module (injected clock, no randomness, no timers/network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHitReactions, dizzyClipFor, classifyImpact, getUpClipFor, getUpSequence,
  REACTION_STATES, REACTION_THRESHOLDS, REACTION_TIMING } from '../src/date/hit-reactions.mjs';
import { buildImpactEvent } from '../src/date/impact-event.mjs';

const MODULE_URL = new URL('../src/date/hit-reactions.mjs', import.meta.url);

const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance,
  `${a} not within ${tolerance} of ${b}`);

// Ragdoll/sensor part key for a coarse region, matching impact-event's map.
const PART = { head: 'head', torso: 'chest', armL: 'upperArmL', armR: 'upperArmR',
  legL: 'legL', legR: 'legR' };

function impact(overrides = {}) {
  return buildImpactEvent({
    t: 0, prop: { id: 'plate-1', kind: 'plate', material: 'ceramic', body: { mass: .3 } },
    speed: 4, impulse: 1.2, worldDir: [0, 0, -1], part: 'head', source: 'thrown',
    ...overrides
  });
}

function impactOn(region, severity, overrides = {}) {
  return impact({ part: PART[region], severity, ...overrides });
}

/** A harness with a manual clock and recorded callbacks. */
function makeMachine(overrides = {}) {
  let time = 0;
  const calls = { ragdoll: [], pain: [], dizzy: [], standDizzy: [], x: [], redness: [],
    puff: [], getUp: [], downed: [], animated: [], release: [], order: [] };
  const machine = createHitReactions({
    now: () => time,
    ragdollState: () => null,
    torsoFrontUp: () => 1,
    onRagdoll: event => calls.ragdoll.push(event),
    onPain: severity => calls.pain.push(severity),
    onDizzy: level => calls.dizzy.push(level),
    onStandDizzy: (level, clip) => calls.standDizzy.push(clip ?? level),
    onX: on => calls.x.push(on),
    onRedness: (region, strength) => calls.redness.push({ region, strength }),
    onPuff: point => calls.puff.push(point),
    onGetUp: clip => { calls.getUp.push(clip); calls.order.push('getUp'); },
    onRelease: () => { calls.release.push(time); calls.order.push('release'); },
    onDowned: () => calls.downed.push(time),
    onAnimated: () => calls.animated.push(time),
    ...overrides
  });
  return { machine, calls, time: () => time, setTime: value => { time = value; } };
}

test('the module schedules nothing: every deadline is clock-driven', () => {
  const source = readFileSync(MODULE_URL, 'utf8');
  for (const banned of ['setTimeout', 'setInterval', 'setImmediate', 'requestAnimationFrame',
    'Math.random']) assert.ok(!source.includes(banned), banned + ' is not used');
});

test('threshold table: head low is pain, medium is dizzy, high is ragdoll', () => {
  assert.equal(classifyImpact(impactOn('head', .05)).kind, 'pain');
  assert.equal(classifyImpact(impactOn('head', .30)).kind, 'dizzy');
  assert.equal(classifyImpact(impactOn('head', .90)).kind, 'ragdoll');
  // The band edges are exclusive on the low side, inclusive on the high side.
  assert.equal(classifyImpact(impactOn('head', REACTION_THRESHOLDS.headDizzy)).kind, 'dizzy');
  assert.equal(classifyImpact(impactOn('head', REACTION_THRESHOLDS.headRagdoll)).kind, 'ragdoll');
});

test('threshold table: torso and every limb flinch, never a head-only reaction', () => {
  for (const region of ['torso', 'armL', 'armR', 'legL', 'legR']) {
    const decision = classifyImpact(impactOn(region, .5));
    assert.equal(decision.kind, 'flinch', region);
    assert.equal(decision.region, region);
    close(decision.amount, .5);
  }
});

test('a light thrown prop stings but never ragdolls, even at high severity', () => {
  const light = impactOn('head', .95, { mass: .008,
    prop: { id: 'strawberry-1', kind: 'strawberry', material: 'fruit', body: { mass: .008 } } });
  assert.equal(classifyImpact(light).kind, 'dizzy', 'a light prop head hit is dizziness, not a ragdoll');
  // The same severity from a heavy object (or a hand) is a full ragdoll.
  assert.equal(classifyImpact(impactOn('head', .95)).kind, 'ragdoll');
  assert.equal(classifyImpact(impactOn('head', .95, { source: 'hand', mass: 1 })).kind, 'ragdoll');
});

test('dizzy vs ragdoll decision drives the machine state and callbacks', () => {
  const { machine, calls } = makeMachine();
  machine.impact(impactOn('head', .3));
  assert.equal(machine.state, 'dizzy');
  assert.equal(calls.ragdoll.length, 0, 'medium head hit does not ragdoll');
  assert.equal(calls.dizzy.length, 1);
  assert.equal(calls.x.length, 0, 'no X-eyes on a medium head hit');

  const hard = makeMachine();
  hard.machine.impact(impactOn('head', .9));
  assert.equal(hard.machine.state, 'ragdoll');
  assert.equal(hard.calls.ragdoll.length, 1);
  assert.equal(hard.calls.x.at(-1), true);
});

test('flinch selects the struck region and scales with severity', () => {
  const { machine } = makeMachine();
  machine.impact(impactOn('armL', .7, { worldDir: [-1, 0, 0] }));
  assert.equal(machine.state, 'flinch');
  const snap = machine.snapshot();
  assert.equal(snap.flinchRegion, 'armL');
  close(snap.flinchAmount, .7);
});

test('the downed get-up deadline is set once and never extended by later hits', () => {
  let rig = null;
  const { machine, setTime, calls } = makeMachine({ ragdollState: () => rig });
  // A strong head hit requests the ragdoll.
  machine.impact(impactOn('head', .9));
  assert.equal(machine.state, 'ragdoll');
  // The rig reports the body is down.
  rig = 'downed';
  machine.update();
  assert.equal(machine.state, 'downed');
  const deadline = machine.snapshot().getUpAt;
  assert.ok(deadline > 0);

  // Re-hit just before the deadline: feedback only, the deadline must not move.
  setTime(deadline - .1);
  machine.impact(impactOn('torso', .6));
  assert.equal(machine.state, 'downed', 'a re-hit does not lift the downed state');
  assert.equal(machine.snapshot().getUpAt, deadline, 'the deadline never moves');
  // A second hard head hit while down is the same story.
  machine.impact(impactOn('head', .99));
  assert.equal(machine.snapshot().getUpAt, deadline, 'even a head re-hit cannot extend it');

  // Past the deadline, the get-up fires exactly once.
  setTime(deadline + .01);
  machine.update();
  assert.equal(machine.state, 'getUp');
  assert.equal(calls.getUp.length, 1);
});

test('get-up clip selection follows torso orientation, then Stand_Dizzy when woozy', () => {
  assert.equal(getUpClipFor(1), 'GetUp_From_Back');
  assert.equal(getUpClipFor(0), 'GetUp_From_Back');
  assert.equal(getUpClipFor(-1), 'GetUp_From_Front');
  assert.deepEqual(getUpSequence(1), ['GetUp_From_Back']);
  assert.deepEqual(getUpSequence(-1, true), ['GetUp_From_Front', 'Stand_Dizzy']);

  // The machine hands the orientation-derived clip to onGetUp.
  let rig = null;
  const front = makeMachine({ ragdollState: () => rig, torsoFrontUp: () => -1 });
  front.machine.impact(impactOn('head', .9));
  rig = 'downed';
  front.machine.update();
  front.setTime(front.machine.snapshot().getUpAt + .01);
  front.machine.update();
  assert.deepEqual(front.calls.getUp, ['GetUp_From_Front']);
});

test('a woozy knockdown follows the get-up with Stand_Dizzy, then returns to animation', () => {
  let rig = null;
  const { machine, setTime, calls } = makeMachine({ ragdollState: () => rig });
  machine.impact(impactOn('head', .9)); // head high → woozy
  rig = 'downed';
  machine.update();
  const deadline = machine.snapshot().getUpAt;
  setTime(deadline + .1);
  machine.update();
  assert.equal(machine.state, 'getUp');
  assert.equal(calls.getUp.length, 1);
  rig = null; // the physics rig releases the body for the get-up clip

  setTime(deadline + REACTION_TIMING.getUpDuration + .1);
  machine.update();
  assert.equal(machine.state, 'dizzy', 'still woozy → Stand_Dizzy');
  assert.equal(calls.standDizzy.length, 1);

  setTime(deadline + REACTION_TIMING.getUpDuration + REACTION_TIMING.dizzyHold + .2);
  machine.update();
  assert.equal(machine.state, 'animated');
  assert.equal(calls.animated.length, 1);
});

test('a non-woozy knockdown returns straight to animation after the get-up', () => {
  let rig = null;
  const { machine, setTime } = makeMachine({ ragdollState: () => rig });
  // A heavy torso hit knocks the rig down without a head hit (the machine is
  // told the body is down via the rig reader, so it is not woozy).
  rig = 'downed';
  machine.update();
  const deadline = machine.snapshot().getUpAt;
  rig = null; // the rig releases for the get-up clip
  setTime(deadline + REACTION_TIMING.getUpDuration + .1);
  machine.update();
  assert.equal(machine.state, 'animated');
});

test('a rig torn down mid-knockdown (date left/hidden) releases to animation without a get-up', () => {
  let rig = null;
  const { machine, calls } = makeMachine({ ragdollState: () => rig });
  machine.impact(impactOn('head', .9));
  assert.equal(machine.state, 'ragdoll');
  rig = 'seated'; // no held rig any more (a held knockdown never self-recovers)
  machine.update();
  assert.equal(machine.state, 'animated');
  assert.equal(calls.animated.length, 1);
  assert.equal(calls.getUp.length, 0);
});

test('downed cleanup: stop() clears the deadline and releases to animation', () => {
  let rig = 'downed';
  const { machine, calls } = makeMachine({ ragdollState: () => rig });
  machine.update();
  assert.equal(machine.state, 'downed');
  assert.equal(machine.snapshot().deadlineLocked, true);

  machine.stop();
  assert.equal(machine.state, 'animated');
  assert.equal(machine.snapshot().getUpAt, null);
  assert.equal(machine.snapshot().deadlineLocked, false);
  assert.equal(calls.animated.length, 1);
});

test('flinch and dizzy reactions expire on their own back to animated', () => {
  const { machine, setTime } = makeMachine();
  machine.impact(impactOn('torso', .5));
  assert.equal(machine.state, 'flinch');
  setTime(REACTION_TIMING.flinchHold + .1);
  machine.update();
  assert.equal(machine.state, 'animated');

  machine.impact(impactOn('head', .3));
  assert.equal(machine.state, 'dizzy');
  setTime(REACTION_TIMING.flinchHold + .1 + REACTION_TIMING.dizzyHold + .1);
  machine.update();
  assert.equal(machine.state, 'animated');
});

test('the machine only ever reports a documented state', () => {
  const { machine } = makeMachine();
  assert.ok(REACTION_STATES.includes(machine.state));
  machine.impact(impactOn('head', .9));
  assert.ok(REACTION_STATES.includes(machine.state));
});

test('the machine releases the held body exactly once, as the get-up starts', () => {
  let rig = null;
  const { machine, calls, setTime } = makeMachine({ ragdollState: () => rig });
  machine.impact(impactOn('head', .9));
  rig = 'ragdoll';
  setTime(1);
  machine.update();
  rig = 'downed';
  setTime(2);
  machine.update();
  const deadline = machine.snapshot().getUpAt;
  setTime(deadline - .01);
  machine.update();
  assert.equal(calls.release.length, 0, 'the body stays down until the deadline');
  setTime(deadline);
  machine.update();
  assert.deepEqual(calls.order, ['release', 'getUp'], 'release first, then the clip');
  rig = null; // the released rig is gone; nothing may re-trigger a release
  setTime(deadline + 1);
  machine.update();
  assert.equal(calls.release.length, 1);
});

test('a rig that falls on its own (torso shove) is adopted as a knockdown', () => {
  let rig = null;
  const { machine, calls } = makeMachine({ ragdollState: () => rig });
  machine.impact(impactOn('torso', .9));
  assert.equal(machine.state, 'flinch');
  rig = 'ragdoll'; // the solver knocked the body over
  machine.update();
  assert.equal(machine.state, 'ragdoll', 'the machine owns the fall');
  assert.equal(calls.ragdoll.length, 1, 'onRagdoll holds the body down');
  rig = 'downed';
  machine.update();
  assert.equal(machine.state, 'downed');
  assert.ok(machine.snapshot().getUpAt != null);
});

test('the floor-seated date sways with Seated_Dizzy after a woozy get-up, never Stand_Dizzy', () => {
  assert.deepEqual(getUpSequence(1, true, 'seated'), ['GetUp_From_Back', 'Seated_Dizzy']);
  assert.equal(dizzyClipFor('standing'), 'Stand_Dizzy');
  let rig = null;
  const { machine, calls, setTime } = makeMachine({ ragdollState: () => rig, posture: () => 'seated' });
  machine.impact(impactOn('head', .9));
  rig = 'downed';
  machine.update();
  const deadline = machine.snapshot().getUpAt;
  rig = null;
  setTime(deadline + REACTION_TIMING.getUpDuration + .01);
  machine.update();
  assert.equal(machine.state, 'dizzy');
  assert.deepEqual(calls.standDizzy, ['Seated_Dizzy']);
});
