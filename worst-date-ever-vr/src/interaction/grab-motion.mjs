import { Vec3 } from 'cannon-es';
import { angularDelta, clampMagnitude } from './body-drive.mjs';

export const GRIP_BUFFER_SECONDS = .15;
export const CATCH_PREDICTION_SECONDS = 2 / 72;

export function bufferedGrip(pressed, now, startedAt, window = GRIP_BUFFER_SECONDS) {
  return Boolean(pressed && now >= startedAt && now - startedAt <= window + 1e-9);
}

export function grabPointScore(distanceSquared, alignment, priority = 0, approachWeight = .008) {
  return distanceSquared + (1 - alignment) * approachWeight - priority;
}

export function closestCatchTime(offset, velocity, horizon = CATCH_PREDICTION_SECONDS) {
  const speedSquared = velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2;
  if (speedSquared < 1e-9) return 0;
  const closing = offset.x * velocity.x + offset.y * velocity.y + offset.z * velocity.z;
  return Math.max(0, Math.min(horizon, -closing / speedSquared));
}

export function createThrowHistory(capacity = 10) {
  const samples = Array.from({ length: capacity }, () => ({ linear: new Vec3(), angular: new Vec3() }));
  let count = 0, next = 0;
  return {
    push(linear, angular) {
      const sample = samples[next];
      sample.linear.copy(linear);
      sample.angular.copy(angular);
      next = (next + 1) % capacity;
      count = Math.min(capacity, count + 1);
    },
    estimate({ mass, capacityKg, scale = 1 } = {}) {
      const linear = new Vec3(), angular = new Vec3();
      if (!count) return { linear, angular };
      const at = index => samples[(next + capacity - count + index) % capacity];
      let peak = 0;
      for (let i = 1; i < count; i++) {
        if (at(i).linear.lengthSquared() >= at(peak).linear.lengthSquared()) peak = i;
      }
      const first = Math.max(0, Math.min(peak - 1, count - 3));
      const last = Math.min(count, first + 3);
      for (let i = first; i < last; i++) {
        linear.vadd(at(i).linear, linear);
        angular.vadd(at(i).angular, angular);
      }
      const weight = Math.sqrt(Math.min(1, (capacityKg ?? 4) / Math.max(.001, (mass ?? .25) * 2)));
      const factor = weight * scale / (last - first);
      clampMagnitude(linear.scale(factor, linear), 6 * weight);
      clampMagnitude(angular.scale(factor, angular), 20 * weight);
      return { linear, angular };
    }
  };
}

export function trackPoseVelocity(previous, position, rotation, dt) {
  if (!Number.isFinite(dt) || dt < .001 || dt > .09 || previous.position.distanceToSquared(position) > .35 ** 2)
    return null;
  const linear = new Vec3().copy(position).vsub(previous.position);
  return { linear: clampMagnitude(linear.scale(1 / dt, linear), 9),
    angular: clampMagnitude(angularDelta(previous.rotation, rotation).scale(1 / dt), 24) };
}
