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

/** The drive writes forces before the solver so static and dynamic contacts can oppose it. */
export function driveBody(body, position, rotation, {
  gain = 180, damping = 25, angularGain = 160, angularDamping = 24,
  maxForce, maxTorque, maxSpeed = 4, maxSpin = 14, velocity = Vec3.ZERO, gravity = Vec3.ZERO,
  acceleration = Infinity
}) {
  const force = new Vec3(position.x, position.y, position.z).vsub(body.position).scale(gain / damping);
  force.vadd(velocity, force);
  clampMagnitude(force, maxSpeed);
  force.vsub(body.velocity, force);
  force.scale(damping, force);
  clampMagnitude(force, acceleration).vsub(gravity, force);
  force.scale(body.mass, force);
  const requestedForce = force.length();
  body.force.vadd(clampMagnitude(force, maxForce), body.force);

  const torque = angularDelta(body.quaternion, rotation).scale(angularGain / angularDamping);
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

export function holdDriveOptions(profile, mass, gravity, hands = 1, age = 0) {
  const grip = profile?.modules.GrabProfile;
  const strength = profile?.strength.value;
  const capacity = handCapacityKg(strength) * hands;
  const weight = Math.max(1, mass / (capacity * .25));
  const container = profile?.modules.Container?.supportSurface;
  const ease = Math.min(1, .36 + age / .18);
  return {
    gain: 240 * ease / Math.sqrt(weight),
    damping: 28,
    angularGain: 200 * ease / Math.sqrt(weight),
    maxForce: Math.min((grip?.maxForceN ?? 220) * hands, capacity * 9.81 * 1.4),
    maxTorque: (grip?.maxTorqueNm ?? 28) * hands,
    maxSpeed: Math.min(container ? 1.7 : 4.5, 4.5 / Math.sqrt(weight)),
    maxSpin: container ? 2.2 : 14 / Math.sqrt(weight),
    acceleration: container ? 3.6 : Infinity,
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
