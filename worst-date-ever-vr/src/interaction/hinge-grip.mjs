import { Quaternion } from 'three';
import { projectOnArc } from './mechanisms.mjs';

/** Capture the wrist and hand's radial offset when the player takes the handle. */
export function captureHingeGrip(point, orientation, pivot, leaf, angle, knobAngle) {
  const reference = point.clone().sub(pivot);
  const inverseWrist = new Quaternion().copy(leaf).invert().multiply(orientation).invert();
  const relative = new Quaternion();

  return {
    twist(wrist, leafRotation, knobAxis) {
      relative.copy(leafRotation).invert().multiply(wrist).multiply(inverseWrist);
      if (relative.w < 0) relative.set(-relative.x, -relative.y, -relative.z, -relative.w);
      return knobAngle + 2 * Math.atan2(
        relative.x * knobAxis.x + relative.y * knobAxis.y + relative.z * knobAxis.z, relative.w);
    },
    swing(target, axis) {
      return angle + projectOnArc([target.x, target.y, target.z], [pivot.x, pivot.y, pivot.z],
        [axis.x, axis.y, axis.z], reference.toArray());
    }
  };
}
