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
// Gravity-hold gains for horizontal-axis hinges (laptop lids, chest lids).
// The hold is a torque-clamped PD toward the last released angle, so a lid
// stays put against its own weight but still yields to a harder pull. The
// damping is critically damped for the stiffness (2 * sqrt(stiffness)).
const HOLD_STIFFNESS = 900;
const HOLD_DAMPING = 60;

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
  // Moving-link support (laptop lid ↔ base): when `baseBody` is set the hinge
  // frame derives from that body every step instead of a fixed world pivot.
  // `pivotLocal` / `axisLocal` / `leverLocal` are all in the base body frame.
  baseBody = null,
  pivotLocal = null,
  axisLocal = null,
  leverLocal = null,
  // When set (Nm) and the hand is not driving, the hinge holds its last angle
  // against external torque (a horizontal-axis lid's own weight) up to this
  // limit. Zero/omitted keeps the passive door behaviour.
  holdTorque = null,
  closedValue = 0,
  maxDriveTorque = 6,
  maxDriveSpeed = 4.5,
  latchHoldStiffness = 520,
  latchHoldDamping = 44,
  onMoment = null,
  canRelatch = () => true
} = {}) {
  const options = jointOptions(joint, { strength });
  const state = createMechanismState(closedValue, 0);
  // The hinge projection pins the leaf to its arc every step, so translation
  // is not a degree of freedom. Leaving the body free in the solver only let
  // gravity accumulate a phantom 9.82/72 = 0.136 m/s downward velocity between
  // the projection and the next frame (reported as an entrance door "drifting"
  // with no contacts). Contact impulses still rotate the unchanged body.
  body.linearFactor.setZero();

  // Static frame (wall-hinged door/wardrobe).
  const staticAxis = V(...axis);
  staticAxis.normalize();
  const staticQuat = baseQuaternion ? Q(...baseQuaternion) : body.quaternion.clone();
  const staticPivot = pivot ? V(...pivot) : body.position.clone();
  const staticLever = new CANNON.Vec3();
  body.position.vsub(staticPivot, staticLever);

  // Moving frame (laptop lid): local offsets in the base body's frame.
  const hasBase = Boolean(baseBody);
  const pivotLocalVec = pivotLocal ? V(...pivotLocal) : new CANNON.Vec3();
  const axisLocalVec = axisLocal ? V(...axisLocal) : V(1, 0, 0);
  const leverLocalVec = leverLocal ? V(...leverLocal) : new CANNON.Vec3();

  // Per-step frame, resolved from the static or moving source. The moving link
  // also contributes its own motion so the lid follows a lifted base.
  const frameAxis = new CANNON.Vec3();
  const frameQuat = new CANNON.Quaternion();
  const framePivot = new CANNON.Vec3();
  const frameLever = new CANNON.Vec3();
  const baseAngular = new CANNON.Vec3();
  const basePivotVel = new CANNON.Vec3();

  function resolveFrame() {
    if (hasBase) {
      baseBody.quaternion.vmult(axisLocalVec, frameAxis);
      frameAxis.normalize();
      baseBody.quaternion.vmult(pivotLocalVec, framePivot);
      baseBody.position.vadd(framePivot, framePivot);
      baseBody.quaternion.vmult(leverLocalVec, frameLever);
      frameQuat.copy(baseBody.quaternion);
      // Velocity of the pivot point carried by the moving base.
      framePivot.vsub(baseBody.position, basePivotVel);
      baseBody.angularVelocity.cross(basePivotVel, basePivotVel);
      basePivotVel.vadd(baseBody.velocity, basePivotVel);
      baseAngular.copy(baseBody.angularVelocity);
    } else {
      frameAxis.copy(staticAxis);
      frameQuat.copy(staticQuat);
      framePivot.copy(staticPivot);
      frameLever.copy(staticLever);
      baseAngular.setZero();
      basePivotVel.setZero();
    }
  }

  // A knob-latch door is held shut until its knob unlatches it; the bolt
  // re-engages when the leaf swings back to the closed value. A `friction` /
  // `spring` / `none` mechanism has no bolt and starts free.
  let latched = options.latch === 'knob';
  let detached = false;
  let holdValue = null;
  let holdTorqueValue = holdTorque;
  let appliedTorque = 0;
  const audioPayload = () => ({
    point: body.position.clone(),
    material: body.material?.name ?? body.userData?.soundMaterial
  });
  const relatchRad = Math.abs(options.relatchDeg != null ? options.relatchDeg : 2) * RAD;

  const rotatedLever = new CANNON.Vec3();
  const deltaQuat = new CANNON.Quaternion();
  const radius = new CANNON.Vec3();
  const tangent = new CANNON.Vec3();
  const inertiaScratch = new CANNON.Vec3();
  const relativeAngular = new CANNON.Vec3();
  const perpendicularLever = new CANNON.Vec3();

  function writePose() {
    if (detached) return;
    deltaQuat.setFromAxisAngle(frameAxis, state.value);
    deltaQuat.mult(frameQuat, body.quaternion);
    deltaQuat.vmult(frameLever, rotatedLever);
    framePivot.vadd(rotatedLever, body.position);
    // Angular velocity = base link spin + the hinge's own rotation.
    body.angularVelocity.copy(baseAngular).addScaledVector(state.velocity, frameAxis, body.angularVelocity);
    body.position.vsub(framePivot, radius);
    frameAxis.cross(radius, tangent);
    // Linear velocity = pivot point velocity + the hinge's tangential motion.
    body.velocity.copy(basePivotVel).addScaledVector(state.velocity, tangent, body.velocity);
    body.aabbNeedsUpdate = true;
  }

  function step(dt, { target = null, breakLoad = 0, maxDriveTorque: stepTorque = null } = {}) {
    if (detached) return { broken: false, detached: true };
    // A sleeping mechanism is invisible to the solver until it is driven
    // again; the target is the hand/grab/motor asking for motion.
    if (target != null) body.wakeUp();
    resolveFrame();
    relativeAngular.copy(body.angularVelocity).vsub(baseAngular, relativeAngular);
    state.velocity = relativeAngular.dot(frameAxis);

    const torqueCap = Number.isFinite(stepTorque) ? Math.max(0, stepTorque) : maxDriveTorque;
    let extraAcceleration = 0;
    let driveTorque = 0;
    let effectiveTarget = latched ? null : target;
    let effectiveStiffness = DRIVE_STIFFNESS;
    let effectiveDamping = DRIVE_DAMPING;
    let effectiveTorque = torqueCap;
    const axisRadius = frameAxis.cross(frameLever, perpendicularLever);
    const inertia = inertiaAbout(body, frameAxis, inertiaScratch) + body.mass * axisRadius.lengthSquared();
    if (target != null) {
      holdValue = state.value;
    } else if (holdTorqueValue != null) {
      // Gravity hold: a torque-clamped PD toward the last released angle.
      if (holdValue == null) holdValue = state.value;
      effectiveTarget = holdValue;
      effectiveStiffness = HOLD_STIFFNESS;
      effectiveDamping = HOLD_DAMPING;
      effectiveTorque = holdTorqueValue;
    }
    if (effectiveTarget != null) {
      const error = effectiveTarget - state.value;
      driveTorque = clamp(
        inertia * (effectiveStiffness * error - effectiveDamping * state.velocity),
        -effectiveTorque, effectiveTorque);
      extraAcceleration = driveTorque / inertia;
    }
    appliedTorque = Math.abs(driveTorque);

    // While latched, a stiff spring holds the leaf shut (the latch bolt). Once
    // unlatched the leaf is free, plus whatever passive spring the profile
    // describes (spring-to-closed). The gravity hold and the latch bolt are
    // mutually exclusive: a held lid has no bolt.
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
    if (options.latch === 'knob' && !latched && canRelatch() && Math.abs(state.value - closedValue) < relatchRad
        && Math.abs(state.velocity) < .35) {
      latched = true;
      moments.push('latch');
    }

    for (const moment of moments) {
      emitJoint(events, objectId, 'hinge', state, { ...audioPayload(), latched, moment });
      onMoment?.(moment, { latched });
    }
    if (Math.abs(state.value - state.lastValue) > 1e-6 || result.limitHit) {
      emitJoint(events, objectId, 'hinge', state, { ...audioPayload(), latched, limitHit: result.limitHit });
    }

    return {
      broken: exceedsBreak(Math.abs(breakLoad), options.breakTorqueNm),
      upperStopTorque: dt > 0 ? inertia * result.upperStopDelta / dt : 0,
      upperStopSpeed: result.upperStopSpeed
    };
  }

  return {
    type: 'hinge', body, state,
    get value() { return state.value; },
    get velocity() { return state.velocity; },
    get latched() { return latched; },
    get detached() { return detached; },
    get load() { return appliedTorque; },
    unlatch() { if (latched) { latched = false; emitJoint(events, objectId, 'hinge', state, { ...audioPayload(), latched, moment: 'unlatch' }); onMoment?.('unlatch', { latched }); } },
    relatch() { if (!latched) { latched = true; emitJoint(events, objectId, 'hinge', state, { ...audioPayload(), latched, moment: 'latch' }); onMoment?.('latch', { latched }); } },
    detach() {
      if (detached) return;
      detached = true;
      body.wakeUp();
    },
    setHoldTorque(value) { holdTorqueValue = value; },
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
  onMove = null,
  // Steps after creation during which an undriven slider ignores solver
  // velocity. Authored contents spawn slightly overlapping their tray; their
  // depenetration otherwise pushed the bedroom cabinet drawers ~8 cm open in
  // the first second (PhysX best practice: spawn-time overlap must not inject
  // motion).
  settleSteps = 90
} = {}) {
  const options = jointOptions(joint, { strength });
  const state = createMechanismState(0, 0);
  let settling = settleSteps;
  const axisVec = V(...axis);
  axisVec.normalize();
  const base = basePosition ? V(...basePosition) : body.position.clone();
  const baseQuat = baseQuaternion ? Q(...baseQuaternion) : body.quaternion.clone();
  const mass = body.mass || 1;
  // The rail carries the slider: only motion along the slide axis is free. The
  // pose is rewritten every step, but inside the solver step gravity and the
  // weight of its contents used to drop the tray ~1 mm off the rail, and the
  // rewrite snapped it back up under them. That kick every step kept bouncy
  // contents (the drawer's rubber balls) and the wardrobe clothes awake forever.
  // While it rests (nothing from outside pushes it) the axis is locked as well,
  // so contents pressing on its walls cannot shove it along the rail mid-step.
  const railFactor = new CANNON.Vec3(Math.abs(axisVec.x), Math.abs(axisVec.y), Math.abs(axisVec.z));
  body.linearFactor.copy(railFactor);
  body.angularFactor.set(0, 0, 0);

  function writePose() {
    body.position.copy(base).addScaledVector(state.value, axisVec, body.position);
    body.quaternion.copy(baseQuat);
    body.velocity.copy(axisVec).scale(state.velocity, body.velocity);
    body.angularVelocity.setZero();
    body.aabbNeedsUpdate = true;
  }

  // Velocity this mechanism wrote last step, before the solver ran.
  let writtenVelocity = 0;

  // Only bodies from outside the mechanism may move a free slider along its
  // rail. Contents resting in the tray cannot propel it: projecting the tray
  // keeps their push along the axis but drops their reaction, so a cabinet
  // drawer full of props crept open on its own. Static structure (the carcass
  // the rail is built into) overlapping the closed tray shoved wde_185 ~7.5 cm
  // open through depenetration; the hard limits already stop the tray there.
  // A slider with no contacts keeps whatever velocity it was given (a direct
  // bump); one touched only by structure or its own contents stays at rest.
  function noExternalPush() {
    const box = body.aabb;
    let touched = false;
    for (const contact of world.contacts) {
      const other = contact.bi === body ? contact.bj : contact.bj === body ? contact.bi : null;
      if (!other) continue;
      touched = true;
      if (other.type === CANNON.Body.STATIC) continue;
      const p = other.position;
      const carried = other.type === CANNON.Body.DYNAMIC &&
        p.x >= box.lowerBound.x && p.x <= box.upperBound.x &&
        p.y >= box.lowerBound.y && p.y <= box.upperBound.y + .05 &&
        p.z >= box.lowerBound.z && p.z <= box.upperBound.z;
      if (!carried) return false;
    }
    return touched;
  }

  function step(dt, { target = null, breakLoad = 0 } = {}) {
    if (target != null) body.wakeUp();
    const resting = target == null && (settling > 0 || noExternalPush());
    if (settling > 0) settling--;
    if (resting) body.linearFactor.setZero();
    else body.linearFactor.copy(railFactor);
    state.velocity = resting ? writtenVelocity : body.velocity.dot(axisVec);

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
    writtenVelocity = state.velocity;

    if (onMove && Math.abs(state.velocity) > .06) onMove(state.velocity);
    if (Math.abs(state.value - state.lastValue) > 1e-6 || result.limitHit) {
      emitJoint(events, objectId, 'slider', state, {
        latched: false, limitHit: result.limitHit, point: body.position.clone(), material: body.material?.name
      });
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
