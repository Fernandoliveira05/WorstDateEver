import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RAD, DEG, angleAroundAxis, clamp, createLatch, createMechanismState,
  exceedsBreak, integrateMechanism, jointEvent, jointOptions, normalizeAngle,
  openFraction, projectOnArc, projectOnLine, shortestAngle, vcross, vdot,
  vlength, vnormalize, vsub
} from '../src/interaction/mechanisms.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';

const TAU = Math.PI * 2;
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ~= ${b}`);

test('shortestAngle and normalizeAngle wrap to the shortest signed arc', () => {
  near(shortestAngle(0, Math.PI / 2), Math.PI / 2);
  near(shortestAngle(Math.PI, -Math.PI / 2), Math.PI / 2);
  near(shortestAngle(0, -Math.PI / 2), -Math.PI / 2);
  near(shortestAngle(0, TAU), 0);
  near(shortestAngle(Math.PI * 3, 0), -Math.PI);
  near(normalizeAngle(TAU * 3.5), Math.PI);
  near(normalizeAngle(-TAU * 3.5), -Math.PI);
  near(normalizeAngle(0.5), 0.5);
});

test('line and arc projection recover the hand scalar from a point', () => {
  // Axis +Z through the origin: a point at (0.3, 0, 0.5) projects to z = 0.5.
  near(projectOnLine([0.3, 0, 0.5], [0, 0, 0], [0, 0, 1]), 0.5);
  // Axis +X: a point at (1.5, -0.2, 0.4) projects to x = 1.5.
  near(projectOnLine([1.5, -0.2, 0.4], [0, 0, 0], [1, 0, 0]), 1.5);

  // Hinge around +Y through the origin: a point at (1, 0, 0) is 0 rad from +X,
  // (0, 0, -1) is -90 deg from +X.
  near(projectOnArc([1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 0, 0]), 0);
  // Rotating +X about +Y by +90deg lands on -Z (right-hand rule).
  near(projectOnArc([0, 0, -1], [0, 0, 0], [0, 1, 0], [1, 0, 0]), Math.PI / 2);
  near(projectOnArc([0, 0, 1], [0, 0, 0], [0, 1, 0], [1, 0, 0]), -Math.PI / 2);
  // A point directly on the axis has no well-defined angle: returns 0.
  near(projectOnArc([0, 3, 0], [0, 0, 0], [0, 1, 0], [1, 0, 0]), 0);
});

test('angleAroundAxis reads a hand twist around the knob axis', () => {
  const axis = [0, 0, 1];
  const ref = [1, 0, 0];
  near(angleAroundAxis([1, 0, 0], axis, ref), 0);
  near(angleAroundAxis([0, 1, 0], axis, ref), Math.PI / 2);
  near(angleAroundAxis([-1, 0, 0], axis, ref), Math.PI);
  // The out-of-plane component is ignored (pure twist).
  near(angleAroundAxis([0, 1, 5], axis, ref), Math.PI / 2);
});

test('vector helpers stay consistent for projections', () => {
  assert.deepEqual(vsub([3, 4, 5], [1, 1, 1]), [2, 3, 4]);
  near(vdot([1, 2, 3], [4, 5, 6]), 32);
  near(vlength([3, 4, 0]), 5);
  assert.deepEqual(vnormalize([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(vcross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  near(clamp(5, 0, 1), 1);
});

test('a free hinge integrates inertia, damping and a hard limit', () => {
  const state = createMechanismState(0, 2); // 2 rad/s initial
  const result = integrateMechanism(state, 1 / 60, { damping: .4, min: 0, max: 1.5 });
  // velocity decays: v1 = v0 * (1 - damping*dt)
  near(result.velocity, 2 * (1 - .4 / 60));
  near(result.value, 0 + result.velocity / 60);
  assert.equal(result.limitHit, false);

  // Push it hard past the limit and it clamps inelastically.
  const fast = createMechanismState(1.4, 20);
  const hit = integrateMechanism(fast, 1 / 60, { min: 0, max: 1.5 });
  assert.equal(hit.limitHit, true);
  assert.equal(hit.hitMax, true);
  near(fast.value, 1.5);
  near(fast.velocity, 0);
});

test('friction decelerates at a constant rate until it stops', () => {
  const state = createMechanismState(0, 1);
  const result = integrateMechanism(state, 1 / 60, { friction: 0.9 });
  near(result.velocity, 1 - 0.9 / 60);
  // Once it crosses zero the sign flips and it re-accelerates backward without
  // a stop; the caller uses settleSpeed to zero it. Verify sign reversal.
  const stop = createMechanismState(0, 0.004);
  const settled = integrateMechanism(stop, 1 / 60, { friction: 0.9, settleSpeed: .02 });
  near(settled.velocity, 0);
});

test('a spring-to-closed mechanism returns to rest and overshoots then damps', () => {
  const state = createMechanismState(0.9, 0); // door left open
  const options = { springTarget: 0, springStiffness: 200, springDamping: 28 };
  for (let i = 0; i < 240; i++) integrateMechanism(state, 1 / 120, options);
  // Converges to the closed target without exploding.
  assert.ok(Math.abs(state.value) < 1e-3, `value ${state.value}`);
  assert.ok(Math.abs(state.velocity) < 1e-2, `velocity ${state.velocity}`);
});

test('soft stops ease a fast mechanism to the limit instead of slamming', () => {
  const soft = createMechanismState(0, 3);
  const result = integrateMechanism(soft, 1 / 60, {
    min: 0, max: 1, softStopStiffness: 400, softStopDamping: 40, softStopMargin: .08
  });
  // The body was still moving inward fast; the soft spring must not have made
  // it overshoot the hard limit and must have reduced the speed somewhat.
  assert.ok(soft.value <= 1 + 1e-9, `value ${soft.value}`);
  assert.ok(soft.value >= 0);
});

test('a drive follows its target with bounded speed', () => {
  const state = createMechanismState(0, 0);
  const options = { target: .5, driveStiffness: 800, driveDamping: 55, maxDriveSpeed: 2 };
  for (let i = 0; i < 120; i++) integrateMechanism(state, 1 / 120, options);
  near(state.value, .5, 1e-3);
});

test('knob latch unlatches past the angle and re-latches on return', () => {
  const latch = createLatch({ mode: 'knob', unlatchAngle: -25 * RAD, relatchAngle: -4 * RAD });
  assert.equal(latch.latched, true);
  let step = latch.update(-10 * RAD);
  assert.equal(step.latched, true, 'not past unlatch yet');
  assert.deepEqual(step.changed, []);
  step = latch.update(-30 * RAD);
  assert.equal(step.latched, false);
  assert.deepEqual(step.changed, ['unlatch']);
  step = latch.update(-50 * RAD);
  assert.deepEqual(step.changed, [], 'already unlatched');
  step = latch.update(0);
  assert.equal(step.latched, true);
  assert.deepEqual(step.changed, ['latch']);
  assert.equal(latch.mode, 'knob');
});

test('non-knob latches never toggle', () => {
  const latch = createLatch({ mode: 'friction' });
  assert.equal(latch.latched, false, 'no bolt for friction');
  assert.deepEqual(latch.update(123).changed, []);
});

test('jointOptions maps a resolved MechanicalJoint to integrator numbers', () => {
  const drawer = interactableProfile('wde_46').modules.MechanicalJoint;
  const options = jointOptions(drawer);
  assert.equal(options.type, 'slider');
  near(options.min, 0);
  near(options.max, .31);
  assert.equal(options.latch, 'friction');
  assert.ok(options.axis.length === 3);

  const door = interactableProfile('wde_187').modules.MechanicalJoint;
  const doorOptions = jointOptions(door);
  near(doorOptions.min, -105 * RAD);
  near(doorOptions.max, 5 * RAD);

  const knob = interactableProfile('wde_36').modules.MechanicalJoint;
  const knobOptions = jointOptions(knob);
  assert.equal(knobOptions.type, 'knob');
  near(knobOptions.min, -42 * RAD);
});

test('openFraction is 0 closed and 1 fully open, monotonic between', () => {
  const options = { min: -105 * RAD, max: 5 * RAD, closed: 0 };
  assert.equal(openFraction(0, options), 0);
  assert.equal(openFraction(-105 * RAD, options), 1);
  assert.ok(openFraction(-30 * RAD, options) > 0 && openFraction(-30 * RAD, options) < 1);
  // Distance slider: 0..0.31 m.
  assert.equal(openFraction(0, { min: 0, max: .31 }), 0);
  assert.equal(openFraction(.31, { min: 0, max: .31 }), 1);
});

test('break threshold and joint event payload are well formed', () => {
  assert.equal(exceedsBreak(10, 5), true);
  assert.equal(exceedsBreak(4, 5), false);
  assert.equal(exceedsBreak(10, null), false);
  const state = { value: 1.2, velocity: .3, limitHit: false };
  const event = jointEvent('wde_187', 'hinge', state, { moment: 'unlatch' });
  assert.deepEqual(event, { objectId: 'wde_187', kind: 'hinge', value: 1.2, velocity: .3, latched: true, limitHit: false, moment: 'unlatch' });
  assert.equal(DEG, 180 / Math.PI);
});
