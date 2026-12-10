import { Quaternion, Vec3 } from 'cannon-es';
import { Quaternion as Rotation, Vector3 } from 'three';
import { handCapacityKg, HEAVY_ONE_HAND_SECONDS } from './profiles.mjs';

export function clampMagnitude(vector, limit) {
  const speed = vector.length();
  if (speed > limit) vector.scale(limit / speed, vector);
  return vector;
}

export function angularDelta(current, target, result = new Vec3()) {
  const from = new Quaternion(current.x, current.y, current.z, current.w);
  const to = new Quaternion(target.x, target.y, target.z, target.w);
  const error = to.mult(from.conjugate());
  const sin = Math.hypot(error.x, error.y, error.z);
  const factor = sin > 1e-8 ? 2 * Math.atan2(sin, Math.abs(error.w)) / sin * (error.w < 0 ? -1 : 1) : 0;
  return result.set(error.x * factor, error.y * factor, error.z * factor);
}

/** The drive writes forces before the solver so static and dynamic contacts can oppose it.
 * `velocity`/`angularVelocity` are the tracked hand's velocity, used as feedforward so a
 * held object follows a moving hand with no steady-state lag instead of trailing it. */
export function driveBody(body, position, rotation, {
  gain = 180, damping = 25, angularGain = 160, angularDamping = 24,
  maxForce, maxTorque, maxSpeed = 4, maxSpin = 14, velocity = Vec3.ZERO, angularVelocity = Vec3.ZERO,
  gravity = Vec3.ZERO, acceleration = Infinity, maxCorrection = Infinity,
  mass = body.mass,
  // Mass riding on the body (a container's contents, a book on the held
  // book) presses on it through contacts, so gravity compensation covers it
  // too or the held body sags under the load. It is a static load only: the
  // acceleration term keeps the body's own mass, because scaling it by the
  // carried mass multiplies the effective damping (80/s x 1/120 s x ratio)
  // past the explicit-step stability limit once the rider outweighs the body.
  load = 0
}) {
  const force = new Vec3(position.x, position.y, position.z).vsub(body.position);
  const distance = force.length();
  force.scale(gain / damping, force);
  clampMagnitude(force, maxCorrection);
  // Under an acceleration cap the stiff drive saturates into bang-bang and
  // overshoots (a plate rang +-10 cm for 1.5 s). Approach no faster than the
  // cap can stop within the remaining error.
  if (Number.isFinite(acceleration)) clampMagnitude(force, Math.sqrt(1.6 * acceleration * distance));
  force.vadd(velocity, force);
  clampMagnitude(force, maxSpeed);
  force.vsub(body.velocity, force);
  force.scale(damping, force);
  // The cap is the acceleration of the whole carried assembly: the capped
  // force covers the load's inertia too (else biscuits riding by friction
  // slow a 6 m/s² plate to ~4 m/s²). Below the cap the gains stay normalised
  // to the body's own mass, which keeps the step stable.
  clampMagnitude(force, acceleration * (mass + Math.max(0, load)) / mass).scale(mass, force);
  const supported = mass + Math.max(0, load);
  force.x -= gravity.x * supported;
  force.y -= gravity.y * supported;
  force.z -= gravity.z * supported;
  const requestedForce = force.length();
  body.force.vadd(clampMagnitude(force, maxForce), body.force);

  const torque = angularDelta(body.quaternion, rotation).scale(angularGain / angularDamping);
  torque.vadd(angularVelocity, torque);
  clampMagnitude(torque, maxSpin).vsub(body.angularVelocity, torque);
  torque.scale(angularDamping, torque);
  // Scale angular acceleration by principal inertia in the body's local frame.
  body.vectorToLocalFrame(torque, torque);
  torque.vmul(body.inertia, torque);
  body.vectorToWorldFrame(torque, torque);
  body.torque.vadd(clampMagnitude(torque, maxTorque), body.torque);
  body.wakeUp();
  return requestedForce;
}

/** Hold acceleration for a flat support surface (plate, tray): about the
 * static friction limit (~0.6 g) of loose food or cutlery on it. */
export const FLAT_SUPPORT_ACCELERATION = 6;
/** Spin cap for a flat support surface, rad/s. */
export const FLAT_SUPPORT_SPIN = 6;

/** A plate or tray keeps loose contents by friction alone; a basket or box
 * holds them with its walls (or lid) and follows the hand like any prop. */
export function flatSupport(profile) {
  const container = profile?.modules.Container;
  return Boolean(container?.supportSurface && container.open && !container.hollow);
}

/** `mass` is everything the hand lifts: the body plus any carried load. */
export function holdDriveOptions(profile, mass, gravity, hands = 1, age = 0) {
  const grip = profile?.modules.GrabProfile;
  const strength = profile?.strength.value;
  const capacity = handCapacityKg(strength) * hands;
  const flat = flatSupport(profile);
  // Mass-normalised acceleration drive: driveBody scales force by mass, so the
  // same gains give every object the same acceleration. Light and medium props
  // (at or under the one-hand budget) therefore follow the hand 1:1, and only
  // the strength budget below (maxForce/maxTorque) makes a genuinely heavy prop
  // lag and sag. Weight lowers the gains only past that budget, keeping the
  // damping ratio constant while the heavy object slows.
  const heavy = mass > handCapacityKg(strength) + 1e-9;
  const weight = heavy ? Math.max(1, mass / capacity) : 1;
  const ease = Math.min(1, .36 + age / .18);
  // Positional velocity gain (Kp_v = gain/damping) and velocity gain (damping).
  const kp = 50 * ease / Math.sqrt(weight);
  const kd = 80 / Math.sqrt(weight);
  return {
    gain: kp * kd,
    damping: kd,
    angularGain: kp * kd,
    angularDamping: kd,
    // Within the one-hand budget the drive gets 2.5 g of headroom, so a 2 kg
    // prop still accelerates at ~30 m/s² in a fast swing instead of trailing
    // the hand. Past the budget it keeps 1.4 g so a heavy prop sags and lags.
    maxForce: Math.min((grip?.maxForceN ?? 220) * hands, capacity * 9.81 * (heavy ? 1.4 : 2.5)),
    maxTorque: (grip?.maxTorqueNm ?? 28) * hands,
    // Only the friction-limited flat support keeps an acceleration cap. Speed
    // itself never spills contents, so no container gets a speed cap (the
    // old 1.7 m/s, 3.6 m/s², 2.2 rad/s container limits made a light basket
    // take ~1.8 s to reach the hand and trail a 0.5 m/s hand by ~35 cm).
    maxSpeed: 8 / Math.sqrt(weight),
    maxSpin: (flat ? FLAT_SUPPORT_SPIN : 16) / Math.sqrt(weight),
    acceleration: flat ? FLAT_SUPPORT_ACCELERATION : Infinity,
    // The hand velocity feedforward carries the motion; the error-driven part
    // is capped so a prop pushed into a wall rests against it without chatter.
    // 1.5 m/s lets a prop that fell behind catch up faster than the old 1 m/s
    // cap; above ~2 m/s a prop pressed into a wall starts to chatter.
    maxCorrection: 1.5,
    gravity
  };
}

export function advanceGripLoad(elapsed, dt, hands, profile, physical = true) {
  const grip = profile?.modules.GrabProfile;
  const limited = Boolean(physical && grip?.requiresTwoHands && hands === 1);
  const seconds = limited ? elapsed + dt : 0;
  const limit = grip?.oneHandSeconds ?? HEAVY_ONE_HAND_SECONDS;
  return { seconds, strain: limited ? Math.min(1, seconds / limit) : 0, drop: limited && seconds + 1e-9 >= limit };
}

/** Guard against crossing thin static geometry in one solver step. The small
 * overlap allowance still lets Cannon form a contact and resolve its normal. */
export function guardMotion(body, dt, gravity, sweep) {
  const from = new Vector3().copy(body.position);
  const next = from.clone().addScaledVector(body.velocity, dt)
    .addScaledVector(body.force, body.invMass * dt * dt).addScaledVector(gravity, dt * dt);
  const rotation = new Rotation().copy(body.quaternion);
  const angular = new Vec3();
  body.invInertiaWorld.vmult(body.torque, angular);
  angular.scale(dt, angular).vadd(body.angularVelocity, angular);
  const targetRotation = new Rotation().copy(body.quaternion);
  const angle = angular.length() * dt;
  if (angle < .004 && from.distanceToSquared(next) < .001 ** 2) return;
  if (angle > 1e-6) {
    targetRotation.premultiply(new Rotation().setFromAxisAngle(new Vector3().copy(angular).normalize(), angle));
  }
  const allowed = sweep(next, targetRotation);
  if (allowed.next.distanceToSquared(next) > .003 ** 2) {
    const difference = next.clone().sub(allowed.next);
    const correction = difference.clone().setLength(difference.length() - .0025);
    body.velocity.x -= correction.x / dt;
    body.velocity.y -= correction.y / dt;
    body.velocity.z -= correction.z / dt;
  }
  if (allowed.rotation.angleTo(targetRotation) > .025) {
    const velocity = angularDelta(rotation, allowed.rotation).scale(1 / dt);
    angular.vsub(body.angularVelocity, angular);
    velocity.vsub(angular, body.angularVelocity);
  }
}
