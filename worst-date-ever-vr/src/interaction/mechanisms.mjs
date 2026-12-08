/**
 * Pure, data-driven one-DOF mechanism logic (hinge / slider / knob / latch).
 *
 * This module is the "mechanical joint" half of the Agent B mechanism
 * framework. It contains no cannon-es, three.js, A-Frame or Web Audio import,
 * so every rule below is testable with `node --test` and reusable by the
 * runtime glue in `mechanism-runtime.mjs` and by any future scene.
 *
 * The philosophy follows the Half-Life: Alyx "analog interactable" note and
 * the Godot XR Tools interactable hinge/slider: the grabbing hand is projected
 * onto the mechanism's single degree of freedom (a line for a slider, an arc
 * for a hinge, a twist angle for a knob), and the projected scalar becomes the
 * mechanism target. A `MechanicalJoint` profile (from `profiles.mjs`) drives
 * the numbers; only state lives here.
 *
 * Everything operates in radians, metres and seconds. Angles are signed around
 * the mechanism axis and are never wrapped while tracked, so a hinge can be
 * pushed a little past a soft stop and be corrected back without a 2*PI jump.
 */

export const RAD = Math.PI / 180;
export const DEG = 180 / Math.PI;

export const MECHANISM_KINDS = Object.freeze(['hinge', 'slider', 'knob', 'pull', 'rotor']);
export const LATCH_MODES = Object.freeze(['none', 'friction', 'spring', 'knob']);

/** Signed shortest angular difference `to - from` in (-PI, PI]. */
export function shortestAngle(from, to) {
  let delta = (to - from) % (2 * Math.PI);
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

/** Wrap an angle to (-PI, PI]. */
export function normalizeAngle(angle) {
  let value = angle % (2 * Math.PI);
  if (value > Math.PI) value -= 2 * Math.PI;
  if (value < -Math.PI) value += 2 * Math.PI;
  return value;
}

/** Numeric clamp; accepts a min/max that may be swapped by the caller. */
export function clamp(value, min, max) {
  return Math.max(Math.min(value, max), min);
}

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// --- Vector helpers (plain [x, y, z] arrays; no engine dependency) ---------

export function vdot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vsub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vlength(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vnormalize(a) {
  const length = vlength(a);
  return length > 1e-9 ? [a[0] / length, a[1] / length, a[2] / length] : [0, 0, 0];
}

export function vcross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

/**
 * Project a point onto the axis line through `origin`: returns the signed
 * distance along `axis` of the closest point. This is the slider target.
 */
export function projectOnLine(point, origin, axis) {
  return vdot(vsub(point, origin), axis);
}

/**
 * Project a point onto the circle swept by the mechanism around `axis`
 * through `origin`: returns the signed angle from `reference` (a direction
 * perpendicular to `axis`) to the projected point, in the plane of rotation.
 * This is the hinge target — the Alyx "project the hand onto the 1-DOF path"
 * projection, choosing the angle whose point sits closest to the hand.
 */
export function projectOnArc(point, origin, axis, reference) {
  const offset = vsub(point, origin);
  // Reject the component along the axis; keep the planar offset.
  const along = vdot(offset, axis);
  const planar = [
    offset[0] - axis[0] * along,
    offset[1] - axis[1] * along,
    offset[2] - axis[2] * along
  ];
  const radius = vlength(planar);
  if (radius < 1e-6) return 0;
  const forward = vcross(axis, reference);
  // angle of the planar offset measured from `reference` in the axis-rotated frame
  const x = vdot(planar, reference);
  const y = vdot(planar, forward);
  return Math.atan2(y, x);
}

/**
 * Signed angle of `vector`, projected onto the plane perpendicular to `axis`,
 * measured from `reference` (also perpendicular to `axis`). Used to read the
 * hand's twist around a knob axis (adaptive-hands XRKnob).
 */
export function angleAroundAxis(vector, axis, reference) {
  const along = vdot(vector, axis);
  const planar = [
    vector[0] - axis[0] * along,
    vector[1] - axis[1] * along,
    vector[2] - axis[2] * along
  ];
  const length = vlength(planar);
  if (length < 1e-6) return 0;
  const forward = vcross(axis, reference);
  return Math.atan2(vdot(planar, forward), vdot(planar, reference));
}

// --- Mechanism state --------------------------------------------------------

/**
 * The scalar state a mechanism tracks. `value` is the angle (rad) for hinge /
 * knob / rotor and the distance (m) for slider / pull. `velocity` is the time
 * derivative. The object is owned by the caller (the runtime glue) and is
 * mutated in place by `integrateMechanism`.
 */
export function createMechanismState(value = 0, velocity = 0) {
  return { value, velocity, latched: true, limitHit: false, lastValue: value };
}

/**
 * One explicit-Euler step of the mechanism's single degree of freedom.
 *
 * Terms, in order of application:
 *  - `target`: a desired value driven by the hand (projection). `driveStiffness`
 *    and `driveDamping` are the PD gains; `maxDriveSpeed` caps how fast the
 *    hand can yank the mechanism (player strength in the runtime).
 *  - `springTarget` / `springStiffness` / `springDamping`: a passive spring
 *    (spring-to-closed doors, knob returning to rest, self-closing lids).
 *  - `damping`: velocity-proportional resistance (hinge/drawer damping).
 *  - `friction`: constant deceleration opposing motion (drawer friction).
 *  - `min` / `max`: hard limits (never exceeded).
 *  - `softStopStiffness` / `softStopDamping` / `softStopMargin`: a soft spring
 *    that engages near the limits and eases the body to a stop, per the PhysX
 *    "soft limits" note. With no soft stop the limit is a hard, inelastic stop.
 *  - `restitution`: bounce at the hard stop (0 = inelastic, the default).
 *  - `maxSpeed` / `settleSpeed`: absolute speed cap and a settle threshold that
 *    zeroes a barely-moving, undriven mechanism so it can sleep.
 *
 * Returns `{ value, velocity, limitHit, hitMin, hitMax, atLimit }`. The state
 * object is updated in place and also returned for chaining.
 */
export function integrateMechanism(state, dt, options = {}) {
  const {
    target = null,
    driveStiffness = 0,
    driveDamping = 0,
    maxDriveSpeed = Infinity,
    springTarget = 0,
    springStiffness = 0,
    springDamping = 0,
    damping = 0,
    friction = 0,
    min = -Infinity,
    max = Infinity,
    softStopStiffness = 0,
    softStopDamping = 0,
    softStopMargin = 0,
    restitution = 0,
    maxSpeed = Infinity,
    settleSpeed = 0,
    extraAcceleration = 0
  } = options;

  const delta = Math.max(0, finite(dt));
  let value = state.value;
  let velocity = state.velocity;

  let acceleration = extraAcceleration;
  if (target != null) {
    acceleration += driveStiffness * (target - value) - driveDamping * velocity;
  }
  if (springStiffness > 0) {
    acceleration += springStiffness * (springTarget - value) - springDamping * velocity;
  }
  acceleration -= damping * velocity;
  if (friction > 0 && velocity !== 0) acceleration -= friction * Math.sign(velocity);

  velocity += acceleration * delta;

  if (target != null && Number.isFinite(maxDriveSpeed)) velocity = clamp(velocity, -maxDriveSpeed, maxDriveSpeed);
  if (Number.isFinite(maxSpeed)) velocity = clamp(velocity, -maxSpeed, maxSpeed);

  let next = value + velocity * delta;

  let upperStopDelta = 0;
  let upperStopSpeed = 0;
  // Soft stop springs engage inside the margin before a limit and decelerate
  // the body; the hard clamp below is the final safety net.
  if (softStopStiffness > 0 && Number.isFinite(min)) {
    const lowEdge = min + softStopMargin;
    if (next < lowEdge) {
      const depth = lowEdge - next;
      const outward = velocity < 0;
      velocity += (softStopStiffness * depth + (outward ? softStopDamping * Math.abs(velocity) : 0)) * delta;
      next = value + velocity * delta;
    }
  }
  if (softStopStiffness > 0 && Number.isFinite(max)) {
    const highEdge = max - softStopMargin;
    if (next > highEdge) {
      const depth = next - highEdge;
      const outward = velocity > 0;
      upperStopSpeed = Math.max(0, velocity);
      upperStopDelta = (softStopStiffness * depth + (outward ? softStopDamping * Math.abs(velocity) : 0)) * delta;
      velocity -= upperStopDelta;
      next = value + velocity * delta;
    }
  }

  // Hard limits (always enforced, inelastic by default).
  let limitHit = false, hitMin = false, hitMax = false;
  if (Number.isFinite(min) && next < min) {
    hitMin = limitHit = true;
    if (restitution > 0) {
      velocity = -velocity * restitution;
      next = value + velocity * delta;
    } else {
      velocity = 0;
      next = min;
    }
  } else if (Number.isFinite(max) && next > max) {
    hitMax = limitHit = true;
    upperStopSpeed = Math.max(upperStopSpeed, velocity);
    upperStopDelta += velocity * (1 + restitution);
    if (restitution > 0) {
      velocity = -velocity * restitution;
      next = value + velocity * delta;
    } else {
      velocity = 0;
      next = max;
    }
  }

  // A free, near-stationary mechanism can settle to zero so the body sleeps.
  if (settleSpeed > 0 && target == null && springStiffness === 0 && Math.abs(velocity) < settleSpeed) {
    velocity = 0;
  }

  state.value = next;
  state.velocity = velocity;
  state.lastValue = value;
  state.limitHit = limitHit;
  return { value: next, velocity, limitHit, hitMin, hitMax, upperStopDelta, upperStopSpeed, atLimit: next <= min + 1e-6 || next >= max - 1e-6 };
}

// --- Latch ------------------------------------------------------------------

/**
 * A knob/bolt latch. `mode`:
 *  - `knob`: starts latched; unlatches once `angle` passes `unlatchAngle`
 *    (moving toward the unlatch side) and re-latches when it returns past
 *    `relatchAngle`. This is the door knob sequence.
 *  - `spring` / `none` / `friction`: always considered unlatched (the runtime
 *    keeps a separate flag); `update` is a no-op that reports the state.
 *
 * `update(angle)` returns `{ latched, changed }` where `changed` is an array of
 * moment names ('unlatch' | 'latch') emitted on this call.
 */
export function createLatch({ mode = 'none', unlatchAngle = -Infinity, relatchAngle = 0 } = {}) {
  let latched = mode === 'knob';
  return {
    get latched() { return latched; },
    get mode() { return mode; },
    update(angle) {
      const changed = [];
      if (mode === 'knob') {
        if (latched && angle <= unlatchAngle) { latched = false; changed.push('unlatch'); }
        else if (!latched && angle >= relatchAngle) { latched = true; changed.push('latch'); }
      }
      return { latched, changed };
    },
    /** Force the latch into a state (runtime wiring, e.g. relock on close). */
    set(value) { latched = Boolean(value); }
  };
}

// --- Joint profile helpers --------------------------------------------------

/**
 * Normalise a `MechanicalJoint` profile (already resolved by `profiles.mjs`)
 * into the numeric options the integrator and runtime want. Pure, so it can be
 * tested against the catalog without cannon.
 */
export function jointOptions(joint, { closed = 0, strength = 1 } = {}) {
  if (!joint) return null;
  const angular = joint.type === 'hinge' || joint.type === 'knob' || joint.type === 'rotor';
  const limits = angular ? joint.limitsDeg : joint.limitsM;
  const min = limits ? finite(limits[0], angular ? -Infinity : 0) * (angular ? RAD : 1) : (angular ? -Infinity : 0);
  const max = limits ? finite(limits[1], angular ? Infinity : 0) * (angular ? RAD : 1) : Infinity;
  const latch = joint.latch ?? 'none';
  const spring = (joint.spring ?? 0) > 0 ? joint.spring : (latch === 'spring' ? 260 : 0);
  const friction = (joint.friction ?? 0) > 0 ? joint.friction : (latch === 'friction' ? .9 : 0);
  const springDamping = (joint.springDamping ?? 0) > 0 ? joint.springDamping : 2 * Math.sqrt(Math.max(spring, 1));
  return {
    type: joint.type,
    role: joint.role ?? 'generic',
    axis: joint.axis,
    min, max,
    latch,
    handleId: joint.handleId ?? null,
    linkedId: joint.linkedId ?? null,
    damping: finite(joint.damping, .2),
    friction,
    springStiffness: spring,
    springDamping,
    springTarget: angular ? closed * RAD : closed,
    softStopStiffness: finite(joint.softStopStiffness, 0),
    softStopDamping: finite(joint.softStopDamping, 0),
    softStopMargin: finite(joint.softStopMargin, 0),
    breakForceN: joint.breakForceN ?? null,
    breakTorqueNm: joint.breakTorqueNm ?? null,
    unlatchDeg: joint.unlatchDeg ?? (angular ? -25 : 0),
    relatchDeg: joint.relatchDeg ?? (angular ? -4 : 0)
  };
}

/**
 * Normalise a hinge/slider/knob value into the open fraction the audio
 * occlusion system can consume: 0 = fully closed, 1 = fully open. `closed`
 * is the value at rest (usually 0). For a slider `value` is distance, for a
 * hinge it is the angle around the axis.
 */
export function openFraction(value, { min = 0, max = 1, closed = 0 } = {}) {
  const span = Math.max(1e-6, Math.abs(max - closed), Math.abs(min - closed));
  const open = Math.max(Math.abs(value - closed) / span, 0);
  return Math.min(1, open);
}

/** Break check: returns true once the measured load exceeds the threshold. */
export function exceedsBreak(load, threshold) {
  return Number.isFinite(threshold) && threshold > 0 && load > threshold;
}

/**
 * Build the canonical `joint` event payload consumed by Agent C's audio bus
 * and documented in `INTERACTION_EVENTS.md`.
 */
export function jointEvent(objectId, kind, state, { latched = true, limitHit = state.limitHit, moment = null } = {}) {
  return {
    objectId,
    kind,
    value: state.value,
    velocity: state.velocity,
    latched,
    limitHit: Boolean(limitHit),
    moment
  };
}
