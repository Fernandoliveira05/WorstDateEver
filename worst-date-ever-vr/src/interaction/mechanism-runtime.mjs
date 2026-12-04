/**
 * Cannon-es glue for the pure mechanism logic in `mechanisms.mjs`.
 *
 * A mechanism body stays a dynamic `CANNON.Body` (so an open hand, a thrown
 * object, or the grabbed handle all push it through the real solver), but its
 * single degree of freedom is projected every step onto the joint's line/arc:
 *
 *  - slider: position = base + axis * value, velocity = axis * valueDot;
 *  - hinge/knob/rotor: quaternion = axisAngle(axis, value) * baseQuat, with the
 *    pivot held fixed and angularVelocity = axis * valueDot.
 *
 * This is the Half-Life: Alyx "analog interactable" projection: collisions and
 * the grabbing hand are reduced to one scalar, which `integrateMechanism`
 * integrates with inertia, damping, spring-to-closed, soft end stops, limits
 * and a force-limited hand drive. A pushed door keeps swinging and slows down
 * because its projected angular velocity carries over between steps.
 *
 * The module imports cannon-es but nothing from the browser, so it is tested
 * headlessly (`tests/mechanism-runtime.test.mjs`).
 */
import * as CANNON from 'cannon-es';
import {
  clamp, createLatch, createMechanismState, exceedsBreak, integrateMechanism,
  jointEvent, jointOptions, openFraction, RAD
} from './mechanisms.mjs';

const V = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);
const Q = (x = 0, y = 0, z = 0, w = 1) => new CANNON.Quaternion(x, y, z, w);

// Hand-drive PD gains. The drive acceleration is force/torque limited in the
// runtime, so these gains only shape the response, not the effort.
const DRIVE_STIFFNESS = 320;
const DRIVE_DAMPING = 34;

/** Moment of inertia of `body` about `axis` (world), in kg·m². */
function inertiaAbout(body, axis, scratch) {
  body.invInertiaWorld.vmult(axis, scratch);
  const inv = axis.dot(scratch);
  return inv > 1e-12 ? 1 / inv : Math.max(.05, body.mass * .12);
}

function emitJoint(events, objectId, kind, state, extra) {
  if (!events) return;
  events.emit('joint', jointEvent(objectId, kind, state, extra));
}

/**
 * Create a hinge (revolute) mechanism. `body` is a dynamic body whose
 * orientation is the door/leaf at `value = 0`. `axis` and `pivot` are in world
 * space; when `pivot` is omitted the body's own origin is the hinge (the
 * bedroom door case, whose authored origin sits on the hinge edge).
 */
export function createHingeMechanism(world, {
  body, objectId, joint, events = null, strength = 1,
  axis = [0, 1, 0],
  pivot = null,
  baseQuaternion = null,
  closedValue = 0,
  maxDriveTorque = 6,
  maxDriveSpeed = 4.5,
  latchHoldStiffness = 520,
  latchHoldDamping = 44,
  onMoment = null
} = {}) {
  const options = jointOptions(joint, { strength });
  const state = createMechanismState(closedValue, 0);
  const axisVec = V(...axis);
  axisVec.normalize();
  const baseQuat = baseQuaternion ? Q(...baseQuaternion) : body.quaternion.clone();
  const pivotVec = pivot ? V(...pivot) : body.position.clone();
  const lever = new CANNON.Vec3();
  body.position.vsub(pivotVec, lever);

  // A knob-latch door is held shut until its knob unlatches it; the bolt
  // re-engages when the leaf swings back to the closed value. A `friction` /
  // `spring` / `none` mechanism has no bolt and starts free.
  let latched = options.latch === 'knob';
  const relatchRad = Math.abs(options.relatchDeg != null ? options.relatchDeg : 2) * RAD;

  const rotatedLever = new CANNON.Vec3();
  const deltaQuat = new CANNON.Quaternion();
  const radius = new CANNON.Vec3();
  const tangent = new CANNON.Vec3();
  const inertiaScratch = new CANNON.Vec3();

  function writePose() {
    deltaQuat.setFromAxisAngle(axisVec, state.value);
    deltaQuat.mult(baseQuat, body.quaternion);
    deltaQuat.vmult(lever, rotatedLever);
    pivotVec.vadd(rotatedLever, body.position);
    body.angularVelocity.copy(axisVec).scale(state.velocity, body.angularVelocity);
    body.position.vsub(pivotVec, radius);
    axisVec.cross(radius, tangent);
    body.velocity.copy(tangent).scale(state.velocity, body.velocity);
    body.aabbNeedsUpdate = true;
  }

  function step(dt, { target = null, breakLoad = 0 } = {}) {
    const physicsVelocity = body.angularVelocity.dot(axisVec);
    state.velocity = physicsVelocity;

    let extraAcceleration = 0;
    if (target != null) {
      const error = target - state.value;
      const inertia = inertiaAbout(body, axisVec, inertiaScratch);
      let torque = inertia * (DRIVE_STIFFNESS * error - DRIVE_DAMPING * state.velocity);
      torque = clamp(torque, -maxDriveTorque, maxDriveTorque);
      extraAcceleration = torque / inertia;
    }

    // While latched, a stiff spring holds the leaf shut (the latch bolt). Once
    // unlatched the leaf is free, plus whatever passive spring the profile
    // describes (spring-to-closed).
    const hold = latched ? latchHoldStiffness : options.springStiffness;
    const holdDamping = latched ? latchHoldDamping : options.springDamping;

    const result = integrateMechanism(state, dt, {
      min: options.min, max: options.max,
      damping: options.damping,
      friction: options.friction,
      springStiffness: hold,
      springTarget: closedValue,
      springDamping: holdDamping,
      softStopStiffness: options.softStopStiffness,
      softStopDamping: options.softStopDamping,
      softStopMargin: options.softStopMargin,
      maxSpeed: target != null ? maxDriveSpeed : Infinity,
      settleSpeed: target == null ? .004 : 0,
      extraAcceleration
    });

    writePose();

    const moments = [];
    // Re-latch on close: when the leaf swings back to the closed value, the
    // bolt re-engages with a click.
    if (options.latch === 'knob' && !latched && Math.abs(state.value - closedValue) < relatchRad
        && Math.abs(state.velocity) < .35) {
      latched = true;
      moments.push('latch');
    }

    for (const moment of moments) {
      emitJoint(events, objectId, 'hinge', state, { latched, moment });
      onMoment?.(moment, { latched });
    }
    if (Math.abs(state.value - state.lastValue) > 1e-6 || result.limitHit) {
      emitJoint(events, objectId, 'hinge', state, { latched, limitHit: result.limitHit });
    }

    if (exceedsBreak(Math.abs(breakLoad), options.breakTorqueNm)) {
      return { broken: true };
    }
    return { broken: false };
  }

  return {
    type: 'hinge', body, state,
    get value() { return state.value; },
    get velocity() { return state.velocity; },
    get latched() { return latched; },
    unlatch() { if (latched) { latched = false; emitJoint(events, objectId, 'hinge', state, { latched, moment: 'unlatch' }); onMoment?.('unlatch', { latched }); } },
    relatch() { if (!latched) { latched = true; emitJoint(events, objectId, 'hinge', state, { latched, moment: 'latch' }); onMoment?.('latch', { latched }); } },
    open() { return openFraction(state.value, { min: options.min, max: options.max, closed: closedValue }); },
    step
  };
}

/**
 * Create a slider (prismatic) mechanism. `basePosition` is the world position
 * of the tray at `value = 0` (closed); `axis` is the slide direction; the
 * tray moves to `base + axis * value` with a fixed `baseQuaternion`.
 */
export function createSliderMechanism(world, {
  body, objectId, joint, events = null, strength = 1,
  axis = [0, 0, 1],
  basePosition = null,
  baseQuaternion = null,
  maxDriveForce = 90,
  maxDriveSpeed = 1.8,
  onMove = null
} = {}) {
  const options = jointOptions(joint, { strength });
  const state = createMechanismState(0, 0);
  const axisVec = V(...axis);
  axisVec.normalize();
  const base = basePosition ? V(...basePosition) : body.position.clone();
  const baseQuat = baseQuaternion ? Q(...baseQuaternion) : body.quaternion.clone();
  const mass = body.mass || 1;

  function writePose() {
    body.position.copy(base).addScaledVector(state.value, axisVec, body.position);
    body.quaternion.copy(baseQuat);
    body.velocity.copy(axisVec).scale(state.velocity, body.velocity);
    body.angularVelocity.setZero();
    body.aabbNeedsUpdate = true;
  }

  function step(dt, { target = null, breakLoad = 0 } = {}) {
    state.velocity = body.velocity.dot(axisVec);

    let extraAcceleration = 0;
    if (target != null) {
      const error = target - state.value;
      let force = mass * (DRIVE_STIFFNESS * error - DRIVE_DAMPING * state.velocity);
      force = clamp(force, -maxDriveForce, maxDriveForce);
      extraAcceleration = force / mass;
    }

    const result = integrateMechanism(state, dt, {
      min: options.min, max: options.max,
      damping: options.damping,
      friction: options.friction,
      springStiffness: options.springStiffness,
      springTarget: options.springTarget,
      springDamping: options.springDamping,
      softStopStiffness: options.softStopStiffness,
      softStopDamping: options.softStopDamping,
      softStopMargin: options.softStopMargin,
      maxSpeed: target != null ? maxDriveSpeed : Infinity,
      settleSpeed: target == null ? .004 : 0,
      extraAcceleration
    });

    writePose();

    if (onMove && Math.abs(state.velocity) > .06) onMove(state.velocity);
    if (Math.abs(state.value - state.lastValue) > 1e-6 || result.limitHit) {
      emitJoint(events, objectId, 'slider', state, { latched: false, limitHit: result.limitHit });
    }
    if (exceedsBreak(Math.abs(breakLoad), options.breakForceN)) return { broken: true };
    return { broken: false };
  }

  return {
    type: 'slider', body, state,
    get value() { return state.value; },
    get velocity() { return state.velocity; },
    open() { return openFraction(state.value, { min: options.min, max: options.max, closed: 0 }); },
    step
  };
}

/**
 * A knob (door latch) is a small hinge that twists around `axis` in place and
 * springs back to rest; it reports `moment` ('unlatch' / 'latch') through
 * `onMoment` when its twist passes the profile's `unlatchDeg`/`relatchDeg`.
 */
export function createKnobMechanism(world, {
  body, objectId, joint, events = null, strength = 1,
  axis = [0, 0, 1],
  baseQuaternion = null,
  maxDriveTorque = .6,
  maxDriveSpeed = 8,
  onMoment = null
} = {}) {
  const options = jointOptions(joint, { strength });
  const state = createMechanismState(0, 0);
  const axisVec = V(...axis);
  axisVec.normalize();
  const baseQuat = baseQuaternion ? Q(...baseQuaternion) : body.quaternion.clone();

  const latch = createLatch({
    mode: 'knob',
    unlatchAngle: (options.unlatchDeg ?? -25) * RAD,
    relatchAngle: (options.relatchDeg ?? -4) * RAD
  });
  const deltaQuat = new CANNON.Quaternion();
  const inertiaScratch = new CANNON.Vec3();

  function step(dt, { target = null } = {}) {
    state.velocity = body.angularVelocity.dot(axisVec);

    let extraAcceleration = 0;
    if (target != null) {
      const error = target - state.value;
      const inertia = inertiaAbout(body, axisVec, inertiaScratch);
      let torque = inertia * (DRIVE_STIFFNESS * error - DRIVE_DAMPING * state.velocity);
      torque = clamp(torque, -maxDriveTorque, maxDriveTorque);
      extraAcceleration = torque / inertia;
    }

    integrateMechanism(state, dt, {
      min: options.min, max: options.max,
      damping: options.damping,
      // The hand twists the knob directly; the return spring only acts once
      // the player lets go (target == null).
      springStiffness: target != null ? 0 : options.springStiffness,
      springTarget: 0,
      springDamping: options.springDamping,
      maxSpeed: target != null ? maxDriveSpeed : Infinity,
      settleSpeed: target == null ? .01 : 0,
      extraAcceleration
    });

    deltaQuat.setFromAxisAngle(axisVec, state.value);
    deltaQuat.mult(baseQuat, body.quaternion);
    body.angularVelocity.copy(axisVec).scale(state.velocity, body.angularVelocity);
    body.aabbNeedsUpdate = true;

    const changed = latch.update(state.value);
    for (const moment of changed.changed) {
      emitJoint(events, objectId, 'knob', state, { latched: changed.latched, moment });
      onMoment?.(moment, { latched: changed.latched });
    }
    if (Math.abs(state.value - state.lastValue) > 1e-6) {
      emitJoint(events, objectId, 'knob', state, { latched: changed.latched });
    }
  }

  return {
    type: 'knob', body, state,
    get value() { return state.value; },
    get velocity() { return state.velocity; },
    get latched() { return latch.latched; },
    step
  };
}

/**
 * Dispatch on the resolved `MechanicalJoint.type`. `slider`/`pull` map to the
 * prismatic mechanism, `hinge`/`rotor` to the revolute, `knob` to the knob.
 */
export function createMechanism(world, { type, ...rest }) {
  switch (type) {
    case 'slider':
    case 'pull': return createSliderMechanism(world, rest);
    case 'knob': return createKnobMechanism(world, rest);
    case 'hinge':
    case 'rotor':
    default: return createHingeMechanism(world, rest);
  }
}
